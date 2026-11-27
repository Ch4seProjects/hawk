import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClockSchema } from "@/lib/schemas";
import { resetState, SIM_START } from "@/lib/state";

const REAL_SEED_DIR = path.resolve(__dirname, "..", "data", "seed");
const ANSWER_KEY_PATH = path.resolve(__dirname, "..", "docs", "answer-key.json");

// Spec §7 Clock: the simulated week starts Mon 16 Nov, 08:00 Singapore time.
const START = "2026-11-16T08:00:00+08:00";

// Deliberately odd formatting (tabs, no trailing newline) so a copy that
// re-serialises JSON instead of copying bytes is caught.
const FAKE_BLOCK_A = '{"id":"H-901",\t"version":1}';
const FAKE_BLOCK_B = '{\n    "id": "H-902",\n    "version": 1\n}\n';

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-reset-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A small fake seed folder: two blocks plus the chat files read from seed directly. */
const makeFakeSeed = (): string => {
  const seedDir = path.join(makeTempDir(), "seed");
  fs.mkdirSync(path.join(seedDir, "blocks"), { recursive: true });
  fs.writeFileSync(path.join(seedDir, "blocks", "H-901.v1.json"), FAKE_BLOCK_A);
  fs.writeFileSync(path.join(seedDir, "blocks", "H-902.v1.json"), FAKE_BLOCK_B);
  fs.writeFileSync(path.join(seedDir, "people.json"), "[]\n");
  fs.writeFileSync(path.join(seedDir, "threads.json"), "[]\n");
  fs.writeFileSync(path.join(seedDir, "messages.json"), "[]\n");
  return seedDir;
};

/** A state folder path inside a fresh temp dir (not created yet). */
const makeStatePath = (): string => path.join(makeTempDir(), "state");

/**
 * Every entry under `root`, keyed by POSIX relative path. Directories map to
 * the marker "<dir>"; files map to their content as a base64 string, so
 * comparisons are byte-for-byte.
 */
const snapshotTree = (root: string): Record<string, string> => {
  const result: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        result[rel] = "<dir>";
        walk(full);
      } else {
        result[rel] = fs.readFileSync(full).toString("base64");
      }
    }
  };
  walk(root);
  return result;
};

const listDir = (dir: string): string[] => fs.readdirSync(dir).sort();

describe("lib/state SIM_START", () => {
  it("reset: SIM_START is Mon 16 Nov 08:00 +08:00", () => {
    expect(SIM_START).toBe(START);
  });

  it("reset: SIM_START equals start in docs/answer-key.json", () => {
    const key = JSON.parse(fs.readFileSync(ANSWER_KEY_PATH, "utf8")) as { start: unknown };
    expect(SIM_START).toBe(key.start);
  });

  it("reset: SIM_START is a valid clock value", () => {
    expect(ClockSchema.safeParse({ now: SIM_START }).success).toBe(true);
  });
});

describe("lib/state resetState", () => {
  it("reset: creates stateDir if it does not exist", () => {
    const seedDir = makeFakeSeed();
    const stateDir = path.join(makeTempDir(), "nested", "state");
    expect(fs.existsSync(stateDir)).toBe(false);

    resetState({ seedDir, stateDir, start: START });

    expect(fs.statSync(stateDir).isDirectory()).toBe(true);
  });

  it("reset: copies every seed block to stateDir/blocks byte for byte", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    expect(listDir(path.join(stateDir, "blocks"))).toEqual(["H-901.v1.json", "H-902.v1.json"]);
    expect(fs.readFileSync(path.join(stateDir, "blocks", "H-901.v1.json"), "utf8")).toBe(
      FAKE_BLOCK_A,
    );
    expect(fs.readFileSync(path.join(stateDir, "blocks", "H-902.v1.json"), "utf8")).toBe(
      FAKE_BLOCK_B,
    );
  });

  it("reset: does not copy people, threads or messages (read from seed directly)", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    expect(fs.existsSync(path.join(stateDir, "people.json"))).toBe(false);
    expect(fs.existsSync(path.join(stateDir, "threads.json"))).toBe(false);
    expect(fs.existsSync(path.join(stateDir, "messages.json"))).toBe(false);
  });

  it("reset: writes clock.json as { now: start } that parses with ClockSchema", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    const raw = fs.readFileSync(path.join(stateDir, "clock.json"), "utf8");
    const clock = ClockSchema.parse(JSON.parse(raw));
    expect(clock).toEqual({ now: START });
  });

  it("reset: writes clock.json as 2-space JSON with a trailing newline", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    const raw = fs.readFileSync(path.join(stateDir, "clock.json"), "utf8");
    expect(raw).toBe(`${JSON.stringify({ now: START }, null, 2)}\n`);
  });

  it("reset: uses the given start, not a fixed time", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();
    const otherStart = "2026-11-18T13:00:00+08:00";

    resetState({ seedDir, stateDir, start: otherStart });

    const raw = fs.readFileSync(path.join(stateDir, "clock.json"), "utf8");
    expect(ClockSchema.parse(JSON.parse(raw))).toEqual({ now: otherStart });
  });

  it("reset: creates an empty history folder", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    const historyDir = path.join(stateDir, "history");
    expect(fs.statSync(historyDir).isDirectory()).toBe(true);
    expect(listDir(historyDir)).toEqual([]);
  });

  it("reset: leaves only blocks, clock.json and history in a fresh stateDir", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    resetState({ seedDir, stateDir, start: START });

    expect(listDir(stateDir)).toEqual(["blocks", "clock.json", "history"]);
  });

  it("reset: removes old history, stray blocks and stray files from stateDir", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();
    fs.mkdirSync(path.join(stateDir, "history"), { recursive: true });
    fs.mkdirSync(path.join(stateDir, "blocks"), { recursive: true });
    fs.mkdirSync(path.join(stateDir, "stray-folder", "deep"), { recursive: true });
    fs.writeFileSync(path.join(stateDir, "history", "H-001.json"), '{"old":true}\n');
    fs.writeFileSync(path.join(stateDir, "blocks", "H-001.v2.json"), '{"stray":true}\n');
    fs.writeFileSync(path.join(stateDir, "blocks", "H-901.v1.json"), '{"edited":true}\n');
    fs.writeFileSync(path.join(stateDir, "notes.txt"), "stray\n");
    fs.writeFileSync(path.join(stateDir, "stray-folder", "deep", "x.json"), "{}\n");
    fs.writeFileSync(
      path.join(stateDir, "clock.json"),
      `${JSON.stringify({ now: "2026-11-20T17:00:00+08:00" }, null, 2)}\n`,
    );

    resetState({ seedDir, stateDir, start: START });

    expect(snapshotTree(stateDir)).toEqual(snapshotTree(resetFresh(seedDir)));
    expect(listDir(path.join(stateDir, "history"))).toEqual([]);
    expect(listDir(path.join(stateDir, "blocks"))).toEqual(["H-901.v1.json", "H-902.v1.json"]);
    expect(fs.readFileSync(path.join(stateDir, "blocks", "H-901.v1.json"), "utf8")).toBe(
      FAKE_BLOCK_A,
    );
    expect(fs.existsSync(path.join(stateDir, "notes.txt"))).toBe(false);
    expect(fs.existsSync(path.join(stateDir, "stray-folder"))).toBe(false);
    expect(ClockSchema.parse(JSON.parse(fs.readFileSync(path.join(stateDir, "clock.json"), "utf8"))))
      .toEqual({ now: START });
  });

  it("reset: keeps stateDir/.gitkeep unchanged (ADR 0012 bind mount)", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, ".gitkeep"), "");
    fs.writeFileSync(path.join(stateDir, "notes.txt"), "stray\n");

    resetState({ seedDir, stateDir, start: START });

    expect(listDir(stateDir)).toEqual([".gitkeep", "blocks", "clock.json", "history"]);
    expect(fs.readFileSync(path.join(stateDir, ".gitkeep"), "utf8")).toBe("");
  });

  it("reset: running it twice gives the same files and contents", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, ".gitkeep"), "");

    resetState({ seedDir, stateDir, start: START });
    const first = snapshotTree(stateDir);
    resetState({ seedDir, stateDir, start: START });
    const second = snapshotTree(stateDir);

    expect(second).toEqual(first);
  });

  it("reset: never modifies seedDir", () => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();
    const before = snapshotTree(seedDir);

    resetState({ seedDir, stateDir, start: START });

    expect(snapshotTree(seedDir)).toEqual(before);
  });

  it("reset: copies the real seed H-001.v1 and H-002.v1 byte for byte", () => {
    const stateDir = makeStatePath();
    const seedBefore = snapshotTree(REAL_SEED_DIR);

    resetState({ seedDir: REAL_SEED_DIR, stateDir, start: SIM_START });

    expect(listDir(path.join(stateDir, "blocks"))).toEqual(["H-001.v1.json", "H-002.v1.json"]);
    for (const file of ["H-001.v1.json", "H-002.v1.json"]) {
      const seedBytes = fs.readFileSync(path.join(REAL_SEED_DIR, "blocks", file));
      const stateBytes = fs.readFileSync(path.join(stateDir, "blocks", file));
      expect(stateBytes.equals(seedBytes)).toBe(true);
    }
    expect(snapshotTree(REAL_SEED_DIR)).toEqual(seedBefore);
  });

  it.each([
    ["UTC Z offset", "2026-11-16T00:00:00Z"],
    ["another offset", "2026-11-16T08:00:00+09:00"],
    ["no offset", "2026-11-16T08:00:00"],
    ["impossible date", "2026-11-31T08:00:00+08:00"],
    ["not a timestamp", "Monday morning"],
  ])("reset: throws and writes no clock when start is not a valid +08:00 timestamp (%s)", (_label, start) => {
    const seedDir = makeFakeSeed();
    const stateDir = makeStatePath();

    expect(() => resetState({ seedDir, stateDir, start })).toThrow();

    expect(fs.existsSync(path.join(stateDir, "clock.json"))).toBe(false);
  });
});

/** Reset a brand-new state folder from `seedDir`, for comparison. */
function resetFresh(seedDir: string): string {
  const stateDir = makeStatePath();
  resetState({ seedDir, stateDir, start: START });
  return stateDir;
}
