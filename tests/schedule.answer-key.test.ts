import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { AnswerKeySchema, BlockSchema, type AnswerKey, type Block } from "@/lib/schemas";
import { slotsBetween, missedSlots, isLate, quietDays, isStuck } from "@/lib/schedule";
import { toSgtIso } from "@/lib/sgt";

// Plan milestone 3 batch F (ADRs 0025, 0028, 0029): replay docs/answer-key.json
// slot by slot against lib/schedule.ts. Every instant comes from the answer key
// or an explicit +08:00 string (ADR 0009, ADR 0010).

const ROOT = path.resolve(__dirname, "..");
const readJson = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

// Fresh reads on every call, so tests stay independent.
const loadKey = (): AnswerKey => AnswerKeySchema.parse(readJson("docs", "answer-key.json"));
const loadH001 = (): Block => BlockSchema.parse(readJson("data", "seed", "blocks", "H-001.v1.json"));

const MINUTE_MS = 60_000;
const isoList = (dates: Date[]): string[] => dates.map(toSgtIso);

type Items = Record<string, string>;
const sameItems = (a: Items, b: Items): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => a[k] === b[k]);
};

/** What the walk computes at one answer-key slot. */
type Step = {
  at: string;
  run: boolean;
  /** Run slots: missedSlots(since = previous run slot or start, now = slot). */
  missed: string[] | null;
  /** Skipped slot: isLate at the slot itself and at slot + 30 min (dev-panel skip). */
  lateAtSlot: boolean | null;
  lateAtSkip: boolean | null;
  /** Run slots: lastChangeAt after applying this slot's items_after. */
  lastChangeAt: string | null;
  quiet: number | null;
  stuck: boolean | null;
};

/** Walks the answer key in slot order, as a scheduler would (R33, R35). */
function walk(key: AnswerKey, block: Block): Step[] {
  const start = new Date(key.start);
  let lastRun = start;
  let lastChangeAt = start;
  // Before any run, every item is not_recorded.
  let prevItems: Items = Object.fromEntries(Object.keys(block.items).map((k) => [k, "not_recorded"]));
  const ordered = [...key.slots].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return ordered.map((slot): Step => {
    const at = new Date(slot.at);
    if (!slot.run) {
      const step: Step = {
        at: slot.at,
        run: false,
        missed: null,
        lateAtSlot: isLate(block.check_times, lastRun, at),
        lateAtSkip: isLate(block.check_times, lastRun, new Date(at.getTime() + 30 * MINUTE_MS)),
        lastChangeAt: null,
        quiet: null,
        stuck: null,
      };
      prevItems = slot.items_after;
      return step;
    }
    const missed = isoList(missedSlots(block.check_times, lastRun, at));
    lastRun = at;
    if (!sameItems(slot.items_after, prevItems)) lastChangeAt = at;
    prevItems = slot.items_after;
    return {
      at: slot.at,
      run: true,
      missed,
      lateAtSlot: null,
      lateAtSkip: null,
      lastChangeAt: toSgtIso(lastChangeAt),
      quiet: quietDays(block.check_times.days, lastChangeAt, at),
      stuck: isStuck(
        { check_times: block.check_times, stuck_after_days: block.stuck_after_days },
        lastChangeAt,
        at,
      ),
    };
  });
}

const keySlot = (key: AnswerKey, at: string): AnswerKey["slots"][number] => {
  const slot = key.slots.find((s) => s.at === at);
  if (!slot) throw new Error(`no answer-key slot at ${at}`);
  return slot;
};

const stepAt = (at: string): Step => {
  const step = walk(loadKey(), loadH001()).find((s) => s.at === at);
  if (!step) throw new Error(`no answer-key slot at ${at}`);
  return step;
};

// Slot list for test titles only; each test re-reads the files.
const SLOTS = loadKey().slots.map((s) => ({ at: s.at, run: s.run }));
const RUN_SLOTS = SLOTS.filter((s) => s.run);
const SKIPPED_SLOTS = SLOTS.filter((s) => !s.run);

describe("schedule vs answer key: slots", () => {
  it("schedule: slotsBetween(H-001 check_times, start, last slot) gives the 17 answer-key slot times", () => {
    const key = loadKey();
    const block = loadH001();
    const last = key.slots.at(-1)?.at;
    if (!last) throw new Error("answer key has no slots");
    const got = isoList(slotsBetween(block.check_times, new Date(key.start), new Date(last)));
    expect(key.slots).toHaveLength(17);
    expect(got).toEqual(key.slots.map((s) => s.at));
  });

  it("schedule: the walk starts at the v1 approval, which is the answer key's start", () => {
    const key = loadKey();
    const approval = key.start_events[0];
    if (!approval) throw new Error("answer key has no start_events");
    expect(approval.type).toBe("version_approved");
    expect(approval.at, "start_events[0].at").toBeDefined();
    expect(Date.parse(approval.at ?? "")).toBe(Date.parse(key.start));
  });

  it("schedule: the answer key has exactly one skipped slot, Thu 19 13:00", () => {
    expect(SKIPPED_SLOTS.map((s) => s.at)).toEqual(["2026-11-19T13:00:00+08:00"]);
  });
});

describe("schedule vs answer key: R33 missed checks", () => {
  it.each(RUN_SLOTS)("R33: run slot $at: missedSlots since the previous run equals missed_checks_new", ({ at }) => {
    const expected = keySlot(loadKey(), at).missed_checks_new;
    const step = stepAt(at);
    expect(step.missed, `slot ${at}: computed missedSlots vs answer-key missed_checks_new`).toEqual(expected);
  });

  it.each(SKIPPED_SLOTS)("R33: skipped slot $at: late at slot + 30 min (dev-panel skip), not late at the slot itself", ({ at }) => {
    const step = stepAt(at);
    expect(step.lateAtSlot, `slot ${at}: isLate at the slot itself`).toBe(false);
    expect(step.lateAtSkip, `slot ${at}: isLate at slot + 30 min`).toBe(true);
  });
});

describe("schedule vs answer key: R35 stuck", () => {
  it.each(RUN_SLOTS)("R35: run slot $at: isStuck after the slot's changes equals the answer-key stuck flag", ({ at }) => {
    const expected = keySlot(loadKey(), at).stuck;
    const step = stepAt(at);
    expect(
      step.stuck,
      `slot ${at}: lastChangeAt ${step.lastChangeAt}, quietDays ${step.quiet}; computed isStuck vs answer-key stuck`,
    ).toBe(expected);
  });

  it.each(SKIPPED_SLOTS)("R35: skipped slot $at: the answer key's stuck is null", ({ at }) => {
    expect(keySlot(loadKey(), at).stuck).toBeNull();
  });

  it("R35: the walk shows no change for 2 days at Thu 19 09:00 and 3 days at Fri 20 09:00", () => {
    const thu = stepAt("2026-11-19T09:00:00+08:00");
    const fri = stepAt("2026-11-20T09:00:00+08:00");
    // Last item change: Tue 17 13:00 (M06, both claimed).
    expect(thu.lastChangeAt).toBe("2026-11-17T13:00:00+08:00");
    expect(fri.lastChangeAt).toBe("2026-11-17T13:00:00+08:00");
    expect(thu.quiet).toBe(2);
    expect(fri.quiet).toBe(3);
  });
});
