import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, HistorySchema, type AlertType, type Block, type History } from "@/lib/schemas";
import { MockReader, loadFixtures, type AiInput, type MessageReader } from "@/lib/ai";
import { readBlocks, writeBlock } from "@/lib/blocks";
import { historyPath } from "@/lib/history";
import { resetState, SIM_START } from "@/lib/state";
import { runCheck, type CheckSummary } from "@/lib/worker";

// Plan milestone 5 batch F, step 5 (ADR 0030, 0031, 0033; spec §8 R10, R17,
// R21, R31–R33). `runCheck({ seedDir, stateDir, now, reader })` runs one check
// for every live, approved block in `stateDir` and writes its history. Run
// order per block: R10 skip → R32 expiry → R33 missed slots → read → AI →
// checks → apply → R31 done → check record → block file if stopped. Every
// test builds its own temp state; every instant is an explicit +08:00 string
// (ADR 0009, 0010). AI readings come only from mock fixtures.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");
const APPROVED_AT = "2026-11-16T08:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

/** H-001 v1 exactly as seeded (status in_review, not approved). */
const seedH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

/** A fresh reset state with no block approved (H-001 in_review, H-002 draft). */
const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-worker-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/**
 * Reset state, then H-001 approved by Maya at Mon 08:00 (plan decision 12; not
 * the R11 flow). `overrides` change the approved block, e.g. `sources` or
 * `expires_on`.
 */
const setupState = (overrides: Partial<Block> = {}): string => {
  const stateDir = resetOnly();
  writeBlock(stateDir, {
    ...seedH001(),
    status: "live",
    approved_by: "u_maya",
    approved_at: APPROVED_AT,
    ...overrides,
  });
  return stateDir;
};

/** Sources without the forbidden T-103, so a check is `ok` unless the AI fails. */
const ALLOWED_ONLY: Partial<Block> = { sources: ["T-101", "T-102"] };

const mockReader = (fixtures: Record<string, unknown> = loadFixtures(FIXTURES)): MessageReader =>
  new MockReader(fixtures);

/** Wraps a reader and records every message id it is asked to read, in call order. */
const recording = (inner: MessageReader = mockReader()): MessageReader & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    read(input: AiInput) {
      calls.push(input.message.id);
      return inner.read(input);
    },
  };
};

/** A reader that rejects (as after the SDK's retries) for the given message ids. */
const failingOn = (ids: string[], inner: MessageReader = mockReader()): MessageReader & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    async read(input: AiInput) {
      calls.push(input.message.id);
      if (ids.includes(input.message.id)) throw new Error(`simulated AI failure on ${input.message.id}`);
      return inner.read(input);
    },
  };
};

const run = (stateDir: string, at: string, reader: MessageReader = mockReader()): Promise<CheckSummary[]> =>
  runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(at), reader });

/** Runs each slot in order with the same reader; returns the H-001 summary per slot. */
const runSlots = async (stateDir: string, slots: string[], reader: MessageReader = mockReader()) => {
  const out: Array<CheckSummary | undefined> = [];
  for (const at of slots) {
    const summaries = await run(stateDir, at, reader);
    out.push(summaries.find((s) => s.block_id === "H-001"));
  }
  return out;
};

const h001Of = (summaries: CheckSummary[]): CheckSummary => {
  const found = summaries.find((s) => s.block_id === "H-001");
  if (!found) throw new Error(`no H-001 summary in ${JSON.stringify(summaries)}`);
  return found;
};

const historyFile = (stateDir: string, blockId = "H-001"): string => historyPath(stateDir, blockId);

const loadHistory = (stateDir: string, blockId = "H-001"): History =>
  HistorySchema.parse(JSON.parse(fs.readFileSync(historyFile(stateDir, blockId), "utf8")));

const stateBlock = (stateDir: string, file = "H-001.v1.json"): Block => {
  const entry = readBlocks(stateDir).find((e) => e.file === file);
  if (!entry?.block) throw new Error(`${file} missing or invalid in state`);
  return entry.block;
};

const alertTypes = (history: History): AlertType[] => history.alerts.map((a) => a.type);
const countOf = (types: AlertType[], type: AlertType): number => types.filter((t) => t === type).length;

// Check slots Mon 16 Nov → Mon 23 Nov (check_times Mon–Fri 09/13/17).
const MON = ["2026-11-16T09:00:00+08:00", "2026-11-16T13:00:00+08:00", "2026-11-16T17:00:00+08:00"];
const TUE = ["2026-11-17T09:00:00+08:00", "2026-11-17T13:00:00+08:00", "2026-11-17T17:00:00+08:00"];
const WED = ["2026-11-18T09:00:00+08:00", "2026-11-18T13:00:00+08:00", "2026-11-18T17:00:00+08:00"];
const THU_NO_1300 = ["2026-11-19T09:00:00+08:00", "2026-11-19T17:00:00+08:00"];
const FRI = ["2026-11-20T09:00:00+08:00", "2026-11-20T13:00:00+08:00", "2026-11-20T17:00:00+08:00"];
const MON23 = ["2026-11-23T09:00:00+08:00", "2026-11-23T13:00:00+08:00"];

/** Every slot up to and including Fri 13:00 (Thu 13:00 skipped, as in the answer key). */
const UP_TO_FRI_1300 = [...MON, ...TUE, ...WED, ...THU_NO_1300, ...FRI.slice(0, 2)];

// --- R10 ---------------------------------------------------------------------

describe("runCheck: R10 only live, approved blocks run", () => {
  it("R10: before any approval nothing runs and no history file is written", async () => {
    const stateDir = resetOnly();
    const reader = recording();

    const summaries = await run(stateDir, MON[0]!, reader);

    expect(summaries).toEqual([]);
    expect(reader.calls).toEqual([]);
    expect(fs.existsSync(historyFile(stateDir, "H-001"))).toBe(false);
    expect(fs.existsSync(historyFile(stateDir, "H-002"))).toBe(false);
  });

  it("R10: once H-001 is approved only H-001 runs; the H-002 draft never does", async () => {
    const stateDir = setupState();

    const summaries = await run(stateDir, MON[0]!);

    expect(summaries.map((s) => s.block_id)).toEqual(["H-001"]);
    expect(fs.existsSync(historyFile(stateDir, "H-001"))).toBe(true);
    expect(fs.existsSync(historyFile(stateDir, "H-002"))).toBe(false);
  });

  it("R10: a block marked live but with approved_by null is skipped", async () => {
    const stateDir = setupState({ approved_by: null, approved_at: null });
    const reader = recording();

    expect(await run(stateDir, MON[0]!, reader)).toEqual([]);
    expect(reader.calls).toEqual([]);
    expect(fs.existsSync(historyFile(stateDir))).toBe(false);
  });

  it("R10: an approved block that is paused is skipped", async () => {
    const stateDir = setupState({ status: "paused" });

    expect(await run(stateDir, MON[0]!)).toEqual([]);
    expect(fs.existsSync(historyFile(stateDir))).toBe(false);
  });

  it("R10: a stopped block is skipped and its file is left as it was", async () => {
    const stateDir = setupState({ status: "stopped", stop_reason: "manual" });
    const before = fs.readFileSync(path.join(stateDir, "blocks", "H-001.v1.json"), "utf8");
    const reader = recording();

    expect(await run(stateDir, MON[0]!, reader)).toEqual([]);
    expect(reader.calls).toEqual([]);
    expect(fs.existsSync(historyFile(stateDir))).toBe(false);
    expect(fs.readFileSync(path.join(stateDir, "blocks", "H-001.v1.json"), "utf8")).toBe(before);
  });
});

// --- First checks, R17 -------------------------------------------------------

describe("runCheck: first checks and blocked sources (R15–R17)", () => {
  it("R17: Mon 09:00 reads M01, reports T-103 blocked, is partial, and alerts source_blocked once", async () => {
    const stateDir = setupState();

    const summary = h001Of(await run(stateDir, MON[0]!));

    expect(summary).toMatchObject({
      block_id: "H-001",
      version: 1,
      outcome: "checked",
      status: "partial",
      read: ["M01"],
      blocked: ["T-103"],
      alerts: ["source_blocked"],
    });

    const history = loadHistory(stateDir);
    expect(history.last_seen["T-101"]).toBe("M01");
    expect(history.observations).toEqual([]);
    expect(history.checks).toEqual([
      { at: "2026-11-16T09:00:00+08:00", block_version: 1, status: "partial", blocked_sources: ["T-103"] },
    ]);
    expect(alertTypes(history)).toEqual(["source_blocked"]);
    expect(history.alerts[0]?.at).toBe("2026-11-16T09:00:00+08:00");
  });

  it("R17: Mon 13:00 after Mon 09:00 records M02 as in_review with value_changed and no second source_blocked", async () => {
    const stateDir = setupState();
    await run(stateDir, MON[0]!);

    const summary = h001Of(await run(stateDir, MON[1]!));

    expect(summary).toMatchObject({
      outcome: "checked",
      status: "partial",
      read: ["M02"],
      blocked: ["T-103"],
      alerts: ["value_changed"],
    });

    const history = loadHistory(stateDir);
    expect(history.items.iphone).toMatchObject({ value: "in_review", since: "2026-11-16T10:02:00+08:00" });
    expect(history.items.android).toMatchObject({ value: "not_recorded", since: null });
    expect(history.last_seen["T-101"]).toBe("M02");
    expect(history.checks).toHaveLength(2);
    expect(history.checks[1]).toEqual({
      at: "2026-11-16T13:00:00+08:00",
      block_version: 1,
      status: "partial",
      blocked_sources: ["T-103"],
    });
    expect(countOf(alertTypes(history), "source_blocked")).toBe(1);
    expect(alertTypes(history)).toEqual(["source_blocked", "value_changed"]);
    expect(history.observations.map((o) => [o.message_id, o.verdict, o.stored_value])).toEqual([
      ["M02", "accepted", "in_review"],
    ]);
  });

  it("R17: with only allowed sources the check is ok and nothing is blocked", async () => {
    const stateDir = setupState(ALLOWED_ONLY);

    const summary = h001Of(await run(stateDir, MON[0]!));

    expect(summary).toMatchObject({ outcome: "checked", status: "ok", blocked: [], alerts: [] });
    expect(loadHistory(stateDir).checks[0]).toMatchObject({ status: "ok", blocked_sources: [] });
  });
});

// --- R33 missed checks -------------------------------------------------------

describe("runCheck: R33 missed checks", () => {
  it("R33: Mon 17:00 straight after Mon 09:00 records the Mon 13:00 miss once and reads M02 then M03", async () => {
    const stateDir = setupState();
    await run(stateDir, MON[0]!);

    const summary = h001Of(await run(stateDir, MON[2]!));

    expect(summary.read).toEqual(["M02", "M03"]);
    expect(countOf(summary.alerts, "check_missed")).toBe(1);

    const history = loadHistory(stateDir);
    expect(history.missed_checks).toEqual([
      { slot: "2026-11-16T13:00:00+08:00", detected_at: "2026-11-16T17:00:00+08:00" },
    ]);
    expect(countOf(alertTypes(history), "check_missed")).toBe(1);
    expect(history.observations.map((o) => [o.message_id, o.verdict])).toEqual([
      ["M02", "accepted"],
      ["M03", "duplicate"],
    ]);
  });

  it("R33: a partial check counts as a check that ran, so its slot is never recorded as missed", async () => {
    const stateDir = setupState();
    await run(stateDir, MON[0]!);
    expect(loadHistory(stateDir).checks[0]?.status).toBe("partial");

    await run(stateDir, MON[2]!);

    const slots = loadHistory(stateDir).missed_checks.map((m) => m.slot);
    expect(slots).not.toContain("2026-11-16T09:00:00+08:00");
    expect(slots).toEqual(["2026-11-16T13:00:00+08:00"]);
  });

  it("R33: a never-checked block uses approved_at, so a first run at Mon 13:00 records Mon 09:00 as missed", async () => {
    const stateDir = setupState();

    const summary = h001Of(await run(stateDir, MON[1]!));

    expect(summary.read).toEqual(["M01", "M02"]);
    expect(countOf(summary.alerts, "check_missed")).toBe(1);
    expect(loadHistory(stateDir).missed_checks).toEqual([
      { slot: "2026-11-16T09:00:00+08:00", detected_at: "2026-11-16T13:00:00+08:00" },
    ]);
  });

  it("R33: on-time checks record no missed slot and raise no check_missed alert", async () => {
    const stateDir = setupState();
    await runSlots(stateDir, MON);

    const history = loadHistory(stateDir);
    expect(history.missed_checks).toEqual([]);
    expect(countOf(alertTypes(history), "check_missed")).toBe(0);
  });

  it("R33: a miss is recorded only at the next run, not again at the run after", async () => {
    const stateDir = setupState();
    await run(stateDir, MON[0]!);
    await run(stateDir, MON[2]!);

    const summary = h001Of(await run(stateDir, TUE[0]!));

    expect(countOf(summary.alerts, "check_missed")).toBe(0);
    expect(loadHistory(stateDir).missed_checks).toHaveLength(1);
  });

  it("R33: two missed slots give two missed_checks entries and two check_missed alerts", async () => {
    const stateDir = setupState();
    await run(stateDir, MON[0]!);

    const summary = h001Of(await run(stateDir, TUE[0]!));

    expect(countOf(summary.alerts, "check_missed")).toBe(2);
    expect(loadHistory(stateDir).missed_checks).toEqual([
      { slot: "2026-11-16T13:00:00+08:00", detected_at: "2026-11-17T09:00:00+08:00" },
      { slot: "2026-11-16T17:00:00+08:00", detected_at: "2026-11-17T09:00:00+08:00" },
    ]);
  });

  it("R33: a miss is still recorded but raises no alert when check_missed is not in alert_on", async () => {
    const alertOn = seedH001().alert_on.filter((t) => t !== "check_missed");
    const stateDir = setupState({ alert_on: alertOn });

    const summary = h001Of(await run(stateDir, MON[1]!));

    expect(summary.alerts).not.toContain("check_missed");
    expect(loadHistory(stateDir).missed_checks).toHaveLength(1);
    expect(countOf(alertTypes(loadHistory(stateDir)), "check_missed")).toBe(0);
  });
});

// --- R21 AI failure ----------------------------------------------------------

describe("runCheck: R21 a thrown AI error", () => {
  it("R21: a throw on M09 at Fri 17:00 leaves T-102 unseen, still processes M10 on T-101, and the check is partial", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    await runSlots(stateDir, UP_TO_FRI_1300);
    const before = loadHistory(stateDir);
    expect(before.last_seen).toMatchObject({ "T-101": "M07", "T-102": "M08" });

    const reader = failingOn(["M09"]);
    const summary = h001Of(await run(stateDir, FRI[2]!, reader));

    expect(reader.calls).toEqual(["M09", "M10"]);
    expect(summary.read).toEqual(["M10"]);
    expect(summary.status).toBe("partial");
    expect(summary.blocked).toEqual([]);

    const history = loadHistory(stateDir);
    expect(history.last_seen["T-102"]).toBe("M08");
    expect(history.last_seen["T-101"]).toBe("M10");
    expect(history.observations.some((o) => o.message_id === "M09")).toBe(false);
    expect(history.items.android?.value).toBe("access_ready");
    expect(history.items.iphone?.value).toBe("access_ready");
    expect(history.checks.at(-1)).toEqual({
      at: "2026-11-20T17:00:00+08:00",
      block_version: 1,
      status: "partial",
      blocked_sources: [],
    });
  });

  it("R21: the next check with a working reader retries M09 and records it", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    await runSlots(stateDir, UP_TO_FRI_1300);
    await run(stateDir, FRI[2]!, failingOn(["M09"]));

    const summary = h001Of(await run(stateDir, MON23[0]!));

    expect(summary.read).toEqual(["M09"]);
    expect(summary.status).toBe("ok");
    const history = loadHistory(stateDir);
    expect(history.last_seen["T-102"]).toBe("M09");
    expect(history.items.android).toMatchObject({ value: "confirmed", since: "2026-11-20T15:45:00+08:00" });
    expect(history.observations.filter((o) => o.message_id === "M09")).toHaveLength(1);
  });

  it("R21: later messages in the failed thread are not read in that check, and both are retried next check", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    await run(stateDir, MON[0]!);

    const failing = failingOn(["M02"]);
    const summary = h001Of(await run(stateDir, MON[2]!, failing));

    expect(failing.calls).toEqual(["M02"]);
    expect(summary.read).toEqual([]);
    expect(summary.status).toBe("partial");
    let history = loadHistory(stateDir);
    expect(history.last_seen["T-101"]).toBe("M01");
    expect(history.observations).toEqual([]);
    expect(history.items.iphone?.value).toBe("not_recorded");

    const retry = h001Of(await run(stateDir, TUE[0]!));

    expect(retry.read).toEqual(["M02", "M03", "M05"]);
    expect(retry.status).toBe("ok");
    history = loadHistory(stateDir);
    expect(history.last_seen).toMatchObject({ "T-101": "M03", "T-102": "M05" });
    expect(history.observations.map((o) => [o.message_id, o.verdict])).toEqual([
      ["M02", "accepted"],
      ["M03", "duplicate"],
      ["M05", "accepted"],
    ]);
  });

  it("R21: a mock fixture of { error } is a throw: the message stays unseen and the check is partial", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    await run(stateDir, MON[0]!);
    const reader = mockReader({ ...loadFixtures(FIXTURES), M02: { error: "timeout" } });

    const summary = h001Of(await run(stateDir, MON[1]!, reader));

    expect(summary.read).toEqual([]);
    expect(summary.status).toBe("partial");
    expect(loadHistory(stateDir).last_seen["T-101"]).toBe("M01");
  });
});

// --- R20 invalid output ------------------------------------------------------

describe("runCheck: R20 invalid AI output", () => {
  it("R20: invalid output for M02 gives one unclear observation, M02 is marked seen, and nothing is stored", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    const reader = mockReader({ ...loadFixtures(FIXTURES), M02: { readings: "yes" } });
    await run(stateDir, MON[0]!, reader);

    const summary = h001Of(await run(stateDir, MON[1]!, reader));

    expect(summary.read).toEqual(["M02"]);
    // Only a throw makes a check partial (R21); invalid output is a response.
    expect(summary.status).toBe("ok");
    expect(summary.alerts).toEqual([]);

    const history = loadHistory(stateDir);
    expect(history.last_seen["T-101"]).toBe("M02");
    expect(history.items.iphone).toMatchObject({ value: "not_recorded", since: null });
    const m02 = history.observations.filter((o) => o.message_id === "M02");
    expect(m02).toHaveLength(1);
    expect(m02[0]).toMatchObject({
      verdict: "unclear",
      reason: "invalid_ai_output",
      item: null,
      ai_value: null,
      quote: null,
      stored_value: null,
    });
  });

  it("R20: a message marked seen after invalid output is not read again next check", async () => {
    const stateDir = setupState(ALLOWED_ONLY);
    const reader = mockReader({ ...loadFixtures(FIXTURES), M02: { readings: "yes" } });
    await run(stateDir, MON[0]!, reader);
    await run(stateDir, MON[1]!, reader);

    const next = recording();
    const summary = h001Of(await run(stateDir, MON[2]!, next));

    expect(next.calls).toEqual(["M03"]);
    expect(summary.read).toEqual(["M03"]);
  });
});

// --- Processing order --------------------------------------------------------

describe("runCheck: processing order (ADR 0033)", () => {
  it("R21: new messages from all threads run in timestamp-then-id order, so Fri 17:00 reads M09 (T-102) before M10 (T-101)", async () => {
    const stateDir = setupState();
    await runSlots(stateDir, UP_TO_FRI_1300);
    const reader = recording();

    const summary = h001Of(await run(stateDir, FRI[2]!, reader));

    expect(reader.calls).toEqual(["M09", "M10"]);
    expect(summary.read).toEqual(["M09", "M10"]);
    expect(summary.alerts).toEqual(["value_changed", "value_changed"]);
    const history = loadHistory(stateDir);
    expect(history.observations.slice(-2).map((o) => o.message_id)).toEqual(["M09", "M10"]);
    expect(history.alerts.slice(-2).map((a) => a.item)).toEqual(["android", "iphone"]);
    expect(history.items.android?.value).toBe("confirmed");
    expect(history.items.iphone?.value).toBe("access_ready");
  });
});

// --- R31 done ----------------------------------------------------------------

describe("runCheck: R31 done", () => {
  const ALL_TO_MON23_1300 = [...UP_TO_FRI_1300, FRI[2]!, ...MON23];

  it("R31: both items confirmed at Mon 23 13:00 → done alert, block file stopped/done, outcome done", async () => {
    const stateDir = setupState();
    const seedBefore = fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8");

    const summaries = await runSlots(stateDir, ALL_TO_MON23_1300);

    const last = summaries.at(-1);
    expect(last).toMatchObject({ block_id: "H-001", version: 1, outcome: "done", read: ["M11"] });
    expect(last?.alerts).toEqual(["value_changed", "done"]);
    expect(summaries.slice(0, -1).every((s) => s?.outcome === "checked")).toBe(true);

    const block = stateBlock(stateDir);
    expect(block.status).toBe("stopped");
    expect(block.stop_reason).toBe("done");

    const history = loadHistory(stateDir);
    expect(countOf(alertTypes(history), "done")).toBe(1);
    expect(history.alerts.at(-1)?.type).toBe("done");
    expect(history.items).toMatchObject({ iphone: { value: "confirmed" }, android: { value: "confirmed" } });
    // The done run still records its check.
    expect(history.checks.at(-1)).toMatchObject({ at: "2026-11-23T13:00:00+08:00", block_version: 1 });

    // The worker writes state only; the seed is never touched.
    expect(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")).toBe(seedBefore);
  });

  it("R31: a later run skips the stopped block and appends nothing", async () => {
    const stateDir = setupState();
    await runSlots(stateDir, ALL_TO_MON23_1300);
    const historyBefore = fs.readFileSync(historyFile(stateDir), "utf8");
    const reader = recording();

    const summaries = await run(stateDir, "2026-11-23T17:00:00+08:00", reader);

    expect(summaries.filter((s) => s.block_id === "H-001")).toEqual([]);
    expect(reader.calls).toEqual([]);
    expect(fs.readFileSync(historyFile(stateDir), "utf8")).toBe(historyBefore);
  });

  it("R31: one item confirmed is not done; the block stays live", async () => {
    const stateDir = setupState();
    await runSlots(stateDir, [...UP_TO_FRI_1300, FRI[2]!]);

    expect(stateBlock(stateDir).status).toBe("live");
    expect(countOf(alertTypes(loadHistory(stateDir)), "done")).toBe(0);
  });
});

// --- R32 expiry --------------------------------------------------------------

describe("runCheck: R32 expiry", () => {
  it("R32: the day after expires_on the block stops as expired with one expired alert, reads nothing and writes no check", async () => {
    const stateDir = setupState({ expires_on: "2026-11-16" });
    const reader = recording();

    const summary = h001Of(await run(stateDir, "2026-11-17T09:00:00+08:00", reader));

    expect(summary).toMatchObject({ block_id: "H-001", version: 1, outcome: "expired", read: [], alerts: ["expired"] });
    expect(reader.calls).toEqual([]);

    const block = stateBlock(stateDir);
    expect(block.status).toBe("stopped");
    expect(block.stop_reason).toBe("expired");

    const history = loadHistory(stateDir);
    expect(alertTypes(history)).toEqual(["expired"]);
    expect(history.alerts[0]?.at).toBe("2026-11-17T09:00:00+08:00");
    expect(history.checks).toEqual([]);
    // Mon 09:00, 13:00 and 17:00 passed unchecked, but an expiry run records no misses.
    expect(history.missed_checks).toEqual([]);
    expect(history.observations).toEqual([]);
    expect(history.last_seen).toEqual({});
  });

  it("R32: on its last day (expires_on 2026-11-16, run Mon 13:00) the block still checks", async () => {
    const stateDir = setupState({ expires_on: "2026-11-16" });

    const summary = h001Of(await run(stateDir, MON[1]!));

    expect(summary.outcome).toBe("checked");
    expect(summary.read).toEqual(["M01", "M02"]);
    expect(stateBlock(stateDir).status).toBe("live");
    expect(alertTypes(loadHistory(stateDir))).not.toContain("expired");
  });

  it("R32: 'past' is the Singapore date: 23:59:59 on the last day still runs, 00:00:00 the next day expires", async () => {
    const lastSecond = setupState({ expires_on: "2026-11-16" });
    expect(h001Of(await run(lastSecond, "2026-11-16T23:59:59+08:00")).outcome).toBe("checked");

    const nextDay = setupState({ expires_on: "2026-11-16" });
    expect(h001Of(await run(nextDay, "2026-11-17T00:00:00+08:00")).outcome).toBe("expired");
  });

  it("R32: expiry is decided before reading, so Dec 19 expires H-001 even though its messages would make it done", async () => {
    const stateDir = setupState();
    const reader = recording();

    const summary = h001Of(await run(stateDir, "2026-12-19T09:00:00+08:00", reader));

    expect(summary.outcome).toBe("expired");
    expect(reader.calls).toEqual([]);
    expect(stateBlock(stateDir).stop_reason).toBe("expired");
    expect(alertTypes(loadHistory(stateDir))).toEqual(["expired"]);
  });

  it("R32: on Dec 18 (expires_on) H-001 still runs", async () => {
    const stateDir = setupState();

    const summary = h001Of(await run(stateDir, "2026-12-18T09:00:00+08:00"));

    expect(summary.outcome).not.toBe("expired");
    expect(stateBlock(stateDir).stop_reason).not.toBe("expired");
  });

  it("R32: an expired block is skipped by later runs", async () => {
    const stateDir = setupState({ expires_on: "2026-11-16" });
    await run(stateDir, "2026-11-17T09:00:00+08:00");
    const historyBefore = fs.readFileSync(historyFile(stateDir), "utf8");

    expect(await run(stateDir, "2026-11-17T13:00:00+08:00")).toEqual([]);
    expect(fs.readFileSync(historyFile(stateDir), "utf8")).toBe(historyBefore);
  });

  it("R32: without expired in alert_on the block still stops as expired but raises no alert", async () => {
    const alertOn = seedH001().alert_on.filter((t) => t !== "expired");
    const stateDir = setupState({ expires_on: "2026-11-16", alert_on: alertOn });

    const summary = h001Of(await run(stateDir, "2026-11-17T09:00:00+08:00"));

    expect(summary.outcome).toBe("expired");
    expect(summary.alerts).toEqual([]);
    expect(stateBlock(stateDir).stop_reason).toBe("expired");
  });
});

// --- R13: highest live version per block ID (milestone 6, ADR 0034) ------------

describe("runCheck: R13 only the highest live version of a block runs", () => {
  /** Every summary for `blockId`, in order. */
  const summariesFor = (summaries: CheckSummary[], blockId = "H-001"): CheckSummary[] =>
    summaries.filter((s) => s.block_id === blockId);

  /** H-001 v1 approved by Maya at Mon 08:00, as setupState writes it. */
  const liveV1 = (): Block => ({ ...seedH001(), status: "live", approved_by: "u_maya", approved_at: APPROVED_AT });

  it("R13: with two live versions in state (written directly), the worker runs only the highest", async () => {
    const stateDir = setupState();
    writeBlock(stateDir, { ...stateBlock(stateDir), version: 2, sources: ["T-101", "T-102"] });
    const reader = recording();

    const h001 = summariesFor(await run(stateDir, MON[0]!, reader));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(2);
    expect(h001[0]?.blocked).toEqual([]);
    expect(new Set(reader.calls).size).toBe(reader.calls.length);
    expect(loadHistory(stateDir).checks.map((c) => c.block_version)).toEqual([2]);
  });

  it("R13: the highest live version is by number, not file name (v10 runs, not v9)", async () => {
    const stateDir = resetOnly();
    const v1 = liveV1();
    writeBlock(stateDir, { ...v1, version: 9 });
    writeBlock(stateDir, { ...v1, version: 10, sources: ["T-101", "T-102"] });

    const h001 = summariesFor(await run(stateDir, MON[0]!));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(10);
  });

  it("R13: a higher version that is not live does not stop the live one from running", async () => {
    const stateDir = setupState();
    writeBlock(stateDir, { ...stateBlock(stateDir), version: 2, status: "paused" });

    const h001 = summariesFor(await run(stateDir, MON[0]!));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(1);
  });

  it("R13: the highest-live rule is per block ID; another block's live version still runs", async () => {
    const stateDir = setupState();
    const v1 = stateBlock(stateDir);
    writeBlock(stateDir, { ...v1, version: 2 });
    writeBlock(stateDir, { ...v1, id: "H-003", sources: ["T-101"] });

    const summaries = await run(stateDir, MON[0]!);

    expect(summariesFor(summaries, "H-001").map((s) => s.version)).toEqual([2]);
    expect(summariesFor(summaries, "H-003").map((s) => s.version)).toEqual([1]);
  });
});
