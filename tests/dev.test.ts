import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, HistorySchema, type Block, type History } from "@/lib/schemas";
import { MockReader, loadFixtures, type MessageReader } from "@/lib/ai";
import { readBlocks, writeBlock } from "@/lib/blocks";
import { writeClock } from "@/lib/clock";
import { historyPath } from "@/lib/history";
import { resetState, SIM_START } from "@/lib/state";
import { approveVersion } from "@/lib/versions";
import { loadPeople, runCheck } from "@/lib/worker";
import { reset, runNext, runUntil, skipNext, upcomingSlots, type DevContext, type StepResult } from "@/lib/dev";

// Plan milestone 8 batch C, step 3 (spec §10 dev panel, §8 R33, R36–R38;
// ADR 0035). `lib/dev.ts` holds the dev panel steps the Server Actions and the
// `/api/dev/*` Route Handlers share. Each step takes `now` from the clock file
// only (ADR 0009) and returns `{ now, ran, newAlerts }`: the clock after the
// step (+08:00), the worker's run summaries, and only the alerts this step
// appended, only for blocks whose `visible_to` includes the viewer (R38).
// Pinned here: with no live block, runNext / skipNext / runUntil refuse (throw
// a plain Error naming "no live block") and change nothing; upcomingSlots
// gives []. Every test builds its own temp state; every instant is an explicit
// +08:00 string (ADR 0010). The AI is always the mock.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");

const MON_08 = "2026-11-16T08:00:00+08:00";
const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_0930 = "2026-11-16T09:30:00+08:00";
const MON_10 = "2026-11-16T10:00:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";
const MON_1330 = "2026-11-16T13:30:00+08:00";
const MON_17 = "2026-11-16T17:00:00+08:00";
const TUE_09 = "2026-11-17T09:00:00+08:00";
const TUE_13 = "2026-11-17T13:00:00+08:00";
const TUE_16 = "2026-11-17T16:00:00+08:00";
const TUE_17 = "2026-11-17T17:00:00+08:00";
const WED_09 = "2026-11-18T09:00:00+08:00";
const WED_13 = "2026-11-18T13:00:00+08:00";
const WED_17 = "2026-11-18T17:00:00+08:00";
const THU_09 = "2026-11-19T09:00:00+08:00";
const THU_13 = "2026-11-19T13:00:00+08:00";
const THU_1330 = "2026-11-19T13:30:00+08:00";
const THU_17 = "2026-11-19T17:00:00+08:00";
const FRI_09 = "2026-11-20T09:00:00+08:00";
const FRI_13 = "2026-11-20T13:00:00+08:00";
const FRI_17 = "2026-11-20T17:00:00+08:00";
const MON23_09 = "2026-11-23T09:00:00+08:00";
const MON23_13 = "2026-11-23T13:00:00+08:00";
const MON23_17 = "2026-11-23T17:00:00+08:00";

const BLOCKED_TEXT = "Source T-103 is blocked: Hawk is forbidden to read it (forbidden). Block v1.";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

/** A fresh reset state at SIM_START: H-001 v1 in_review, H-002 v1 draft, no history. */
const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-dev-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** A fresh reset plus Maya's v1 approval at Mon 08:00 (demo Part 1 step 4), through approveVersion. */
const approvedV1 = (): string => {
  const stateDir = resetOnly();
  approveVersion(stateDir, {
    blockId: "H-001",
    version: 1,
    by: "u_maya",
    people: loadPeople(SEED_DIR),
    now: new Date(MON_08),
  });
  return stateDir;
};

/** H-001 v1 exactly as seeded, parsed fresh. */
const seedH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

/** A fresh reset with H-001 v1 written live at Mon 08:00 with `overrides` (bypasses approveVersion). */
const liveV1With = (overrides: Partial<Block>): string => {
  const stateDir = resetOnly();
  writeBlock(stateDir, {
    ...seedH001(),
    status: "live",
    approved_by: "u_maya",
    approved_at: MON_08,
    ...overrides,
  });
  return stateDir;
};

const mockReader = (): MessageReader => new MockReader(loadFixtures(FIXTURES));

const ctxFor = (stateDir: string, viewerId = "u_maya"): DevContext => ({
  seedDir: SEED_DIR,
  stateDir,
  reader: mockReader(),
  viewerId,
});

/** The clock file's raw `now` string. */
const clockNow = (stateDir: string): string =>
  (JSON.parse(fs.readFileSync(path.join(stateDir, "clock.json"), "utf8")) as { now: string }).now;

const loadHistory = (stateDir: string, blockId = "H-001"): History =>
  HistorySchema.parse(JSON.parse(fs.readFileSync(historyPath(stateDir, blockId), "utf8")));

/** Every file under `root`, keyed by POSIX relative path, as base64 bytes. */
const snapshot = (root: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(root, full).split(path.sep).join("/")] = fs.readFileSync(full).toString("base64");
    }
  };
  walk(root);
  return out;
};

/** Runs the worker directly at each slot (setup only, not under test), then sets the clock to the last one. */
async function runSlotsDirect(stateDir: string, slots: string[]): Promise<void> {
  const reader = mockReader();
  for (const at of slots) await runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(at), reader });
  const last = slots.at(-1);
  if (last !== undefined) writeClock(stateDir, new Date(last));
}

const alertTypes = (result: StepResult) => result.newAlerts.map((a) => a.type);

/** The parts of an alert's change the toast shows: the message line and "Link to thread". */
const pick = ({ label, from, to, link }: { label: string; from: string; to: string; link: string }) => ({ label, from, to, link });

// --- Run next check -----------------------------------------------------------

describe("lib/dev runNext", () => {
  it("dev: from a fresh reset plus the v1 approval, moves the clock to Mon 09:00 and runs the check", async () => {
    const stateDir = approvedV1();

    const result = await runNext(ctxFor(stateDir));

    expect(clockNow(stateDir)).toBe(MON_09);
    expect(result.now).toBe(MON_09);
    expect(result.ran).toHaveLength(1);
    expect(result.ran[0]?.block_id).toBe("H-001");
    expect(result.ran[0]?.version).toBe(1);
    expect(result.ran[0]?.read).toContain("M01");
    expect(loadHistory(stateDir).checks.map((c) => c.at)).toEqual([MON_09]);
  });

  it("R38: the Mon 09:00 step returns exactly one source_blocked alert for Maya", async () => {
    const stateDir = approvedV1();

    const result = await runNext(ctxFor(stateDir, "u_maya"));

    expect(result.newAlerts).toEqual([{ at: MON_09, blockId: "H-001", type: "source_blocked", text: BLOCKED_TEXT }]);
  });

  it("R38: a viewer not in the block's visible_to gets no alerts, though the check ran and alerted", async () => {
    const stateDir = liveV1With({ visible_to: ["u_maya"] });

    const result = await runNext(ctxFor(stateDir, "u_leo"));

    expect(result.newAlerts).toEqual([]);
    expect(result.ran[0]?.alerts).toEqual(["source_blocked"]);
    expect(loadHistory(stateDir).alerts.map((a) => a.type)).toEqual(["source_blocked"]);
  });

  it("R38: newAlerts holds only the alerts appended by this step, not earlier ones", async () => {
    const stateDir = approvedV1();
    await runNext(ctxFor(stateDir)); // Mon 09:00: source_blocked

    const mon13 = await runNext(ctxFor(stateDir)); // Mon 13:00: M02 → iPhone in_review
    const mon17 = await runNext(ctxFor(stateDir)); // Mon 17:00: M03 duplicate, T-103 still blocked

    expect(mon13.now).toBe(MON_13);
    expect(alertTypes(mon13)).toEqual(["value_changed"]);
    expect(mon13.newAlerts[0]?.at).toBe(MON_13);
    expect(mon17.now).toBe(MON_17);
    expect(mon17.newAlerts).toEqual([]);
  });

  it("dev: moves to the first slot strictly after the clock, even when the clock sits between slots", async () => {
    const stateDir = approvedV1();
    writeClock(stateDir, new Date(MON_10));

    const result = await runNext(ctxFor(stateDir));

    expect(result.now).toBe(MON_13);
    expect(clockNow(stateDir)).toBe(MON_13);
  });

  it("dev: with no live block (fresh reset, nothing approved), refuses with 'no live block' and changes nothing", async () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    await expect(runNext(ctxFor(stateDir))).rejects.toThrow(/no live block/i);

    expect(snapshot(stateDir)).toEqual(before);
    expect(clockNow(stateDir)).toBe(SIM_START);
  });
});

// --- Skip next check ----------------------------------------------------------

describe("lib/dev skipNext", () => {
  it("dev: moves the clock to the next slot + 30 min, runs nothing and returns no alerts", async () => {
    const stateDir = approvedV1();

    const result = await skipNext(ctxFor(stateDir));

    expect(result).toEqual({ now: MON_0930, ran: [], newAlerts: [] });
    expect(clockNow(stateDir)).toBe(MON_0930);
    expect(fs.existsSync(historyPath(stateDir, "H-001"))).toBe(false);
  });

  it("dev: writes no check record and adds no history entry", async () => {
    const stateDir = approvedV1();
    await runNext(ctxFor(stateDir)); // Mon 09:00
    const historyBefore = fs.readFileSync(historyPath(stateDir, "H-001"));
    const blocksBefore = snapshot(path.join(stateDir, "blocks"));

    const result = await skipNext(ctxFor(stateDir)); // next slot Mon 13:00 → 13:30

    expect(result).toEqual({ now: MON_1330, ran: [], newAlerts: [] });
    expect(clockNow(stateDir)).toBe(MON_1330);
    expect(fs.readFileSync(historyPath(stateDir, "H-001")).equals(historyBefore)).toBe(true);
    expect(snapshot(path.join(stateDir, "blocks"))).toEqual(blocksBefore);
  });

  it("dev: after skipping Thu 13:00, the next runNext goes to Thu 17:00 and records the missed slot", async () => {
    const stateDir = approvedV1();
    await runSlotsDirect(stateDir, [MON_09, MON_13, MON_17, TUE_09, TUE_13, TUE_17, WED_09, WED_13, WED_17, THU_09]);

    const skipped = await skipNext(ctxFor(stateDir));
    expect(skipped.now).toBe(THU_1330);

    const result = await runNext(ctxFor(stateDir));

    expect(result.now).toBe(THU_17);
    expect(clockNow(stateDir)).toBe(THU_17);
    expect(result.ran[0]?.alerts).toContain("check_missed");
    expect(result.newAlerts).toEqual([
      {
        at: THU_17,
        blockId: "H-001",
        type: "check_missed",
        text: "Check missed: the Thu 19 Nov 13:00 check did not run. Block v1.",
      },
    ]);
    expect(loadHistory(stateDir).missed_checks).toEqual([{ slot: THU_13, detected_at: THU_17 }]);
  });

  it("dev: with no live block, refuses with 'no live block' and leaves the clock alone", async () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    await expect(skipNext(ctxFor(stateDir))).rejects.toThrow(/no live block/i);

    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- Run until… ---------------------------------------------------------------

describe("lib/dev runUntil", () => {
  it("dev: runUntil(Tue 17:00) from Mon 08:00 runs 6 slots, stops exactly there and returns every new alert in order", async () => {
    const stateDir = approvedV1();

    const result = await runUntil(ctxFor(stateDir), new Date(TUE_17));

    expect(result.now).toBe(TUE_17);
    expect(clockNow(stateDir)).toBe(TUE_17);
    expect(result.ran).toHaveLength(6);
    expect(loadHistory(stateDir).checks.map((c) => c.at)).toEqual([MON_09, MON_13, MON_17, TUE_09, TUE_13, TUE_17]);
    expect(alertTypes(result)).toEqual([
      "source_blocked",
      "value_changed",
      "value_changed",
      "claim_without_proof",
      "claim_without_proof",
    ]);
    expect(result.newAlerts.map((a) => a.at)).toEqual([MON_09, MON_13, TUE_09, TUE_13, TUE_13]);
    // Exactly the alerts the history gained, in the same order.
    expect(result.newAlerts.map(({ at, blockId, type, text }) => ({ at, blockId, type, text }))).toEqual(
      loadHistory(stateDir).alerts.map((a) => ({ at: a.at, blockId: "H-001", type: a.type, text: a.text })),
    );
    // Alerts redesign (2026-11-29): a value change or claim carries its change, for the toast's message and link.
    expect(result.newAlerts.map((a) => (a.change === undefined ? undefined : pick(a.change)))).toEqual([
      undefined,
      { label: "iPhone app", from: "not recorded", to: "in_review", link: "/threads/T-101#M02" },
      { label: "Android app", from: "not recorded", to: "link_only", link: "/threads/T-102#M05" },
      { label: "iPhone app", from: "in_review", to: "claimed", link: "/threads/T-101#M06" },
      { label: "Android app", from: "link_only", to: "claimed", link: "/threads/T-101#M06" },
    ]);
  });

  it("dev: an until time between slots runs only the slots at or before it and leaves the clock at the last one run", async () => {
    const stateDir = approvedV1();

    const result = await runUntil(ctxFor(stateDir), new Date(TUE_16));

    expect(result.ran).toHaveLength(5);
    expect(result.now).toBe(TUE_13);
    expect(clockNow(stateDir)).toBe(TUE_13);
  });

  it("dev: an until time before the next slot runs nothing and leaves the clock unchanged", async () => {
    const stateDir = approvedV1();
    const before = snapshot(stateDir);

    const result = await runUntil(ctxFor(stateDir), new Date("2026-11-16T08:59:00+08:00"));

    expect(result).toEqual({ now: MON_08, ran: [], newAlerts: [] });
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("dev: stops after the check that makes the block done, without error; a later runNext refuses", async () => {
    const stateDir = approvedV1();

    const result = await runUntil(ctxFor(stateDir), new Date(MON23_17));

    // Mon 16 09:00 … Mon 23 13:00: 17 slots (Thu 13:00 is not skipped here); done at Mon 23 13:00.
    expect(result.ran).toHaveLength(17);
    expect(result.ran.at(-1)?.outcome).toBe("done");
    expect(result.now).toBe(MON23_13);
    expect(clockNow(stateDir)).toBe(MON23_13);
    expect(alertTypes(result).at(-1)).toBe("done");
    await expect(runNext(ctxFor(stateDir))).rejects.toThrow(/no live block/i);
  });

  it("dev: with no live block at the start, refuses with 'no live block' and changes nothing", async () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    await expect(runUntil(ctxFor(stateDir), new Date(TUE_17))).rejects.toThrow(/no live block/i);

    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- Reset --------------------------------------------------------------------

describe("lib/dev reset", () => {
  it("dev: restores the seed (H-001 v1 in_review, H-002 draft, no history) and sets the clock to SIM_START", async () => {
    const stateDir = approvedV1();
    await runNext(ctxFor(stateDir));
    await runNext(ctxFor(stateDir));

    const result = await reset(ctxFor(stateDir));

    expect(result).toEqual({ now: SIM_START, ran: [], newAlerts: [] });
    expect(clockNow(stateDir)).toBe(SIM_START);
    expect(fs.readdirSync(path.join(stateDir, "blocks")).sort()).toEqual(["H-001.v1.json", "H-002.v1.json"]);
    for (const name of ["H-001.v1.json", "H-002.v1.json"]) {
      expect(fs.readFileSync(path.join(stateDir, "blocks", name)).equals(
        fs.readFileSync(path.join(SEED_DIR, "blocks", name)),
      )).toBe(true);
    }
    const h001 = readBlocks(stateDir).find((e) => e.file === "H-001.v1.json")?.block;
    expect(h001?.status).toBe("in_review");
    const h002 = JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", "H-002.v1.json"), "utf8")) as { status: string };
    expect(h002.status).toBe("draft");
    expect(fs.readdirSync(path.join(stateDir, "history"))).toEqual([]);
  });
});

// --- Upcoming slots (the Run until select) ------------------------------------

describe("lib/dev upcomingSlots", () => {
  it("dev: lists the next slots strictly after the clock, in order, as +08:00 strings", () => {
    const stateDir = approvedV1();
    writeClock(stateDir, new Date(MON_13));

    expect(upcomingSlots(ctxFor(stateDir), 4)).toEqual([MON_17, TUE_09, TUE_13, TUE_17]);
  });

  it("dev: by default lists one week of H-001 slots (15), from Mon 09:00 to Fri 17:00", () => {
    const stateDir = approvedV1();

    const slots = upcomingSlots(ctxFor(stateDir));

    expect(slots).toHaveLength(15);
    expect(slots[0]).toBe(MON_09);
    expect(slots.at(-1)).toBe(FRI_17);
    expect(slots).toContain(FRI_09);
    expect(slots).toContain(FRI_13);
    expect(slots).not.toContain(MON23_09);
  });

  it("dev: is empty when no block is live", () => {
    const stateDir = resetOnly();

    expect(upcomingSlots(ctxFor(stateDir), 4)).toEqual([]);
  });

  it("dev: never moves the clock or writes anything", () => {
    const stateDir = approvedV1();
    const before = snapshot(stateDir);

    upcomingSlots(ctxFor(stateDir), 4);

    expect(snapshot(stateDir)).toEqual(before);
  });
});
