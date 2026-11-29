import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, HistorySchema, type Block, type History } from "@/lib/schemas";
import { writeBlock } from "@/lib/blocks";
import { readClock, writeClock } from "@/lib/clock";
import { historyPath } from "@/lib/history";
import { resetState, SIM_START } from "@/lib/state";
import { parseCheckArgs, runCheckCli } from "@/lib/check-cli";

// Plan milestone 5 batch F, step 5, decision 10 (ADR 0033; spec §10):
// `npm run check -- --at <ISO>` writes the clock to `--at` and runs one check;
// without `--at` it uses the current clock. It prints one line per block.
// `lib/check-cli.ts` holds the testable part; `scripts/check.ts` only wires
// process.argv / process.env to it. The mock reader is used unless
// HAWK_AI=real (the real reader, M7; it needs ANTHROPIC_API_KEY, and only it
// adds an "AI: ..." usage line). Every instant is an explicit +08:00 string
// (ADR 0009, 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const seedH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-check-cli-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** Reset, then H-001 approved by Maya at Mon 08:00 (plan decision 12). */
const setupState = (): string => {
  const stateDir = resetOnly();
  writeBlock(stateDir, {
    ...seedH001(),
    status: "live",
    approved_by: "u_maya",
    approved_at: "2026-11-16T08:00:00+08:00",
  });
  return stateDir;
};

const cli = (stateDir: string, argv: string[], env: Record<string, string | undefined> = {}) =>
  runCheckCli({ argv, seedDir: SEED_DIR, stateDir, fixturesPath: FIXTURES, env });

const clockText = (stateDir: string): string => fs.readFileSync(path.join(stateDir, "clock.json"), "utf8");

const loadHistory = (stateDir: string): History =>
  HistorySchema.parse(JSON.parse(fs.readFileSync(historyPath(stateDir, "H-001"), "utf8")));

describe("parseCheckArgs", () => {
  it("check: no arguments means use the current clock", () => {
    expect(parseCheckArgs([])).toEqual({ at: null });
  });

  it("check: --at <ISO> as two arguments", () => {
    expect(parseCheckArgs(["--at", "2026-11-16T13:00:00+08:00"])).toEqual({ at: "2026-11-16T13:00:00+08:00" });
  });

  it("check: --at=<ISO> as one argument", () => {
    expect(parseCheckArgs(["--at=2026-11-16T13:00:00+08:00"])).toEqual({ at: "2026-11-16T13:00:00+08:00" });
  });

  it("check: --at with no value throws", () => {
    expect(() => parseCheckArgs(["--at"])).toThrow();
    expect(() => parseCheckArgs(["--at="])).toThrow();
  });

  it("check: --at must be a +08:00 timestamp; UTC or other offsets throw", () => {
    expect(() => parseCheckArgs(["--at", "2026-11-16T05:00:00Z"])).toThrow();
    expect(() => parseCheckArgs(["--at", "2026-11-16T13:00:00+09:00"])).toThrow();
  });

  it("check: --at that is not a date throws", () => {
    expect(() => parseCheckArgs(["--at", "tomorrow"])).toThrow();
    expect(() => parseCheckArgs(["--at", "2026-11-31T13:00:00+08:00"])).toThrow();
  });

  it("check: an unknown flag or stray argument throws", () => {
    expect(() => parseCheckArgs(["--verbose"])).toThrow();
    expect(() => parseCheckArgs(["2026-11-16T13:00:00+08:00"])).toThrow();
    expect(() => parseCheckArgs(["--at", "2026-11-16T13:00:00+08:00", "--force"])).toThrow();
  });
});

describe("runCheckCli", () => {
  it("check: --at Mon 13:00 writes the clock and records M02 as in_review with one value_changed alert", async () => {
    const stateDir = setupState();

    const lines = await cli(stateDir, ["--at", "2026-11-16T13:00:00+08:00"]);

    expect(readClock(stateDir).toISOString()).toBe(new Date("2026-11-16T13:00:00+08:00").toISOString());
    expect(JSON.parse(clockText(stateDir))).toEqual({ now: "2026-11-16T13:00:00+08:00" });

    const history = loadHistory(stateDir);
    expect(history.items.iphone).toMatchObject({ value: "in_review", since: "2026-11-16T10:02:00+08:00" });
    expect(history.observations.filter((o) => o.message_id === "M02")).toMatchObject([
      { verdict: "accepted", stored_value: "in_review" },
    ]);
    expect(history.alerts.filter((a) => a.type === "value_changed")).toHaveLength(1);
    expect(history.checks.at(-1)?.at).toBe("2026-11-16T13:00:00+08:00");

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/H-001/);
    expect(lines[0]).toMatch(/\bv1\b/);
    expect(lines[0]).toMatch(/checked/);
  });

  it("check: --at after a Mon 09:00 run records only M02 at Mon 13:00", async () => {
    const stateDir = setupState();
    await cli(stateDir, ["--at=2026-11-16T09:00:00+08:00"]);

    const lines = await cli(stateDir, ["--at=2026-11-16T13:00:00+08:00"]);

    const history = loadHistory(stateDir);
    expect(history.checks.map((c) => c.at)).toEqual(["2026-11-16T09:00:00+08:00", "2026-11-16T13:00:00+08:00"]);
    expect(history.missed_checks).toEqual([]);
    expect(history.alerts.map((a) => a.type)).toEqual(["source_blocked", "value_changed"]);
    expect(lines).toHaveLength(1);
  });

  it("check: without --at it runs at the current clock and leaves clock.json as it was", async () => {
    const stateDir = setupState();
    writeClock(stateDir, new Date("2026-11-16T09:00:00+08:00"));
    const before = clockText(stateDir);

    const lines = await cli(stateDir, []);

    expect(clockText(stateDir)).toBe(before);
    expect(loadHistory(stateDir).checks.map((c) => c.at)).toEqual(["2026-11-16T09:00:00+08:00"]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/H-001/);
  });

  it("check: with nothing live it returns a single line and writes no history", async () => {
    const stateDir = resetOnly();

    const lines = await cli(stateDir, ["--at", "2026-11-16T09:00:00+08:00"]);

    expect(lines).toHaveLength(1);
    expect(lines[0]?.length ?? 0).toBeGreaterThan(0);
    expect(fs.existsSync(historyPath(stateDir, "H-001"))).toBe(false);
  });

  it("check: an invalid --at is rejected before the clock is touched", async () => {
    const stateDir = setupState();
    const before = clockText(stateDir);

    await expect(cli(stateDir, ["--at", "2026-11-16T05:00:00Z"])).rejects.toThrow();

    expect(clockText(stateDir)).toBe(before);
    expect(fs.existsSync(historyPath(stateDir, "H-001"))).toBe(false);
  });

  it("check: HAWK_AI=real without ANTHROPIC_API_KEY is rejected before the clock is written", async () => {
    const stateDir = setupState();
    const before = clockText(stateDir);

    await expect(cli(stateDir, ["--at", "2026-11-16T09:00:00+08:00"], { HAWK_AI: "real" })).rejects.toThrow(
      /ANTHROPIC_API_KEY/,
    );

    expect(clockText(stateDir)).toBe(before);
    expect(fs.existsSync(historyPath(stateDir, "H-001"))).toBe(false);
  });

  it("usage: with the mock reader no line is an AI usage line", async () => {
    const stateDir = setupState();

    const lines = await cli(stateDir, ["--at", "2026-11-16T13:00:00+08:00"]);

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((l) => l.startsWith("AI:"))).toEqual([]);
  });

  it("check: an expiry run prints a line naming the block and the expired outcome", async () => {
    const stateDir = resetOnly();
    writeBlock(stateDir, {
      ...seedH001(),
      status: "live",
      approved_by: "u_maya",
      approved_at: "2026-11-16T08:00:00+08:00",
      expires_on: "2026-11-16",
    });

    const lines = await cli(stateDir, ["--at", "2026-11-17T09:00:00+08:00"]);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/H-001/);
    expect(lines[0]).toMatch(/\bv1\b/);
    expect(lines[0]).toMatch(/expired/);
  });
});
