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
const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));

// Mon 16 Nov 2026, 08:00 Singapore time (spec §7 Clock, SIM_START).
const NOW = new Date("2026-11-16T08:00:00+08:00");

const lint = (raw: unknown, people: Person[] = loadPeople()): LintReason[] =>
  lintBlock(raw, { now: NOW, people });

/** `[rule, field]` pairs, the exact shape every case asserts. */
const pairs = (reasons: LintReason[]): Array<[string, string]> =>
  reasons.map((r) => [r.rule, r.field]);

/** H-001 with one top-level field replaced. */
const withField = (field: string, value: unknown): Obj => ({ ...h001(), [field]: value });

/** A clean H-001 clone, changed by `change`. */
const edited = (change: (block: Obj) => void): Obj => {
  const block = h001();
  change(block);
  return block;
};

/** Walk nested objects in a block, e.g. `at(block, "items", "iphone", "values")`. */
const at = (obj: Obj, ...keys: string[]): Obj =>
  keys.reduce<Obj>((current, key) => current[key] as Obj, obj);

/** H-001 with `items.<item>.values.<value>` (a proof rule) replaced. */
const withProofRule = (item: string, value: string, rule: unknown): Obj =>
  edited((b) => {
    at(b, "items", item, "values")[value] = rule;
  });

/** H-001 with `done_when.all[index]` replaced. */
const withDoneEntry = (index: number, entry: unknown): Obj =>
  edited((b) => {
    (at(b, "done_when").all as unknown[])[index] = entry;
  });

/** H-001 with `check_times` changed. */
const withCheckTimes = (change: (checkTimes: Obj) => void): Obj =>
  edited((b) => change(at(b, "check_times")));

// ---------------------------------------------------------------------------
// Guard
// ---------------------------------------------------------------------------

describe("lintBlock: R5–R8 guard", () => {
  it("R9: seed H-001 (valid items, done rule, people and alerts) returns no reasons", () => {
    expect(lint(h001())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R5: at least one item; each item ≥ 2 values; each proof rule valid
// ---------------------------------------------------------------------------

describe("lintBlock: R5 items and values", () => {
  it("R5: `items: {}` (zero items) gives exactly one R5 reason on `items`", () => {
    expect(pairs(lint(withField("items", {})))).toEqual([["R5", "items"]]);
  });

  it("R5: an item with only one value gives one R5 reason on `items.iphone.values`", () => {
    // Keeps `confirmed`, which done_when references, so no R6 reason appears.
    const block = edited((b) => {
      at(b, "items", "iphone").values = { confirmed: { author_in: ["u_maya"] } };
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone.values"]]);
  });

  it("R5: two values (the minimum) pass", () => {
    const block = edited((b) => {
      at(b, "items", "iphone").values = {
        claimed: { requires: [] },
        confirmed: { author_in: ["u_maya"] },
      };
    });
    expect(lint(block)).toEqual([]);
  });
});

describe("lintBlock: R5 item shape (R5, not R1; R6 skipped for that item)", () => {
  it('R5: an item that is not an object (`items.iphone = "x"`) gives one R5 reason on `items.iphone`', () => {
    const block = edited((b) => {
      at(b, "items").iphone = "x";
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone"]]);
  });

  it("R5: an item with `values` missing gives one R5 reason on `items.iphone.values`", () => {
    const block = edited((b) => {
      delete at(b, "items", "iphone").values;
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone.values"]]);
  });

  it("R5: an item with `values: []` (not an object) gives one R5 reason on `items.iphone.values`", () => {
    const block = edited((b) => {
      at(b, "items", "iphone").values = [];
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone.values"]]);
  });

  it("R5: an item with `label` missing gives one R5 reason on `items.iphone.label`", () => {
    const block = edited((b) => {
      delete at(b, "items", "iphone").label;
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone.label"]]);
  });

  it('R5: an item with `label: ""` gives one R5 reason on `items.iphone.label`', () => {
    const block = edited((b) => {
      at(b, "items", "iphone").label = "";
    });
    expect(pairs(lint(block))).toEqual([["R5", "items.iphone.label"]]);
  });
});

describe("lintBlock: R5 proof rules", () => {
  it('R5: `requires: ["phone"]` gives one R5 reason on the proof rule, naming "phone"', () => {
    const reasons = lint(withProofRule("iphone", "link_only", { requires: ["phone"] }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.link_only"]]);
    expect(reasons[0]!.message).toContain("phone");
  });

  it('R5: `requires: "url"` (not a list) gives one R5 reason on the proof rule', () => {
    const reasons = lint(withProofRule("iphone", "link_only", { requires: "url" }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.link_only"]]);
  });

  it("R5: `requires: [7]` (a non-text entry) gives one R5 reason on the proof rule", () => {
    const reasons = lint(withProofRule("iphone", "link_only", { requires: [7] }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.link_only"]]);
  });

  it("R5: `author_in: []` (empty) gives one R5 reason on the proof rule", () => {
    const reasons = lint(withProofRule("iphone", "confirmed", { author_in: [] }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.confirmed"]]);
  });

  it('R5: `author_in: "u_maya"` (not a list) gives one R5 reason on the proof rule, and no R7', () => {
    const reasons = lint(withProofRule("iphone", "confirmed", { author_in: "u_maya" }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.confirmed"]]);
  });

  it('R5: an unknown proof-rule key (`must`) gives one R5 reason on the proof rule, naming "must"', () => {
    const reasons = lint(withProofRule("iphone", "in_review", { requires: [], must: 1 }));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.in_review"]]);
    expect(reasons[0]!.message).toContain("must");
  });

  it('R5: a proof rule that is not an object (`"x"`) gives one R5 reason on the proof rule', () => {
    const reasons = lint(withProofRule("iphone", "in_review", "x"));
    expect(pairs(reasons)).toEqual([["R5", "items.iphone.values.in_review"]]);
  });

  it('R5: `requires: ["url", "login"]` is a valid proof rule', () => {
    expect(lint(withProofRule("iphone", "link_only", { requires: ["url", "login"] }))).toEqual([]);
  });

  it("R5: `{}` (no keys) is a valid proof rule, like in_review or claimed", () => {
    expect(lint(withProofRule("iphone", "in_review", {}))).toEqual([]);
  });

  it("R5: a proof rule with both `requires` and `author_in` is valid", () => {
    const rule = { requires: ["url"], author_in: ["u_maya"] };
    expect(lint(withProofRule("iphone", "confirmed", rule))).toEqual([]);
  });

  it("R5: problems in two items are each reported, iphone before android", () => {
    const block = edited((b) => {
      at(b, "items", "iphone", "values").link_only = { requires: ["phone"] };
      at(b, "items", "android", "values").link_only = { requires: ["fax"] };
    });
    expect(pairs(lint(block))).toEqual([
      ["R5", "items.iphone.values.link_only"],
      ["R5", "items.android.values.link_only"],
    ]);
  });
});

// ---------------------------------------------------------------------------
// R6: done_when names only defined items and their values
// ---------------------------------------------------------------------------

describe("lintBlock: R6 done rule references", () => {
  it('R6: an undefined item ("website") at index 0 gives one R6 reason on `done_when.all.0.item`, naming it', () => {
    const reasons = lint(withDoneEntry(0, { item: "website", is: "ready" }));
    // No `.is` reason: an undefined item has no values to check against.
    expect(pairs(reasons)).toEqual([["R6", "done_when.all.0.item"]]);
    expect(reasons[0]!.message).toContain("website");
  });

  it('R6: an undefined value ("confirmd") for a defined item at index 1 gives one R6 reason on `done_when.all.1.is`, naming it', () => {
    const reasons = lint(withDoneEntry(1, { item: "iphone", is: "confirmd" }));
    expect(pairs(reasons)).toEqual([["R6", "done_when.all.1.is"]]);
    expect(reasons[0]!.message).toContain("confirmd");
  });

  it("R6: a defined value of a defined item passes (`android` is `in_review`)", () => {
    expect(lint(withDoneEntry(1, { item: "android", is: "in_review" }))).toEqual([]);
  });

  it('R6: skipped when `items` fails R1 (`items: "x"` gives R1 only)', () => {
    expect(pairs(lint(withField("items", "x")))).toEqual([["R1", "items"]]);
  });

  it("R6: skipped for an item whose shape fails R5 (no R6 reason about iphone)", () => {
    const block = edited((b) => {
      at(b, "items").iphone = "x";
    });
    const reasons = lint(block);
    expect(reasons.filter((r) => r.rule === "R6")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// R7: people_who_count and every author_in id exist in people
// ---------------------------------------------------------------------------

describe("lintBlock: R7 people", () => {
  it('R7: an unknown id in `people_who_count` ("u_mayaa") gives one R7 reason on `people_who_count.1`, naming it', () => {
    const reasons = lint(withField("people_who_count", ["u_maya", "u_mayaa"]));
    expect(pairs(reasons)).toEqual([["R7", "people_who_count.1"]]);
    expect(reasons[0]!.message).toContain("u_mayaa");
  });

  it("R7: a non-text entry (7) in `people_who_count` gives one R7 reason on `people_who_count.1`", () => {
    const reasons = lint(withField("people_who_count", ["u_maya", 7]));
    expect(pairs(reasons)).toEqual([["R7", "people_who_count.1"]]);
  });

  it('R7: an unknown `author_in` id ("u_nobody") gives one R7 reason on its path, naming it', () => {
    const reasons = lint(withProofRule("android", "confirmed", { author_in: ["u_nobody"] }));
    expect(pairs(reasons)).toEqual([["R7", "items.android.values.confirmed.author_in.0"]]);
    expect(reasons[0]!.message).toContain("u_nobody");
  });

  it("R7: people come from the context, not from disk (a list without u_kim flags u_kim)", () => {
    const people = loadPeople().filter((p) => p.id !== "u_kim");
    const reasons = lint(h001(), people);
    expect(pairs(reasons)).toEqual([["R7", "people_who_count.2"]]);
    expect(reasons[0]!.message).toContain("u_kim");
  });
});

// ---------------------------------------------------------------------------
// R8: alert_on uses only the six events (R36, ADR 0033); check_times valid
// ---------------------------------------------------------------------------

describe("lintBlock: R8 alert_on", () => {
  it('R8: an unknown event ("daily_digest") gives one R8 reason on `alert_on.1`, naming it', () => {
    const reasons = lint(withField("alert_on", ["value_changed", "daily_digest"]));
    expect(pairs(reasons)).toEqual([["R8", "alert_on.1"]]);
    expect(reasons[0]!.message).toContain("daily_digest");
  });

  it("R8: a non-text entry (5) gives one R8 reason on `alert_on.1`", () => {
    expect(pairs(lint(withField("alert_on", ["done", 5])))).toEqual([["R8", "alert_on.1"]]);
  });

  it("R8: `alert_on: []` gives one R8 reason on `alert_on`", () => {
    expect(pairs(lint(withField("alert_on", [])))).toEqual([["R8", "alert_on"]]);
  });

  it("R8: a single known event passes", () => {
    expect(lint(withField("alert_on", ["done"]))).toEqual([]);
  });

  it("R8: expired (the sixth event, ADR 0033) is a known event and passes", () => {
    expect(lint(withField("alert_on", ["expired"]))).toEqual([]);
  });

  it("R8: all six events together pass", () => {
    const six = ["value_changed", "claim_without_proof", "source_blocked", "check_missed", "done", "expired"];
    expect(lint(withField("alert_on", six))).toEqual([]);
  });

  it('R8: a near miss ("expire") is still unknown and gives one R8 reason on `alert_on.1`', () => {
    expect(pairs(lint(withField("alert_on", ["done", "expire"])))).toEqual([["R8", "alert_on.1"]]);
  });
});

describe("lintBlock: R8 check_times.days", () => {
  const badDays: Array<[label: string, value: unknown]> = [
    ["0", 0],
    ["8", 8],
    ["1.5", 1.5],
    ['"1" (text)', "1"],
  ];
  for (const [label, value] of badDays) {
    it(`R8: day ${label} gives one R8 reason on \`check_times.days.0\``, () => {
      const reasons = lint(withCheckTimes((ct) => (ct.days = [value])));
      expect(pairs(reasons)).toEqual([["R8", "check_times.days.0"]]);
    });
  }

  it("R8: a duplicate day (`[1, 1]`) gives one R8 reason on `check_times.days`", () => {
    const reasons = lint(withCheckTimes((ct) => (ct.days = [1, 1])));
    expect(pairs(reasons)).toEqual([["R8", "check_times.days"]]);
  });

  it("R8: no days (`[]`) gives one R8 reason on `check_times.days`", () => {
    expect(pairs(lint(withCheckTimes((ct) => (ct.days = []))))).toEqual([
      ["R8", "check_times.days"],
    ]);
  });

  it("R8: `days` missing gives one R8 reason on `check_times.days`", () => {
    expect(pairs(lint(withCheckTimes((ct) => delete ct.days)))).toEqual([
      ["R8", "check_times.days"],
    ]);
  });

  it('R8: `days` not a list (`"1-5"`) gives one R8 reason on `check_times.days`', () => {
    expect(pairs(lint(withCheckTimes((ct) => (ct.days = "1-5"))))).toEqual([
      ["R8", "check_times.days"],
    ]);
  });

  it("R8: every day 1–7 passes", () => {
    expect(lint(withCheckTimes((ct) => (ct.days = [1, 2, 3, 4, 5, 6, 7])))).toEqual([]);
  });
});

describe("lintBlock: R8 check_times.times", () => {
  const badTimes: Array<[label: string, value: unknown]> = [
    ['"25:00"', "25:00"],
    ['"9:00"', "9:00"],
    ['"09:60"', "09:60"],
    ['"0900"', "0900"],
    ["9 (a number)", 9],
  ];
  for (const [label, value] of badTimes) {
    it(`R8: time ${label} at index 1 gives one R8 reason on \`check_times.times.1\`, naming it`, () => {
      const reasons = lint(withCheckTimes((ct) => (ct.times = ["13:00", value])));
      expect(pairs(reasons)).toEqual([["R8", "check_times.times.1"]]);
      expect(reasons[0]!.message).toContain(String(value));
    });
  }

  it('R8: a duplicate time (`["09:00", "09:00"]`) gives one R8 reason on `check_times.times`', () => {
    const reasons = lint(withCheckTimes((ct) => (ct.times = ["09:00", "09:00"])));
    expect(pairs(reasons)).toEqual([["R8", "check_times.times"]]);
  });

  it("R8: no times (`[]`) gives one R8 reason on `check_times.times`", () => {
    expect(pairs(lint(withCheckTimes((ct) => (ct.times = []))))).toEqual([
      ["R8", "check_times.times"],
    ]);
  });

  it("R8: `times` missing gives one R8 reason on `check_times.times`", () => {
    expect(pairs(lint(withCheckTimes((ct) => delete ct.times)))).toEqual([
      ["R8", "check_times.times"],
    ]);
  });

  it('R8: `times` not a list (`"09:00"`) gives one R8 reason on `check_times.times`', () => {
    expect(pairs(lint(withCheckTimes((ct) => (ct.times = "09:00"))))).toEqual([
      ["R8", "check_times.times"],
    ]);
  });

  it('R8: the edge times "00:00" and "23:59" pass', () => {
    expect(lint(withCheckTimes((ct) => (ct.times = ["00:00", "23:59"])))).toEqual([]);
  });
});

describe("lintBlock: R8 check_times keys", () => {
  it('R8: an unknown key (`tz`) gives one R8 reason on `check_times`, naming "tz"', () => {
    const reasons = lint(withCheckTimes((ct) => (ct.tz = "x")));
    expect(pairs(reasons)).toEqual([["R8", "check_times"]]);
    expect(reasons[0]!.message).toContain("tz");
  });
});

// ---------------------------------------------------------------------------
// R9 order across R5–R8
// ---------------------------------------------------------------------------

describe("lintBlock: R5–R8 order", () => {
  it("R9: R5, R6, R7 and R8 problems at once are all reported, sorted by rule number, then block order", () => {
    const block = edited((b) => {
      // R7 on `people_who_count` sits earlier in the block than `items`, yet sorts after R5 and R6.
      b.people_who_count = ["u_maya", "u_raj", "u_nobody"];
      at(b, "items", "iphone", "values").link_only = { requires: ["phone"] };
      at(b, "items", "android", "values").confirmed = { author_in: ["u_ghost"] };
      (at(b, "done_when").all as unknown[])[0] = { item: "website", is: "ready" };
      b.alert_on = ["daily_digest"];
      at(b, "check_times").times = ["25:00"];
    });
    expect(pairs(lint(block))).toEqual([
      ["R5", "items.iphone.values.link_only"],
      ["R6", "done_when.all.0.item"],
      ["R7", "people_who_count.2"],
      ["R7", "items.android.values.confirmed.author_in.0"],
      ["R8", "alert_on.0"],
      ["R8", "check_times.times.0"],
    ]);
  });
});
