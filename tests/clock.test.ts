import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readClock, writeClock } from "@/lib/clock";
import { resetState, SIM_START } from "@/lib/state";

// Spec §7 Clock, §10, ADR 0028: lib/clock.ts is the only code (besides
// resetState) that touches clock.json. readClock validates with ClockSchema;
// writeClock stores the instant with a +08:00 offset as 2-space JSON + newline.

const tempDirs: string[] = [];

/** A fresh, empty state folder per test, removed in afterEach. */
const makeStateDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-clock-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const clockPath = (stateDir: string): string => path.join(stateDir, "clock.json");

/** Writes raw text to clock.json, bypassing writeClock, for malformed-file cases. */
const writeRawClock = (stateDir: string, text: string): void => {
  fs.writeFileSync(clockPath(stateDir), text);
};

/**
 * Every entry under `root`, keyed by POSIX relative path. Directories map to
 * "<dir>"; files map to their bytes as base64, so comparisons are exact.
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

/** A state folder with a block file (odd formatting) and an empty history/. */
const makePopulatedStateDir = (): string => {
  const dir = makeStateDir();
  fs.mkdirSync(path.join(dir, "blocks"), { recursive: true });
  fs.writeFileSync(path.join(dir, "blocks", "H-901.v1.json"), '{"id":"H-901",\t"version":1}');
  fs.mkdirSync(path.join(dir, "history"), { recursive: true });
  return dir;
};

describe("lib/clock writeClock and readClock", () => {
  it("clock: write then read round-trips the same instant", () => {
    const dir = makeStateDir();
    const now = new Date("2026-11-19T13:30:00+08:00");
    writeClock(dir, now);
    expect(readClock(dir).getTime()).toBe(now.getTime());
  });

  it("clock: a Z date round-trips to the same instant", () => {
    const dir = makeStateDir();
    const now = new Date("2026-11-15T16:00:00Z");
    writeClock(dir, now);
    expect(readClock(dir).getTime()).toBe(now.getTime());
  });

  it("clock: writeClock of a Z date writes { now } with +08:00 as 2-space JSON plus a newline", () => {
    const dir = makeStateDir();
    writeClock(dir, new Date("2026-11-19T05:30:00Z"));
    expect(fs.readFileSync(clockPath(dir), "utf8")).toBe(
      '{\n  "now": "2026-11-19T13:30:00+08:00"\n}\n',
    );
  });

  it("clock: writeClock overwrites an existing clock.json", () => {
    const dir = makeStateDir();
    writeClock(dir, new Date("2026-11-16T08:00:00+08:00"));
    writeClock(dir, new Date("2026-11-20T17:00:00+08:00"));
    expect(fs.readFileSync(clockPath(dir), "utf8")).toBe(
      '{\n  "now": "2026-11-20T17:00:00+08:00"\n}\n',
    );
  });

  it("clock: readClock reads a clock written by resetState at SIM_START", () => {
    const root = makeStateDir();
    const seedDir = path.join(root, "seed");
    fs.mkdirSync(path.join(seedDir, "blocks"), { recursive: true });
    const stateDir = path.join(root, "state");
    resetState({ seedDir, stateDir, start: SIM_START });
    expect(readClock(stateDir).getTime()).toBe(new Date(SIM_START).getTime());
  });

  it("clock: readClock returns a Date", () => {
    const dir = makeStateDir();
    writeRawClock(dir, '{ "now": "2026-11-16T08:00:00+08:00" }\n');
    const result = readClock(dir);
    expect(result).toBeInstanceOf(Date);
    expect(result.toISOString()).toBe("2026-11-16T00:00:00.000Z");
  });
});

describe("lib/clock readClock errors", () => {
  it("clock: throws an error mentioning clock.json when the file is missing", () => {
    const dir = makeStateDir();
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: throws an error mentioning clock.json when the file is not valid JSON", () => {
    const dir = makeStateDir();
    writeRawClock(dir, '{ "now": "2026-11-16T08:00:00+08:00"');
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: throws an error mentioning clock.json when now ends in Z", () => {
    const dir = makeStateDir();
    writeRawClock(dir, '{ "now": "2026-11-16T00:00:00Z" }\n');
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: throws an error mentioning clock.json when now has an offset other than +08:00", () => {
    const dir = makeStateDir();
    writeRawClock(dir, '{ "now": "2026-11-16T05:30:00+05:30" }\n');
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: throws an error mentioning clock.json when now is missing", () => {
    const dir = makeStateDir();
    writeRawClock(dir, "{}\n");
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: throws an error mentioning clock.json when an unknown key is present", () => {
    const dir = makeStateDir();
    writeRawClock(dir, '{ "now": "2026-11-16T08:00:00+08:00", "paused": true }\n');
    expect(() => readClock(dir)).toThrow(/clock\.json/);
  });

  it("clock: the thrown value is an Error", () => {
    const dir = makeStateDir();
    let caught: unknown;
    try {
      readClock(dir);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
  });
});

describe("lib/clock writeClock touches only clock.json", () => {
  it("clock: writeClock creates only clock.json and leaves other files byte-identical", () => {
    const dir = makePopulatedStateDir();
    const before = snapshotTree(dir);
    writeClock(dir, new Date("2026-11-17T09:00:00+08:00"));
    const after = snapshotTree(dir);
    const { "clock.json": written, ...rest } = after;
    expect(written).toBeDefined();
    expect(rest).toEqual(before);
  });

  it("clock: overwriting clock.json leaves other files byte-identical", () => {
    const dir = makePopulatedStateDir();
    writeClock(dir, new Date("2026-11-16T08:00:00+08:00"));
    const before = snapshotTree(dir);
    writeClock(dir, new Date("2026-11-18T13:00:00+08:00"));
    const after = snapshotTree(dir);
    const { "clock.json": beforeClock, ...beforeRest } = before;
    const { "clock.json": afterClock, ...afterRest } = after;
    expect(afterClock).not.toBe(beforeClock);
    expect(afterRest).toEqual(beforeRest);
  });

  it("clock: writeClock with an invalid Date throws and does not create clock.json", () => {
    const dir = makeStateDir();
    // Guard: a missing export would also throw (TypeError) and pass falsely.
    expect(typeof writeClock).toBe("function");
    expect(() => writeClock(dir, new Date("nope"))).toThrow();
    expect(fs.existsSync(clockPath(dir))).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("clock: writeClock with an invalid Date throws and does not overwrite clock.json", () => {
    const dir = makeStateDir();
    writeClock(dir, new Date("2026-11-16T08:00:00+08:00"));
    const before = fs.readFileSync(clockPath(dir)).toString("base64");
    expect(() => writeClock(dir, new Date("nope"))).toThrow();
    expect(fs.readFileSync(clockPath(dir)).toString("base64")).toBe(before);
  });
});
