import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { PersonSchema, type Person } from "@/lib/schemas";
import { lintBlock, type LintReason } from "@/lib/lint";

type Obj = Record<string, unknown>;

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

// Read seed files fresh for each call, so tests stay independent.
const readSeed = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(SEED_DIR, file), "utf8"));

/** A fresh deep clone of seed H-001, a valid block. */
const h001 = (): Obj => structuredClone(readSeed(path.join("blocks", "H-001.v1.json"))) as Obj;
const h002 = (): Obj => structuredClone(readSeed(path.join("blocks", "H-002.v1.json"))) as Obj;
const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));

// Mon 16 Nov 2026, 08:00 Singapore time (spec §7 Clock, SIM_START).
const NOW = new Date("2026-11-16T08:00:00+08:00");

const lint = (raw: unknown): LintReason[] => lintBlock(raw, { now: NOW, people: loadPeople() });

/** H-001 with the named top-level fields deleted. */
const without = (...fields: string[]): Obj => {
  const block = h001();
  for (const field of fields) delete block[field];
  return block;
};

/** H-001 with one top-level field replaced. */
const withField = (field: string, value: unknown): Obj => ({ ...h001(), [field]: value });

const r1For = (reasons: LintReason[], field: string): LintReason[] =>
  reasons.filter((r) => r.rule === "R1" && r.field === field);

// R1: the 11 required fields, in block order (also the R9 tie-break order).
const REQUIRED_FIELDS = [
  "id",
  "version",
  "request",
  "goal",
  "sources",
  "people_who_count",
  "items",
  "done_when",
  "alert_on",
  "check_times",
  "expires_on",
] as const;

describe("lintBlock: valid block", () => {
  it("R9: a valid block (seed H-001) returns no reasons", () => {
    expect(lint(h001())).toEqual([]);
  });
});

describe("lintBlock: R1 missing fields", () => {
  for (const field of REQUIRED_FIELDS.filter((f) => f !== "expires_on")) {
    it(`R1: a block missing \`${field}\` gives exactly one R1 reason for \`${field}\``, () => {
      const reasons = lint(without(field));
      const r1 = r1For(reasons, field);
      expect(r1).toHaveLength(1);
      expect(r1[0]!.message).toContain(field);
      // Nothing else in H-001 is wrong, so the R1 reason is the only one.
      expect(reasons).toHaveLength(1);
    });
  }

  it("R1: a block missing `expires_on` gives an R1 reason for `expires_on`", () => {
    // R2 also fires for a missing expiry (plan batch C), so only the R1 reason is asserted here.
    const r1 = r1For(lint(without("expires_on")), "expires_on");
    expect(r1).toHaveLength(1);
    expect(r1[0]!.message).toContain("expires_on");
  });
});

describe("lintBlock: R1 wrong basic types", () => {
  const cases: Array<[field: string, value: unknown, label: string]> = [
    ["id", 7, "a number"],
    ["request", 7, "a number"],
    ["goal", null, "null"],
    ["version", 0, "0"],
    ["version", -1, "-1"],
    ["version", 1.5, "1.5"],
    ["version", "1", 'the string "1"'],
    ["sources", "T-101", "a string, not a list"],
    ["people_who_count", "u_maya", "a string, not a list"],
    ["alert_on", "done", "a string, not a list"],
    ["items", [], "an array, not an object"],
    ["items", "x", "a string"],
    ["check_times", [], "an array, not an object"],
    ["expires_on", 20261218, "a number"],
    ["done_when", "iphone == confirmed", "a string"],
    ["done_when", {}, "an object with no `all`"],
    ["done_when", { all: [] }, "an empty `all` list"],
    ["done_when", { all: [{ item: "iphone" }] }, "an `all` entry missing `is`"],
  ];

  for (const [field, value, label] of cases) {
    it(`R1: \`${field}\` as ${label} gives an R1 reason for \`${field}\``, () => {
      const reasons = lint(withField(field, value));
      expect(r1For(reasons, field).length).toBeGreaterThanOrEqual(1);
    });
  }
});

describe("lintBlock: R1 skips rules that depend on a bad field", () => {
  it("R1: with `items` as a string, no R5 or R6 reason appears", () => {
    const reasons = lint(withField("items", "x"));
    expect(r1For(reasons, "items").length).toBeGreaterThanOrEqual(1);
    expect(reasons.filter((r) => r.rule === "R5" || r.rule === "R6")).toEqual([]);
  });

  it("R1: with `done_when` as an empty object, no R6 reason appears", () => {
    const reasons = lint(withField("done_when", {}));
    expect(r1For(reasons, "done_when").length).toBeGreaterThanOrEqual(1);
    expect(reasons.filter((r) => r.rule === "R6")).toEqual([]);
  });

  it("R1: with `sources` as a string, no R3 reason appears", () => {
    const reasons = lint(withField("sources", "T-101"));
    expect(r1For(reasons, "sources").length).toBeGreaterThanOrEqual(1);
    expect(reasons.filter((r) => r.rule === "R3")).toEqual([]);
  });
});

describe("lintBlock: R1 never throws", () => {
  const inputs: Array<[label: string, value: unknown]> = [
    ["null", null],
    ["undefined", undefined],
    ['the string "block"', "block"],
    ["the number 42", 42],
    ["an empty array", []],
    ["an empty object", {}],
  ];

  for (const [label, value] of inputs) {
    it(`R1: does not throw and returns a list for ${label}`, () => {
      let reasons: unknown;
      expect(() => {
        reasons = lint(value);
      }).not.toThrow();
      expect(Array.isArray(reasons)).toBe(true);
    });
  }

  it("R1: an empty object gives one R1 reason for each of the 11 required fields", () => {
    const reasons = lint({});
    const r1 = reasons.filter((r) => r.rule === "R1");
    expect(r1).toHaveLength(11);
    expect(r1.map((r) => r.field).sort()).toEqual([...REQUIRED_FIELDS].sort());
    for (const reason of r1) expect(reason.message).toContain(reason.field);
    // Only R2 (missing expiry) may appear besides the R1 reasons.
    expect(reasons.filter((r) => r.rule !== "R1" && r.rule !== "R2")).toEqual([]);
  });
});

describe("lintBlock: R9 all reasons, in order", () => {
  it("R9: missing `goal`, `sources` and `expires_on` are all reported, in block field order", () => {
    const reasons = lint(without("goal", "sources", "expires_on"));
    const r1Fields = reasons.filter((r) => r.rule === "R1").map((r) => r.field);
    expect(r1Fields).toEqual(["goal", "sources", "expires_on"]);
  });

  it("R9: reasons are sorted by rule number first", () => {
    const reasons = lint(without("goal", "sources", "expires_on"));
    const ruleNumbers = reasons.map((r) => Number(r.rule.slice(1)));
    expect(ruleNumbers).toEqual([...ruleNumbers].sort((a, b) => a - b));
  });

  it("R9: an empty object lists its R1 reasons in block field order", () => {
    const r1Fields = lint({})
      .filter((r) => r.rule === "R1")
      .map((r) => r.field);
    expect(r1Fields).toEqual([...REQUIRED_FIELDS]);
  });
});

describe("lintBlock: R9 reason shape", () => {
  const inputs: Array<[label: string, value: () => unknown]> = [
    ["an empty object", () => ({})],
    ["seed H-002", h002],
    ["H-001 missing three fields", () => without("goal", "sources", "expires_on")],
    ["H-001 with `items` as a string", () => withField("items", "x")],
  ];

  for (const [label, make] of inputs) {
    it(`R9: every reason for ${label} has a rule R1–R8, a field and a plain message`, () => {
      const reasons = lint(make());
      expect(reasons.length).toBeGreaterThan(0);
      for (const reason of reasons) {
        expect(reason.rule).toMatch(/^R[1-8]$/);
        expect(typeof reason.field).toBe("string");
        expect(reason.field.length).toBeGreaterThan(0);
        expect(typeof reason.message).toBe("string");
        expect(reason.message.trim().length).toBeGreaterThan(0);
      }
    });
  }
});

describe("lintBlock: R9 purity", () => {
  const inputs: Array<[label: string, value: () => unknown]> = [
    ["seed H-001", h001],
    ["seed H-002", h002],
    ["H-001 missing three fields", () => without("goal", "sources", "expires_on")],
  ];

  for (const [label, make] of inputs) {
    it(`R9: linting ${label} twice gives the same reasons`, () => {
      const block = make();
      const people = loadPeople();
      const first = lintBlock(block, { now: NOW, people });
      const second = lintBlock(block, { now: NOW, people });
      expect(second).toEqual(first);
    });

    it(`R9: linting ${label} does not change the block or the people list`, () => {
      const block = make();
      const people = loadPeople();
      const blockBefore = structuredClone(block);
      const peopleBefore = structuredClone(people);
      const nowBefore = NOW.getTime();
      lintBlock(block, { now: NOW, people });
      expect(block).toEqual(blockBefore);
      expect(people).toEqual(peopleBefore);
      expect(NOW.getTime()).toBe(nowBefore);
    });
  }
});
