import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AnswerKeySchema,
  BlockSchema,
  HistorySchema,
  type AnswerKey,
  type Block,
  type BlockStatus,
  type History,
} from "@/lib/schemas";
import { MockReader, loadFixtures } from "@/lib/ai";
import { readBlocks, writeBlock } from "@/lib/blocks";
import { historyPath } from "@/lib/history";
import { resetState, SIM_START } from "@/lib/state";
import { runCheck, type CheckSummary } from "@/lib/worker";

// Plan milestone 5 batch G, step 6 (decision 11; ADR 0030–0033; spec §8
// R15–R17, R22–R36, §12): replay the first 8 answer-key slots, Mon 16 09:00 →
// Wed 18 13:00 (all block v1, all run), end to end through `runCheck` with the
// mock reader over fixtures/readings.json. One shared temp state: reset from
// data/seed at SIM_START, then H-001 v1 approved by u_maya at Mon 08:00, as
// the answer key's start_events (plan decision 12; not the R11 flow). History
// is snapshotted after every slot and each slot's delta is compared with the
// key. Every instant comes from the answer key as an explicit +08:00 string;
// real time is never read (ADR 0009, 0010).
//
// The full 17-slot replay (v2 created and approved on Wed, Thu 13:00 skipped,
// done on Mon 23) is M6's `npm run verify`, not this file.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");
const SLOT_COUNT = 8;

const loadKey = (): AnswerKey =>
  AnswerKeySchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "answer-key.json"), "utf8")));

type Slot = AnswerKey["slots"][number];

/** The first 8 slots, in time order (Mon 09:00 → Wed 13:00). */
const firstSlots = (): Slot[] =>
  [...loadKey().slots].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, SLOT_COUNT);

// Slot list for test titles only.
const SLOTS = firstSlots().map((s) => ({ at: s.at }));

const MON_17 = "2026-11-16T17:00:00+08:00";
const TUE_13 = "2026-11-17T13:00:00+08:00";
const TUE_17 = "2026-11-17T17:00:00+08:00";

/** History before anything ran (no file yet). */
const EMPTY: Pick<History, "observations" | "checks" | "missed_checks" | "alerts"> = {
  observations: [],
  checks: [],
  missed_checks: [],
  alerts: [],
};

/** What one slot left behind. */
type Snapshot = {
  at: string;
  summary: CheckSummary | undefined;
  history: History;
  blockStatus: BlockStatus | undefined;
};

/** What one slot added to history, by position (history is append-only). */
type Delta = Pick<History, "observations" | "checks" | "missed_checks" | "alerts">;

let tempRoot = "";
let stateDir = "";
const snapshots: Snapshot[] = [];

const seedH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

const loadHistory = (): History =>
  HistorySchema.parse(JSON.parse(fs.readFileSync(historyPath(stateDir, "H-001"), "utf8")));

const h001Status = (): BlockStatus | undefined =>
  readBlocks(stateDir).find((e) => e.file === "H-001.v1.json")?.block?.status;

beforeAll(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-worker-key-"));
  stateDir = path.join(tempRoot, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });

  const key = loadKey();
  const approval = key.start_events.find((e) => e.type === "version_approved");
  if (!approval || approval.type !== "version_approved" || !approval.at) {
    throw new Error("answer key has no version_approved start event with a time");
  }
  writeBlock(stateDir, {
    ...seedH001(),
    status: "live",
    approved_by: approval.by,
    approved_at: approval.at,
  });

  const reader = new MockReader(loadFixtures(FIXTURES));
  for (const slot of firstSlots()) {
    const summaries = await runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(slot.at), reader });
    snapshots.push({
      at: slot.at,
      summary: summaries.find((s) => s.block_id === "H-001"),
      history: loadHistory(),
      blockStatus: h001Status(),
    });
  }
});

afterAll(() => {
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

const indexOf = (at: string): number => {
  const i = snapshots.findIndex((s) => s.at === at);
  if (i < 0) throw new Error(`no snapshot at ${at} (have ${snapshots.map((s) => s.at).join(", ")})`);
  return i;
};

const snapshotAt = (at: string): Snapshot => snapshots[indexOf(at)]!;

const keySlot = (at: string): Slot => {
  const slot = firstSlots().find((s) => s.at === at);
  if (!slot) throw new Error(`no answer-key slot at ${at}`);
  return slot;
};

/** Entries the slot at `at` appended, compared with the snapshot before it. */
const deltaAt = (at: string): Delta => {
  const i = indexOf(at);
  const before = i === 0 ? EMPTY : snapshots[i - 1]!.history;
  const after = snapshots[i]!.history;
  return {
    observations: after.observations.slice(before.observations.length),
    checks: after.checks.slice(before.checks.length),
    missed_checks: after.missed_checks.slice(before.missed_checks.length),
    alerts: after.alerts.slice(before.alerts.length),
  };
};

const alertKey = (a: { type: string; item?: string | undefined }): string => `${a.type}:${a.item ?? "-"}`;

describe("worker vs answer key: the replay window", () => {
  it("R10: the first 8 answer-key slots run Mon 16 09:00 → Wed 18 13:00, all under block v1", () => {
    const slots = firstSlots();
    expect(slots).toHaveLength(SLOT_COUNT);
    expect(slots[0]?.at).toBe("2026-11-16T09:00:00+08:00");
    expect(slots.at(-1)?.at).toBe("2026-11-18T13:00:00+08:00");
    expect(slots.every((s) => s.run && s.block_version === 1)).toBe(true);
    expect(snapshots.map((s) => s.at)).toEqual(slots.map((s) => s.at));
  });

  it.each(SLOTS)("R10: $at the approved live H-001 v1 ran and was checked", ({ at }) => {
    expect(snapshotAt(at).summary, `slot ${at}: H-001 summary`).toMatchObject({
      block_id: "H-001",
      version: 1,
      outcome: "checked",
    });
  });
});

describe("worker vs answer key: per slot", () => {
  it.each(SLOTS)("R15: $at messages read equal messages_read", ({ at }) => {
    expect(snapshotAt(at).summary?.read, `slot ${at}: summary.read`).toEqual(keySlot(at).messages_read);
  });

  it.each(SLOTS)("R22–R29: $at observations match", ({ at }) => {
    const actual = deltaAt(at).observations;
    const has = (id: string): boolean => actual.some((o) => o.message_id === id);
    // or_no_readings (M07): an entry may be absent if that message gave no observation at all.
    const expected = keySlot(at).observations.filter((e) => !(e.or_no_readings === true && !has(e.message_id)));

    expect(
      actual.map((o) => ({
        message_id: o.message_id,
        item: o.item,
        verdict: o.verdict,
        stored_value: o.stored_value ?? undefined,
      })),
      `slot ${at}: new observations (message_id, item, verdict, stored_value) in order`,
    ).toEqual(
      expected.map((e) => ({
        message_id: e.message_id,
        item: e.item,
        verdict: e.verdict,
        stored_value: e.stored_value,
      })),
    );
    expected.forEach((e, i) => {
      if (e.reason !== undefined) expect(actual[i]?.reason, `slot ${at}: reason of observation ${i}`).toBe(e.reason);
    });
  });

  it.each(SLOTS)("R34: $at item values equal items_after", ({ at }) => {
    const items = snapshotAt(at).history.items;
    const values = Object.fromEntries(Object.entries(items).map(([name, state]) => [name, state.value]));
    expect(values, `slot ${at}: history.items values`).toEqual(keySlot(at).items_after);
  });

  it.each(SLOTS)("R36: $at new alerts (type, item) equal the slot's alerts", ({ at }) => {
    const actual = deltaAt(at).alerts.map(alertKey).sort();
    const expected = keySlot(at).alerts.map(alertKey).sort();
    expect(actual, `slot ${at}: new alerts`).toEqual(expected);
  });

  it.each(SLOTS)("R17: $at the new check record has blocked_sources and check_status from the key", ({ at }) => {
    const slot = keySlot(at);
    expect(deltaAt(at).checks, `slot ${at}: exactly one new check record`).toEqual([
      { at, block_version: slot.block_version, status: slot.check_status, blocked_sources: slot.blocked_sources },
    ]);
  });

  it.each(SLOTS)("R33: $at newly missed slots equal missed_checks_new", ({ at }) => {
    expect(
      deltaAt(at).missed_checks.map((m) => m.slot),
      `slot ${at}: new missed_checks slots`,
    ).toEqual(keySlot(at).missed_checks_new);
  });

  it.each(SLOTS)("R31: $at the H-001 block file status equals status_after", ({ at }) => {
    expect(snapshotAt(at).blockStatus, `slot ${at}: readBlocks H-001.v1.json status`).toBe(keySlot(at).status_after);
  });

  it.each(SLOTS)("R22: $at messages with no readings produced no observations", ({ at }) => {
    const ids = keySlot(at).no_reading_messages;
    const offending = deltaAt(at).observations.filter((o) => ids.includes(o.message_id));
    expect(offending, `slot ${at}: observations for ${ids.join(", ") || "none"}`).toEqual([]);
  });
});

describe("worker vs answer key: whole Mon–Wed replay", () => {
  it("R17: exactly one source_blocked alert across all 8 slots, raised at Mon 09:00", () => {
    const final = snapshots.at(-1)!.history;
    const blocked = final.alerts.filter((a) => a.type === "source_blocked");
    expect(blocked).toHaveLength(1);
    expect(blocked[0]?.at).toBe("2026-11-16T09:00:00+08:00");
  });

  it("R29: Mon 17:00 records M03 as a duplicate and raises no alert (demo moment 3)", () => {
    const delta = deltaAt(MON_17);
    expect(delta.observations.map((o) => [o.message_id, o.verdict])).toEqual([["M03", "duplicate"]]);
    expect(delta.alerts).toEqual([]);
  });

  it("R36: Tue 13:00 raises two claim_without_proof alerts, one per app (demo moment 4)", () => {
    const delta = deltaAt(TUE_13);
    expect(delta.alerts.map(alertKey).sort()).toEqual(["claim_without_proof:android", "claim_without_proof:iphone"]);
  });

  it("R27: Tue 17:00 (M07, Kim asks for confirmed) changes no item state and raises no alert", () => {
    const before = snapshotAt(TUE_13).history.items;
    const after = snapshotAt(TUE_17).history.items;
    expect(after).toEqual(before);
    expect(deltaAt(TUE_17).alerts).toEqual([]);
    expect(deltaAt(TUE_17).observations.every((o) => o.verdict === "rejected")).toBe(true);
  });

  it("R33: on-time checks Mon–Wed record no missed slot and no check_missed alert", () => {
    const final = snapshots.at(-1)!.history;
    expect(final.missed_checks).toEqual([]);
    expect(final.alerts.filter((a) => a.type === "check_missed")).toEqual([]);
  });
});
