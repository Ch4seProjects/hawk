import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { PersonSchema, type Person } from "@/lib/schemas";
import { lintBlock, type LintReason } from "@/lib/lint";
import { SIM_START } from "@/lib/state";

// Integration test of the REAL seed blocks (plan §4 batch E, ADR 0022, ADR 0026).

type Obj = Record<string, unknown>;

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

// Read seed files fresh for each call, so tests stay independent.
const readSeed = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(SEED_DIR, file), "utf8"));

const h001 = (): Obj => structuredClone(readSeed(path.join("blocks", "H-001.v1.json"))) as Obj;
const h002 = (): Obj => structuredClone(readSeed(path.join("blocks", "H-002.v1.json"))) as Obj;
const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));

// Mon 16 Nov 2026, 08:00 Singapore time (spec §7 Clock).
const NOW = new Date(SIM_START);

const lint = (raw: unknown, now: Date = NOW): LintReason[] =>
  lintBlock(raw, { now, people: loadPeople() });

/** `[rule, field]` pairs, the exact shape every case asserts. */
const pairs = (reasons: LintReason[]): Array<[string, string]> =>
  reasons.map((r) => [r.rule, r.field]);

/** The one reason with this rule and field; fails the test if absent. */
const reasonAt = (reasons: LintReason[], rule: string, field: string): LintReason => {
  const found = reasons.find((r) => r.rule === rule && r.field === field);
  expect(found, `${rule} ${field} reason`).toBeDefined();
  return found as LintReason;
};

describe("lintBlock on the seed demo blocks", () => {
  it("R9: seed H-001 at SIM_START with seed people has no reasons", () => {
    expect(lint(h001())).toEqual([]);
  });

  it("R9: seed H-002 returns exactly the seven reasons of ADR 0022, in order", () => {
    expect(pairs(lint(h002()))).toEqual([
      ["R1", "expires_on"],
      ["R2", "expires_on"],
      ["R3", "sources"],
      ["R3", "sources.4"],
      ["R4", "goal"],
      ["R5", "items.apps.values"],
      ["R6", "done_when.all.0.item"],
    ]);
  });

  it('R3: H-002 names "mobile release" in the bad entry, the count 5, and never mentions T-104', () => {
    const reasons = lint(h002());
    expect(reasonAt(reasons, "R3", "sources.4").message).toContain("mobile release");
    expect(reasonAt(reasons, "R3", "sources").message).toContain("5");
    for (const r of reasons) {
      expect(r.message).not.toContain("T-104");
      expect(r.field).not.toContain("T-104");
    }
  });

  it('R4: the H-002 goal reason names "keep an eye", "follow up" and "soon"', () => {
    const message = reasonAt(lint(h002()), "R4", "goal").message.toLowerCase();
    expect(message).toContain("keep an eye");
    expect(message).toContain("follow up");
    expect(message).toContain("soon");
  });

  it('R5: the H-002 items reason names the lone value "ready" or says it has one value', () => {
    const message = reasonAt(lint(h002()), "R5", "items.apps.values").message.toLowerCase();
    expect(message.includes("ready") || /\b(one|1) value\b/.test(message)).toBe(true);
  });

  it('R6: the H-002 done rule reason names the undefined item "website"', () => {
    expect(reasonAt(lint(h002()), "R6", "done_when.all.0.item").message).toContain("website");
  });

  it("R9: every H-002 reason message is non-empty plain English", () => {
    const reasons = lint(h002());
    expect(reasons.length).toBeGreaterThan(0);
    for (const r of reasons) {
      expect(typeof r.message).toBe("string");
      expect(r.message.trim().length).toBeGreaterThan(0);
      expect(r.message).not.toContain("[object Object]");
      expect(r.message).not.toContain("undefined");
    }
  });

  it("R9: the H-002 result is stable across calls and across times on the same Singapore day", () => {
    const first = lint(h002());
    expect(lint(h002())).toEqual(first);
    expect(lint(h002())).toEqual(first);
    expect(lint(h002(), new Date("2026-11-16T23:59:59+08:00"))).toEqual(first);
  });

  it("R7: an H-001 author_in entry that is not a person ID gives exactly one R7 reason", () => {
    const block = h001();
    const android = (block.items as Obj).android as Obj;
    const confirmed = (android.values as Obj).confirmed as Obj;
    confirmed.author_in = [7];
    expect(pairs(lint(block))).toEqual([["R7", "items.android.values.confirmed.author_in.0"]]);
  });
});
