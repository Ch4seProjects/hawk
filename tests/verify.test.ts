import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AnswerKeySchema, type AnswerKey } from "@/lib/schemas";
import { MockReader, loadFixtures, type AiInput, type MessageReader } from "@/lib/ai";
import { formatReport, replayAnswerKey, runVerifyCli, type SlotReport } from "@/lib/verify";

// Plan milestone 6 batch D, step 3 (decisions 6–9; ADR 0034; spec §8 R13–R17,
// R22–R36, §12, §14 row 6): `replayAnswerKey` replays all 17 answer-key slots
// in its own temporary state folder (reset from the seed, v1 approved by the
// start events, v2 proposed and approved by the Wednesday events) and compares
// every field of each slot with the key. `formatReport` prints one row per slot
// plus a summary; `runVerifyCli` is the testable part of `npm run verify`.
// Every instant comes from the answer key as an explicit +08:00 string; real
// time is never read (ADR 0009, 0010). The AI is the mock here; HAWK_AI=real
// (M7) needs ANTHROPIC_API_KEY and is only checked for its fail-fast error.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const STATE_DIR = path.join(ROOT, "data", "state");
const KEY_PATH = path.join(ROOT, "docs", "answer-key.json");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");
const SLOT_COUNT = 17;

const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";
const TUE_17 = "2026-11-17T17:00:00+08:00";
const WED_09 = "2026-11-18T09:00:00+08:00";
const WED_13 = "2026-11-18T13:00:00+08:00";
const WED_17 = "2026-11-18T17:00:00+08:00";
const THU_09 = "2026-11-19T09:00:00+08:00";
const THU_13 = "2026-11-19T13:00:00+08:00";
const THU_17 = "2026-11-19T17:00:00+08:00";
const FRI_13 = "2026-11-20T13:00:00+08:00";
const FRI_17 = "2026-11-20T17:00:00+08:00";
const MON23_13 = "2026-11-23T13:00:00+08:00";

const loadKey = (): AnswerKey => AnswerKeySchema.parse(JSON.parse(fs.readFileSync(KEY_PATH, "utf8")));

type Slot = AnswerKey["slots"][number];

/** A fresh copy of the key with one slot changed (still schema-valid). */
const keyWith = (at: string, change: (slot: Slot) => Slot): AnswerKey => {
  const key = structuredClone(loadKey());
  const i = key.slots.findIndex((s) => s.at === at);
  if (i < 0) throw new Error(`no answer-key slot at ${at}`);
  key.slots[i] = change(key.slots[i]!);
  return AnswerKeySchema.parse(key);
};

/** A fresh copy of the real fixtures with some message IDs replaced or removed. */
const fixturesWith = (changes: Record<string, unknown | undefined>): Record<string, unknown> => {
  const fixtures = structuredClone(loadFixtures(FIXTURES));
  for (const [id, value] of Object.entries(changes)) {
    if (value === undefined) delete fixtures[id];
    else fixtures[id] = value;
  }
  return fixtures;
};

const replay = (
  fixtures: Record<string, unknown> = loadFixtures(FIXTURES),
  key: AnswerKey = loadKey(),
): Promise<SlotReport[]> => replayAnswerKey({ seedDir: SEED_DIR, key, reader: new MockReader(fixtures) });

const reportAt = (reports: SlotReport[], at: string): SlotReport => {
  const report = reports.find((r) => r.at === at);
  if (!report) throw new Error(`no report at ${at} (have ${reports.map((r) => r.at).join(", ")})`);
  return report;
};

const keySlot = (at: string): Slot => {
  const slot = loadKey().slots.find((s) => s.at === at);
  if (!slot) throw new Error(`no answer-key slot at ${at}`);
  return slot;
};

/** Every file under `dir` (relative path → contents); empty if `dir` does not exist. */
const snapshotDir = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!fs.existsSync(dir)) return out;
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(dir, full).split(path.sep).join("/")] = fs.readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return out;
};

/** Mock reader that records which message IDs it was given. */
class SpyReader implements MessageReader {
  readonly seen: string[] = [];
  private readonly inner: MockReader;
  constructor(fixtures: Record<string, unknown>) {
    this.inner = new MockReader(fixtures);
  }
  read(input: AiInput): Promise<unknown> {
    this.seen.push(input.message.id);
    return this.inner.read(input);
  }
}

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes a fixtures map to a temp file for `runVerifyCli`. */
const fixturesFile = (fixtures: Record<string, unknown>): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-verify-test-"));
  tempDirs.push(dir);
  const file = path.join(dir, "readings.json");
  fs.writeFileSync(file, JSON.stringify(fixtures, null, 2));
  return file;
};

const cli = (fixturesPath: string = FIXTURES, env: Record<string, string | undefined> = {}) =>
  runVerifyCli({ seedDir: SEED_DIR, keyPath: KEY_PATH, fixturesPath, env });

// ---------------------------------------------------------------------------

describe("replayAnswerKey: the real fixtures match the key", () => {
  let reports: SlotReport[] = [];

  beforeAll(async () => {
    reports = await replay();
  });

  it("verify: replays 17 slots, one report per answer-key slot, in key order", () => {
    expect(reports).toHaveLength(SLOT_COUNT);
    expect(reports.map((r) => r.at)).toEqual(loadKey().slots.map((s) => s.at));
  });

  it("R14: all 17 slots match the answer key with no mismatches", () => {
    const failing = reports.filter((r) => !r.pass || r.mismatches.length > 0);
    expect(failing, failing.map((r) => `${r.at}: ${r.mismatches.join("; ")}`).join("\n")).toEqual([]);
  });

  it("R33: each report's run flag equals the key's; Thu 13:00 is skipped (run false) and still passes", () => {
    expect(reports.map((r) => r.run)).toEqual(loadKey().slots.map((s) => s.run));
    expect(reportAt(reports, THU_13)).toEqual({ at: THU_13, run: false, pass: true, mismatches: [] });
  });

  it("R13: Wed 09:00 and Wed 13:00 still pass under v1 while v2 is created and then approved", () => {
    expect(keySlot(WED_09).block_version).toBe(1);
    expect(keySlot(WED_13).block_version).toBe(1);
    expect(reportAt(reports, WED_09).pass).toBe(true);
    expect(reportAt(reports, WED_13).pass).toBe(true);
  });

  it("R14: Wed 17:00 passes as block_version 2 with no blocked sources (v2 dropped T-103)", () => {
    const slot = keySlot(WED_17);
    expect(slot.block_version).toBe(2);
    expect(slot.blocked_sources).toEqual([]);
    expect(slot.check_status).toBe("ok");
    expect(reportAt(reports, WED_17)).toMatchObject({ run: true, pass: true, mismatches: [] });
  });

  it("R14: every v2 slot from Wed 17:00 to Mon 23 13:00 passes, so v2 continued v1's item history", () => {
    const v2 = loadKey().slots.filter((s) => s.block_version === 2);
    expect(v2.length).toBeGreaterThan(0);
    for (const slot of v2) expect(reportAt(reports, slot.at).pass, `slot ${slot.at}`).toBe(true);
  });

  it("R35: Thu 09:00 (stuck true) and Fri 13:00 (stuck false after M08) pass", () => {
    expect(keySlot(THU_09).stuck).toBe(true);
    expect(keySlot(FRI_13).stuck).toBe(false);
    expect(reportAt(reports, THU_09).pass).toBe(true);
    expect(reportAt(reports, FRI_13).pass).toBe(true);
  });

  it("R33: Thu 17:00 passes, recording the skipped Thu 13:00 as missed", () => {
    expect(keySlot(THU_17).missed_checks_new).toEqual([THU_13]);
    expect(reportAt(reports, THU_17).pass).toBe(true);
  });

  it("R31: Mon 23 13:00 passes, ending stopped after done", () => {
    expect(keySlot(MON23_13).status_after).toBe("stopped");
    expect(reportAt(reports, MON23_13).pass).toBe(true);
  });
});

describe("replayAnswerKey: what the reader sees", () => {
  it("R15: the reader is given each read message once, and never M04 from blocked T-103", async () => {
    const reader = new SpyReader(loadFixtures(FIXTURES));
    const reports = await replayAnswerKey({ seedDir: SEED_DIR, key: loadKey(), reader });
    expect(reports.every((r) => r.pass)).toBe(true);
    const expected = loadKey().slots.flatMap((s) => s.messages_read);
    expect([...reader.seen].sort()).toEqual([...expected].sort());
    expect(reader.seen).not.toContain("M04");
  });

  it("R27: M07 with no readings at all still passes Tue 17:00 (or_no_readings)", async () => {
    const reports = await replay(fixturesWith({ M07: { readings: [] } }));
    expect(reportAt(reports, TUE_17)).toMatchObject({ pass: true, mismatches: [] });
    expect(reports.every((r) => r.pass)).toBe(true);
  });
});

describe("replayAnswerKey: a wrong reading makes it fail (decision 9)", () => {
  it("R25: M02 read as link_only (no URL in the text) makes Mon 13:00 fail with a mismatch naming the field", async () => {
    const reports = await replay(
      fixturesWith({
        M02: {
          readings: [{ item: "iphone", value: "link_only", quote: "iOS build 1.4.0 submitted to App Store review." }],
        },
      }),
    );
    expect(reportAt(reports, MON_09).pass).toBe(true);
    const report = reportAt(reports, MON_13);
    expect(report.pass).toBe(false);
    expect(report.mismatches.length).toBeGreaterThan(0);
    expect(report.mismatches.join("\n")).toMatch(/observations|items_after/);
  });

  it("R28: M08 misread as link_only is accepted over claimed, so Fri 13:00 fails", async () => {
    const reports = await replay(
      fixturesWith({
        M08: {
          readings: [
            {
              item: "android",
              value: "link_only",
              quote: "Android build ready for testing: https://builds.example.test/android/1.4.0",
            },
          ],
        },
      }),
    );
    const report = reportAt(reports, FRI_13);
    expect(report.pass).toBe(false);
    expect(report.mismatches.join("\n")).toMatch(/observations|items_after/);
  });

  it("R31: with M11 removed only Mon 23 13:00 fails (not done, not stopped)", async () => {
    const reports = await replay(fixturesWith({ M11: undefined }));
    const failing = reports.filter((r) => !r.pass).map((r) => r.at);
    expect(failing).toEqual([MON23_13]);
    const report = reportAt(reports, MON23_13);
    expect(report.mismatches.length).toBeGreaterThan(0);
    expect(report.mismatches.join("\n")).toMatch(/status_after/);
  });

  it("R31: formatReport for the M11-removed replay shows FAIL on Mon 23 13:00 and a 16/17 summary", async () => {
    const lines = formatReport(await replay(fixturesWith({ M11: undefined })));
    expect(lines).toHaveLength(SLOT_COUNT + 1);
    const row = lines.find((l) => l.includes(MON23_13));
    expect(row).toMatch(/FAIL/);
    expect(lines.at(-1)).toMatch(/16\s*\/\s*17/);
    expect(lines.at(-1)).not.toMatch(/17\s*\/\s*17/);
  });
});

describe("replayAnswerKey: every key field is compared (decision 7)", () => {
  // Each case changes one field of one slot in the key; the real fixtures then
  // disagree with it, so that slot must fail with a mismatch naming the field.
  const cases: { title: string; at: string; field: string; change: (s: Slot) => Slot }[] = [
    {
      title: "R15: messages_read",
      at: MON_09,
      field: "messages_read",
      change: (s) => ({ ...s, messages_read: ["M01", "M02"] }),
    },
    {
      title: "R22: observations",
      at: MON_13,
      field: "observations",
      change: (s) => ({
        ...s,
        observations: s.observations.map((o) => ({ ...o, stored_value: "claimed" })),
      }),
    },
    {
      title: "R22: no_reading_messages",
      at: MON_13,
      field: "no_reading_messages",
      change: (s) => ({ ...s, no_reading_messages: ["M02"] }),
    },
    {
      title: "R34: items_after",
      at: MON_13,
      field: "items_after",
      change: (s) => ({ ...s, items_after: { ...s.items_after, iphone: "claimed" } }),
    },
    { title: "R36: alerts", at: MON_13, field: "alerts", change: (s) => ({ ...s, alerts: [] }) },
    {
      title: "R17: blocked_sources",
      at: WED_17,
      field: "blocked_sources",
      change: (s) => ({ ...s, blocked_sources: ["T-103"] }),
    },
    {
      title: "R17: check_status",
      at: WED_17,
      field: "check_status",
      change: (s) => ({ ...s, check_status: "partial" }),
    },
    {
      title: "R33: missed_checks_new",
      at: THU_17,
      field: "missed_checks_new",
      change: (s) => ({ ...s, missed_checks_new: [] }),
    },
    { title: "R13: block_version", at: WED_17, field: "block_version", change: (s) => ({ ...s, block_version: 1 }) },
    { title: "R31: status_after", at: MON23_13, field: "status_after", change: (s) => ({ ...s, status_after: "live" }) },
    { title: "R35: stuck", at: THU_09, field: "stuck", change: (s) => ({ ...s, stuck: false }) },
  ];

  it.each(cases)("$title: a key that disagrees on it fails that slot with a mismatch naming it", async ({ at, field, change }) => {
    const reports = await replay(loadFixtures(FIXTURES), keyWith(at, change));
    const report = reportAt(reports, at);
    expect(report.pass, `slot ${at} with ${field} changed`).toBe(false);
    expect(report.mismatches.join("\n")).toContain(field);
  });

  it("R36: alerts are compared ignoring order (Fri 17:00 with its alerts reversed still passes)", async () => {
    const key = keyWith(FRI_17, (s) => ({ ...s, alerts: [...s.alerts].reverse() }));
    const reports = await replay(loadFixtures(FIXTURES), key);
    expect(reportAt(reports, FRI_17)).toMatchObject({ pass: true, mismatches: [] });
  });
});

describe("replayAnswerKey: leaves the user's state alone (decision 6)", () => {
  it("verify: data/state and data/seed are byte-for-byte the same after a replay", async () => {
    const stateBefore = snapshotDir(STATE_DIR);
    const seedBefore = snapshotDir(SEED_DIR);
    await replay();
    expect(snapshotDir(STATE_DIR)).toEqual(stateBefore);
    expect(snapshotDir(SEED_DIR)).toEqual(seedBefore);
  });

  it("verify: two replays in a row give the same reports (each starts from a fresh temp state)", async () => {
    const first = await replay();
    const second = await replay();
    expect(second).toEqual(first);
  });
});

describe("formatReport", () => {
  const reports = (): SlotReport[] => [
    { at: MON_09, run: true, pass: true, mismatches: [] },
    { at: MON_13, run: true, pass: false, mismatches: ["items_after: iphone expected in_review, got claimed"] },
    { at: THU_13, run: false, pass: true, mismatches: [] },
  ];

  it("verify: one line per slot with its time and PASS or FAIL, plus a summary line", () => {
    const lines = formatReport(reports());
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain(MON_09);
    expect(lines[0]).toMatch(/PASS/);
    expect(lines[0]).not.toMatch(/FAIL/);
    expect(lines[1]).toContain(MON_13);
    expect(lines[1]).toMatch(/FAIL/);
    expect(lines[2]).toContain(THU_13);
    expect(lines[2]).toMatch(/PASS/);
    expect(lines[3]).toMatch(/2\s*\/\s*3/);
  });

  it("verify: a FAIL line carries its mismatches", () => {
    expect(formatReport(reports())[1]).toContain("items_after: iphone expected in_review, got claimed");
  });
});

describe("runVerifyCli", () => {
  it("R14: with the real seed, key and fixtures it prints 17 PASS rows and a 17/17 summary, exit 0", async () => {
    const { lines, exitCode } = await cli();
    expect(exitCode).toBe(0);
    expect(lines).toHaveLength(SLOT_COUNT + 1);
    const key = loadKey();
    lines.slice(0, SLOT_COUNT).forEach((line, i) => {
      expect(line).toContain(key.slots[i]!.at);
      expect(line).toMatch(/PASS/);
      expect(line).not.toMatch(/FAIL/);
    });
    expect(lines.at(-1)).toMatch(/17\s*\/\s*17/);
  });

  it("R25: a tampered fixtures file (M02 read as link_only) exits 1 and prints a FAIL row", async () => {
    const file = fixturesFile(
      fixturesWith({
        M02: {
          readings: [{ item: "iphone", value: "link_only", quote: "iOS build 1.4.0 submitted to App Store review." }],
        },
      }),
    );
    const { lines, exitCode } = await cli(file);
    expect(exitCode).toBe(1);
    expect(lines.find((l) => l.includes(MON_13))).toMatch(/FAIL/);
    expect(lines.at(-1)).not.toMatch(/17\s*\/\s*17/);
  });

  it("verify: running the CLI leaves data/state and data/seed unchanged", async () => {
    const stateBefore = snapshotDir(STATE_DIR);
    const seedBefore = snapshotDir(SEED_DIR);
    await cli();
    expect(snapshotDir(STATE_DIR)).toEqual(stateBefore);
    expect(snapshotDir(SEED_DIR)).toEqual(seedBefore);
  });

  it("verify: HAWK_AI=real without ANTHROPIC_API_KEY is rejected, naming the missing key", async () => {
    await expect(cli(FIXTURES, { HAWK_AI: "real" })).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });

  it("usage: with the mock reader no line is an AI usage line", async () => {
    const { lines } = await cli();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((l) => l.startsWith("AI:"))).toEqual([]);
  });
});
