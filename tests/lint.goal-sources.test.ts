import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { PersonSchema, type Person } from "@/lib/schemas";
import { lintBlock, type LintReason, type LintRule } from "@/lib/lint";

type Obj = Record<string, unknown>;

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

// Read seed files fresh for each call, so tests stay independent.
const readSeed = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(SEED_DIR, file), "utf8"));

/** A fresh deep clone of seed H-001, a valid block. */
const h001 = (): Obj => structuredClone(readSeed(path.join("blocks", "H-001.v1.json"))) as Obj;
const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));

// Mon 16 Nov 2026, 08:00 Singapore time (spec §7 Clock, SIM_START).
const NOW = new Date("2026-11-16T08:00:00+08:00");

const lint = (raw: unknown, now: Date = NOW): LintReason[] =>
  lintBlock(raw, { now, people: loadPeople() });

/** H-001 with one top-level field replaced. */
const withField = (field: string, value: unknown): Obj => ({ ...h001(), [field]: value });

/** H-001 with the named top-level field deleted. */
const without = (field: string): Obj => {
  const block = h001();
  delete block[field];
  return block;
};

const byRule = (reasons: LintReason[], rule: LintRule, field?: string): LintReason[] =>
  reasons.filter((r) => r.rule === rule && (field === undefined || r.field === field));

/** `n` plain words (no vague phrase, no sentence break), e.g. "w1 w2 w3". */
const words = (n: number, sep = " "): string =>
  Array.from({ length: n }, (_, i) => `w${i + 1}`).join(sep);

// ---------------------------------------------------------------------------
// R2: expires_on is required, a real YYYY-MM-DD date, today or later in SGT
// ---------------------------------------------------------------------------

describe("lintBlock: R2 expiry date", () => {
  it("R2: `expires_on` yesterday in Singapore gives exactly one R2 reason naming the date", () => {
    const reasons = lint(withField("expires_on", "2026-11-15"));
    const r2 = byRule(reasons, "R2", "expires_on");
    expect(r2).toHaveLength(1);
    expect(r2[0]!.message).toContain("2026-11-15");
    expect(reasons).toHaveLength(1);
  });

  it("R2: `expires_on` today in Singapore passes (the block runs through its last day)", () => {
    expect(lint(withField("expires_on", "2026-11-16"))).toEqual([]);
  });

  it("R2: `expires_on` tomorrow in Singapore passes", () => {
    expect(lint(withField("expires_on", "2026-11-17"))).toEqual([]);
  });

  it("R2: at 23:59:59 Singapore time on the expiry day, the block still passes", () => {
    const now = new Date("2026-11-16T23:59:59+08:00");
    expect(byRule(lint(withField("expires_on", "2026-11-16"), now), "R2")).toEqual([]);
  });

  it("R2: at 00:00 Singapore time the day after expiry, the block fails", () => {
    const now = new Date("2026-11-17T00:00:00+08:00");
    const r2 = byRule(lint(withField("expires_on", "2026-11-16"), now), "R2", "expires_on");
    expect(r2).toHaveLength(1);
    expect(r2[0]!.message).toContain("2026-11-16");
  });

  it("R2: `now` given in UTC (16 Nov 16:00Z = 17 Nov 00:00 SGT) is judged by the Singapore date", () => {
    const now = new Date("2026-11-16T16:00:00Z");
    const r2 = byRule(lint(withField("expires_on", "2026-11-16"), now), "R2", "expires_on");
    expect(r2).toHaveLength(1);
  });

  const notRealDates = ["2026-02-30", "18/12/2026", "next week"];
  for (const value of notRealDates) {
    it(`R2: \`expires_on\` "${value}" is not a real YYYY-MM-DD date and gives one R2 reason naming it`, () => {
      const reasons = lint(withField("expires_on", value));
      const r2 = byRule(reasons, "R2", "expires_on");
      expect(r2).toHaveLength(1);
      expect(r2[0]!.message).toContain(value);
      // It is a string, so R1 is satisfied; the date problem is R2's alone.
      expect(byRule(reasons, "R1", "expires_on")).toEqual([]);
      expect(reasons).toHaveLength(1);
    });
  }

  it("R2: a missing `expires_on` gives both R1 and R2 on `expires_on`, R1 first (ADR 0026)", () => {
    const reasons = lint(without("expires_on"));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([
      ["R1", "expires_on"],
      ["R2", "expires_on"],
    ]);
  });

  it("R2: `expires_on` as a number gives R1 only, no R2 (ADR 0026)", () => {
    const reasons = lint(withField("expires_on", 20261218));
    expect(byRule(reasons, "R1", "expires_on")).toHaveLength(1);
    expect(byRule(reasons, "R2")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R3: 1–3 sources, each matching /^T-\d+$/ (format only)
// ---------------------------------------------------------------------------

describe("lintBlock: R3 source count", () => {
  it("R3: zero sources gives exactly one R3 reason on `sources`", () => {
    const reasons = lint(withField("sources", []));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R3", "sources"]]);
  });

  it("R3: four well-formed sources give exactly one R3 reason on `sources` naming 4 and the max of 3", () => {
    const reasons = lint(withField("sources", ["T-101", "T-102", "T-103", "T-105"]));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R3", "sources"]]);
    expect(reasons[0]!.message).toContain("4");
    expect(reasons[0]!.message).toContain("3");
  });

  it("R3: one, two or three well-formed sources pass", () => {
    expect(lint(withField("sources", ["T-101"]))).toEqual([]);
    expect(lint(withField("sources", ["T-101", "T-102"]))).toEqual([]);
    expect(lint(withField("sources", ["T-101", "T-102", "T-103"]))).toEqual([]);
  });
});

describe("lintBlock: R3 source format", () => {
  const badEntries: Array<[label: string, value: unknown]> = [
    ['the search term "mobile release"', "mobile release"],
    ['lower-case "t-101"', "t-101"],
    ['"T-" with no number', "T-"],
    ['"T-101 " with a trailing space', "T-101 "],
    ["the number 7", 7],
  ];

  for (const [label, value] of badEntries) {
    it(`R3: ${label} at index 2 gives one R3 reason on \`sources.2\` naming it`, () => {
      const reasons = lint(withField("sources", ["T-101", "T-102", value]));
      expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R3", "sources.2"]]);
      expect(reasons[0]!.message).toContain(String(value).trim());
    });
  }

  it('R3: the message for "mobile release" names it', () => {
    const reasons = lint(withField("sources", ["T-101", "T-102", "mobile release"]));
    expect(byRule(reasons, "R3", "sources.2")[0]!.message).toContain("mobile release");
  });

  it("R3: a well-formed ID for a thread not in threads.json (T-104) passes; format only (ADR 0027)", () => {
    expect(lint(withField("sources", ["T-101", "T-102", "T-104"]))).toEqual([]);
  });

  it("R3: H-002's sources give exactly two R3 reasons, the count first, then `sources.4`", () => {
    const reasons = lint(
      withField("sources", ["T-101", "T-102", "T-103", "T-104", "mobile release"]),
    );
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([
      ["R3", "sources"],
      ["R3", "sources.4"],
    ]);
    expect(reasons[1]!.message).toContain("mobile release");
    for (const reason of reasons) expect(reason.message).not.toContain("T-104");
  });
});

// ---------------------------------------------------------------------------
// R4: goal is one sentence, ≤ 30 words, no vague phrase
// ---------------------------------------------------------------------------

describe("lintBlock: R4 vague phrases", () => {
  const phraseGoals: Array<[phrase: string, goal: string]> = [
    ["keep an eye", "Maya will keep an eye on both app builds."],
    ["monitor", "Maya will monitor both app builds."],
    ["track", "Maya will track both app builds."],
    ["status of", "Maya reports the status of both app builds."],
    ["follow up", "Maya will follow up on both app builds."],
    ["asap", "Maya confirms both app builds asap."],
    ["soon", "Maya confirms both app builds soon."],
  ];

  for (const [phrase, goal] of phraseGoals) {
    it(`R4: a goal containing "${phrase}" gives one R4 reason on \`goal\` naming the phrase`, () => {
      const reasons = lint(withField("goal", goal));
      expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
      expect(reasons[0]!.message.toLowerCase()).toContain(phrase);
    });
  }

  it('R4: phrases match case-insensitively ("Keep An Eye")', () => {
    const reasons = lint(withField("goal", "Keep An Eye on both app builds for Maya."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
    expect(reasons[0]!.message.toLowerCase()).toContain("keep an eye");
  });

  it('R4: a phrase at the start of a longer word is caught ("Tracking")', () => {
    const reasons = lint(withField("goal", "Tracking the builds until Maya confirms both apps."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
    expect(reasons[0]!.message.toLowerCase()).toContain("track");
  });

  it('R4: a phrase at the start of a longer word is caught ("monitoring")', () => {
    const reasons = lint(withField("goal", "Maya is monitoring both app builds."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
    expect(reasons[0]!.message.toLowerCase()).toContain("monitor");
  });

  it('R4: a phrase inside a word, not at its start, is not caught ("racetrack")', () => {
    expect(lint(withField("goal", "Maya confirms both apps work at the racetrack."))).toEqual([]);
  });

  it('R4: a phrase inside a word, not at its start, is not caught ("bassoon")', () => {
    expect(lint(withField("goal", "Maya confirms both apps work while playing the bassoon."))).toEqual(
      [],
    );
  });

  it("R4: several vague phrases give ONE R4 reason listing all of them (H-002's goal)", () => {
    const reasons = lint(withField("goal", "Keep an eye on the apps and follow up soon."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
    const message = reasons[0]!.message.toLowerCase();
    expect(message).toContain("keep an eye");
    expect(message).toContain("follow up");
    expect(message).toContain("soon");
  });
});

describe("lintBlock: R4 length", () => {
  it("R4: a goal of exactly 30 words passes", () => {
    expect(lint(withField("goal", `${words(30)}.`))).toEqual([]);
  });

  it("R4: a goal of 31 words gives one R4 reason on `goal` naming the count or the limit", () => {
    const reasons = lint(withField("goal", `${words(31)}.`));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
    expect(reasons[0]!.message).toMatch(/31|30/);
  });

  it("R4: extra whitespace between words does not add words (30 words, multiple spaces)", () => {
    expect(lint(withField("goal", `  ${words(30, "   ")}.  `))).toEqual([]);
  });

  it("R4: tabs and newlines between words do not add words (30 words)", () => {
    expect(lint(withField("goal", `${words(30, " \t\n ")}.`))).toEqual([]);
  });
});

describe("lintBlock: R4 one sentence", () => {
  it('R4: two sentences ("Builds are out. Maya tests them.") give one R4 reason on `goal`', () => {
    const reasons = lint(withField("goal", "Builds are out. Maya tests them."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });

  it("R4: one sentence with a trailing period passes", () => {
    expect(lint(withField("goal", "Maya confirms both apps work."))).toEqual([]);
  });

  it("R4: one sentence with a trailing exclamation mark passes", () => {
    expect(lint(withField("goal", "Maya confirms both apps work!"))).toEqual([]);
  });

  it("R4: one sentence with a trailing question mark passes", () => {
    expect(lint(withField("goal", "Maya confirms both apps work?"))).toEqual([]);
  });

  it("R4: a trailing period followed only by spaces passes", () => {
    expect(lint(withField("goal", "Maya confirms both apps work.   "))).toEqual([]);
  });

  it('R4: "Done!Then more" (a break with no space after it) gives one R4 reason', () => {
    const reasons = lint(withField("goal", "Done!Then more"));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });

  it('R4: "Done? Then more" gives one R4 reason', () => {
    const reasons = lint(withField("goal", "Done? Then more"));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });

  // ADR 0027 decision 4: a run of end marks counts as one end mark.
  it('R4: one sentence ending in a run of periods ("...") passes', () => {
    expect(lint(withField("goal", "Maya confirms both apps work..."))).toEqual([]);
  });

  it('R4: one sentence ending in a mixed run ("?!") passes', () => {
    expect(lint(withField("goal", "Maya confirms both apps work?!"))).toEqual([]);
  });

  it('R4: one sentence ending in a repeated mark ("!!") passes', () => {
    expect(lint(withField("goal", "Maya confirms both apps work!!"))).toEqual([]);
  });

  it('R4: a trailing run ("...") followed only by spaces passes', () => {
    expect(lint(withField("goal", "Maya confirms both apps work...   "))).toEqual([]);
  });

  it('R4: text after a run ("Builds are out... Maya tests them.") gives one R4 reason on `goal`', () => {
    const reasons = lint(withField("goal", "Builds are out... Maya tests them."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });

  it('R4: text after a mixed run ("Done?! Then more") gives one R4 reason on `goal`', () => {
    const reasons = lint(withField("goal", "Done?! Then more"));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });

  it('R4: "e.g." mid-goal counts as more than one sentence (accepted consequence, ADR 0027)', () => {
    const reasons = lint(withField("goal", "Maya confirms, e.g. by logging in, that both apps work."));
    expect(reasons.map((r) => [r.rule, r.field])).toEqual([["R4", "goal"]]);
  });
});

describe("lintBlock: R4 separate reasons", () => {
  it("R4: a goal that is too long, two sentences and vague gives three separate R4 reasons", () => {
    const goal = `Keep an eye on the builds. ${words(30)}.`;
    const reasons = lint(withField("goal", goal));
    const r4 = byRule(reasons, "R4", "goal");
    expect(r4).toHaveLength(3);
    expect(reasons).toHaveLength(3);
    // Exactly one of them is the vague-phrase reason.
    expect(r4.filter((r) => r.message.toLowerCase().includes("keep an eye"))).toHaveLength(1);
  });

  it("R4: the seed H-001 goal passes", () => {
    const reasons = lint(h001());
    expect(byRule(reasons, "R4")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R1 additions: `id`, `request` and `goal` are non-empty strings (ADR 0026)
// ---------------------------------------------------------------------------

describe("lintBlock: R1 non-empty strings", () => {
  const cases: Array<[field: string, value: string, label: string]> = [
    ["id", "", "an empty string"],
    ["request", "", "an empty string"],
    ["goal", "", "an empty string"],
    ["goal", "   ", "only spaces"],
  ];

  for (const [field, value, label] of cases) {
    it(`R1: \`${field}\` as ${label} gives one R1 reason on \`${field}\``, () => {
      const reasons = lint(withField(field, value));
      expect(byRule(reasons, "R1", field)).toHaveLength(1);
    });
  }

  it("R1: with `goal` as an empty string, R4 is skipped", () => {
    const reasons = lint(withField("goal", ""));
    expect(byRule(reasons, "R4")).toEqual([]);
    expect(reasons).toHaveLength(1);
  });

  it("R1: with `goal` as only spaces, R4 is skipped", () => {
    const reasons = lint(withField("goal", "   "));
    expect(byRule(reasons, "R4")).toEqual([]);
    expect(reasons).toHaveLength(1);
  });
});
