import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BlockSchema,
  type Alert,
  type Block,
  type CheckRun,
  type History,
  type MissedCheck,
  type Observation,
} from "@/lib/schemas";
import { historyPath, readHistory, writeHistory } from "@/lib/history";

// Plan milestone 5 batch E, ADR 0033 §7: lib/history.ts is the file I/O for
// `<stateDir>/history/<blockId>.json`. readHistory returns a fresh history when
// the file is missing (and writes nothing), validates with HistorySchema when
// present, and adds any item the block now has as not_recorded (R14 carry-over).
// writeHistory validates, then refuses any write that changes or removes an
// existing observations / checks / missed_checks / alerts entry (append-only).
// last_seen and items may change freely. Every instant is an explicit +08:00
// string (ADR 0009, 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_BLOCKS = path.join(ROOT, "data", "seed", "blocks");

const tempDirs: string[] = [];

/** A fresh, empty state folder per test, removed in afterEach. */
const makeStateDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-history-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** H-001 v1 from the seed, parsed fresh on every call. */
const loadH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_BLOCKS, "H-001.v1.json"), "utf8")));

const fileFor = (stateDir: string): string => path.join(stateDir, "history", "H-001.json");

/** Writes raw text to history/H-001.json, bypassing writeHistory. */
const writeRaw = (stateDir: string, text: string): void => {
  fs.mkdirSync(path.join(stateDir, "history"), { recursive: true });
  fs.writeFileSync(fileFor(stateDir), text);
};

const bytes = (file: string): string => fs.readFileSync(file).toString("base64");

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

// --- Small factories, a fresh object per call (keys in schema order) --------

const observation = (overrides: Partial<Observation> = {}): Observation => ({
  message_id: "M02",
  thread_id: "T-101",
  author_id: "u_kim",
  timestamp: "2026-11-16T10:02:00+08:00",
  block_version: 1,
  item: "iphone",
  ai_value: "in_review",
  stored_value: "in_review",
  quote: "iOS build 1.4.0 submitted to App Store review.",
  link: "/threads/T-101#M02",
  verdict: "accepted",
  ...overrides,
});

const checkRun = (overrides: Partial<CheckRun> = {}): CheckRun => ({
  at: "2026-11-16T09:00:00+08:00",
  block_version: 1,
  status: "partial",
  blocked_sources: ["T-103"],
  ...overrides,
});

const missedCheck = (overrides: Partial<MissedCheck> = {}): MissedCheck => ({
  slot: "2026-11-19T13:00:00+08:00",
  detected_at: "2026-11-19T17:00:00+08:00",
  ...overrides,
});

const alert = (overrides: Partial<Alert> = {}): Alert => ({
  at: "2026-11-16T13:00:00+08:00",
  type: "value_changed",
  item: "iphone",
  text: 'iPhone app: not recorded → in_review. "iOS build 1.4.0 submitted to App Store review." (Kim Lee, Mon 16 Nov 10:02). Proof: /threads/T-101#M02. Block v1.',
  observation_ref: "M02",
  ...overrides,
});

/** H-001 after Mon 13:00: iphone in_review from M02, one of every list entry. */
const populatedHistory = (): History => ({
  block_id: "H-001",
  last_seen: { "T-101": "M02", "T-102": null },
  items: {
    iphone: {
      value: "in_review",
      since: "2026-11-16T10:02:00+08:00",
      proof: {
        message_id: "M02",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: "2026-11-16T10:02:00+08:00",
        quote: "iOS build 1.4.0 submitted to App Store review.",
        link: "/threads/T-101#M02",
      },
      fingerprint: "in_review",
    },
    android: { value: "not_recorded", since: null },
  },
  observations: [observation()],
  checks: [checkRun(), checkRun({ at: "2026-11-16T13:00:00+08:00" })],
  missed_checks: [missedCheck()],
  alerts: [alert()],
});

const serialised = (history: History): string => `${JSON.stringify(history, null, 2)}\n`;

// --- historyPath -------------------------------------------------------------

describe("lib/history historyPath", () => {
  it("R14: one history file per block ID, at <stateDir>/history/<blockId>.json", () => {
    const dir = makeStateDir();
    expect(historyPath(dir, "H-001")).toBe(path.join(dir, "history", "H-001.json"));
  });
});

// --- readHistory: missing file -------------------------------------------------

describe("lib/history readHistory when the file is missing", () => {
  it("R34: returns a fresh history with every H-001 item not_recorded and since null", () => {
    const dir = makeStateDir();
    fs.mkdirSync(path.join(dir, "history"));
    expect(readHistory(dir, loadH001())).toStrictEqual({
      block_id: "H-001",
      last_seen: {},
      items: {
        iphone: { value: "not_recorded", since: null },
        android: { value: "not_recorded", since: null },
      },
      observations: [],
      checks: [],
      missed_checks: [],
      alerts: [],
    });
  });

  it("R34: the fresh history writes nothing to the state folder", () => {
    const dir = makeStateDir();
    fs.mkdirSync(path.join(dir, "history"));
    const before = snapshotTree(dir);
    readHistory(dir, loadH001());
    expect(snapshotTree(dir)).toEqual(before);
    expect(fs.existsSync(fileFor(dir))).toBe(false);
  });

  it("R34: returns a fresh history even when history/ does not exist, and does not create it", () => {
    const dir = makeStateDir();
    const result = readHistory(dir, loadH001());
    expect(result.block_id).toBe("H-001");
    expect(result.observations).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("R34: the fresh history uses the block's own id and item names", () => {
    const dir = makeStateDir();
    const block: Block = {
      ...loadH001(),
      id: "H-777",
      items: { web: { label: "Website", values: { live: { requires: [] } } } },
      done_when: { all: [{ item: "web", is: "live" }] },
    };
    const result = readHistory(dir, block);
    expect(result.block_id).toBe("H-777");
    expect(result.items).toStrictEqual({ web: { value: "not_recorded", since: null } });
  });
});

// --- writeHistory then readHistory -------------------------------------------

describe("lib/history writeHistory and readHistory round trip", () => {
  it("R14: write then read returns an equal history", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    expect(readHistory(dir, loadH001())).toStrictEqual(populatedHistory());
  });

  it("R20: round-trips an invalid_ai_output observation with null item, ai_value and quote", () => {
    const dir = makeStateDir();
    const history: History = {
      ...populatedHistory(),
      observations: [
        observation(),
        observation({
          message_id: "M04",
          thread_id: "T-102",
          author_id: "u_raj",
          timestamp: "2026-11-17T09:30:00+08:00",
          item: null,
          ai_value: null,
          stored_value: null,
          quote: null,
          link: "/threads/T-102#M04",
          verdict: "unclear",
          reason: "invalid_ai_output",
        }),
      ],
    };
    writeHistory(dir, history);
    expect(readHistory(dir, loadH001())).toStrictEqual(history);
  });

  it("history: writes 2-space JSON plus a trailing newline", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    expect(fs.readFileSync(fileFor(dir), "utf8")).toBe(serialised(populatedHistory()));
  });

  it("history: creates history/ when it is missing", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    expect(fs.existsSync(fileFor(dir))).toBe(true);
  });

  it("history: writes only history/<blockId>.json and touches no other file", () => {
    const dir = makeStateDir();
    fs.mkdirSync(path.join(dir, "blocks"));
    fs.writeFileSync(path.join(dir, "blocks", "H-001.v1.json"), '{"id":"H-001"}');
    fs.writeFileSync(path.join(dir, "clock.json"), '{ "now": "2026-11-16T13:00:00+08:00" }\n');
    const before = snapshotTree(dir);
    writeHistory(dir, populatedHistory());
    const { "history/H-001.json": written, history: historyDir, ...rest } = snapshotTree(dir);
    expect(written).toBeDefined();
    expect(historyDir).toBe("<dir>");
    expect(rest).toEqual(before);
  });
});

// --- writeHistory: append-only -------------------------------------------------

describe("lib/history writeHistory appends", () => {
  it("R14: appending an observation from a later message is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const next = populatedHistory();
    next.observations.push(
      observation({
        message_id: "M03",
        timestamp: "2026-11-16T15:40:00+08:00",
        author_id: "u_raj",
        quote: "iPhone build is with Apple for review now.",
        link: "/threads/T-101#M03",
        stored_value: null,
        verdict: "duplicate",
      }),
    );
    expect(() => writeHistory(dir, next)).not.toThrow();
    expect(readHistory(dir, loadH001()).observations).toHaveLength(2);
  });

  it("R14: appending a check is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const next = populatedHistory();
    next.checks.push(checkRun({ at: "2026-11-16T17:00:00+08:00" }));
    expect(() => writeHistory(dir, next)).not.toThrow();
    expect(readHistory(dir, loadH001()).checks).toHaveLength(3);
  });

  it("R33: appending a missed check is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const next = populatedHistory();
    next.missed_checks.push(
      missedCheck({ slot: "2026-11-20T09:00:00+08:00", detected_at: "2026-11-20T13:00:00+08:00" }),
    );
    expect(() => writeHistory(dir, next)).not.toThrow();
    expect(readHistory(dir, loadH001()).missed_checks).toHaveLength(2);
  });

  it("R36: appending an alert is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const next = populatedHistory();
    next.alerts.push({
      at: "2026-11-19T17:00:00+08:00",
      type: "check_missed",
      text: "Check missed: Thu 19 Nov 13:00. Block v1.",
    });
    expect(() => writeHistory(dir, next)).not.toThrow();
    expect(readHistory(dir, loadH001()).alerts).toStrictEqual(next.alerts);
  });

  it("R14: changing last_seen and items is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const next = populatedHistory();
    next.last_seen = { "T-101": "M03", "T-102": "M04" };
    next.items.iphone = {
      value: "claimed",
      since: "2026-11-17T11:30:00+08:00",
      proof: {
        message_id: "M06",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: "2026-11-17T11:30:00+08:00",
        quote: "Both apps are done!",
        link: "/threads/T-101#M06",
      },
      fingerprint: "claimed",
    };
    expect(() => writeHistory(dir, next)).not.toThrow();
    expect(readHistory(dir, loadH001())).toStrictEqual(next);
  });

  it("R14: rewriting the identical history is allowed", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    expect(() => writeHistory(dir, populatedHistory())).not.toThrow();
    expect(fs.readFileSync(fileFor(dir), "utf8")).toBe(serialised(populatedHistory()));
  });
});

describe("lib/history writeHistory refuses changes to existing entries", () => {
  /** Writes the populated history, applies `mutate`, and expects a throw with the file unchanged. */
  const expectRefused = (mutate: (history: History) => void): void => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const before = bytes(fileFor(dir));
    const next = populatedHistory();
    mutate(next);
    expect(() => writeHistory(dir, next)).toThrow();
    expect(bytes(fileFor(dir))).toBe(before);
  };

  it("R14: changing an existing observation's verdict throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.observations[0] = observation({ verdict: "rejected", stored_value: null, reason: "author_not_counted" });
    });
  });

  it("R14: changing an existing observation's block_version throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.observations[0] = observation({ block_version: 2 });
    });
  });

  it("R14: changing an existing check throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.checks[0] = checkRun({ status: "ok", blocked_sources: [] });
    });
  });

  it("R33: changing an existing missed check throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.missed_checks[0] = missedCheck({ detected_at: "2026-11-20T09:00:00+08:00" });
    });
  });

  it("R36: changing an existing alert's text throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.alerts[0] = alert({ text: "Something else." });
    });
  });

  it("R14: removing an observation throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.observations = [];
    });
  });

  it("R14: removing a check throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.checks = h.checks.slice(0, 1);
    });
  });

  it("R33: removing a missed check throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.missed_checks = [];
    });
  });

  it("R36: removing an alert throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.alerts = [];
    });
  });

  it("R14: inserting an entry before existing ones (shifting them) throws and leaves the file unchanged", () => {
    expectRefused((h) => {
      h.checks.unshift(checkRun({ at: "2026-11-16T08:30:00+08:00" }));
    });
  });
});

// --- writeHistory: validation ----------------------------------------------------

describe("lib/history writeHistory validates", () => {
  it("history: an invalid history (check status blocked) throws and writes nothing", () => {
    const dir = makeStateDir();
    // Guard: a missing export would also throw (TypeError) and pass falsely.
    expect(typeof writeHistory).toBe("function");
    const bad = { ...populatedHistory(), checks: [{ ...checkRun(), status: "blocked" }] } as unknown as History;
    expect(() => writeHistory(dir, bad)).toThrow();
    expect(fs.existsSync(fileFor(dir))).toBe(false);
  });

  it("history: an invalid history does not overwrite an existing file", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const before = bytes(fileFor(dir));
    const bad = { ...populatedHistory(), extra: true } as unknown as History;
    expect(() => writeHistory(dir, bad)).toThrow();
    expect(bytes(fileFor(dir))).toBe(before);
  });

  it("history: an item whose since is a Z time (not +08:00) is rejected and nothing is written", () => {
    const dir = makeStateDir();
    expect(typeof writeHistory).toBe("function");
    const bad = populatedHistory();
    bad.items.iphone = { value: "in_review", since: "2026-11-16T02:02:00Z" };
    expect(() => writeHistory(dir, bad)).toThrow();
    expect(fs.existsSync(fileFor(dir))).toBe(false);
  });
});

// --- readHistory: errors -----------------------------------------------------------

describe("lib/history readHistory errors", () => {
  it("history: a file that is not valid JSON throws an Error naming the file", () => {
    const dir = makeStateDir();
    writeRaw(dir, '{ "block_id": "H-001", ');
    expect(() => readHistory(dir, loadH001())).toThrow(/H-001\.json/);
  });

  it("history: a file that fails HistorySchema throws an Error naming the file", () => {
    const dir = makeStateDir();
    writeRaw(dir, serialised({ ...populatedHistory(), checks: [{ ...checkRun(), status: "blocked" } as unknown as CheckRun] }));
    expect(() => readHistory(dir, loadH001())).toThrow(/H-001\.json/);
  });

  it("history: the thrown value is an Error", () => {
    const dir = makeStateDir();
    writeRaw(dir, "not json");
    let caught: unknown;
    try {
      readHistory(dir, loadH001());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
  });
});

// --- readHistory: R14 carry-over across versions ------------------------------------

describe("lib/history readHistory across block versions", () => {
  /** H-001 v2 with an extra item `web`; iphone and android unchanged. */
  const h001v2WithWeb = (): Block => {
    const v1 = loadH001();
    return {
      ...v1,
      version: 2,
      status: "live",
      approved_by: "u_maya",
      approved_at: "2026-11-19T10:00:00+08:00",
      items: { ...v1.items, web: { label: "Website", values: { live: { requires: ["url"] } } } },
    };
  };

  it("R14: a new item in v2 is added as not_recorded with since null", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    expect(readHistory(dir, h001v2WithWeb()).items.web).toStrictEqual({ value: "not_recorded", since: null });
  });

  it("R14: items with the same name keep their state (value, since, proof, fingerprint)", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const result = readHistory(dir, h001v2WithWeb());
    expect(result.items.iphone).toStrictEqual(populatedHistory().items.iphone);
    expect(result.items.android).toStrictEqual(populatedHistory().items.android);
  });

  it("R14: the v1 observations, checks, missed checks, alerts and last_seen continue under v2", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const result = readHistory(dir, h001v2WithWeb());
    const expected = populatedHistory();
    expect(result.block_id).toBe("H-001");
    expect(result.last_seen).toStrictEqual(expected.last_seen);
    expect(result.observations).toStrictEqual(expected.observations);
    expect(result.observations[0]?.block_version).toBe(1);
    expect(result.checks).toStrictEqual(expected.checks);
    expect(result.missed_checks).toStrictEqual(expected.missed_checks);
    expect(result.alerts).toStrictEqual(expected.alerts);
  });

  it("R14: the carried-over history can be written back (adding an item is not an append-only violation)", () => {
    const dir = makeStateDir();
    writeHistory(dir, populatedHistory());
    const carried = readHistory(dir, h001v2WithWeb());
    expect(() => writeHistory(dir, carried)).not.toThrow();
    expect(readHistory(dir, h001v2WithWeb())).toStrictEqual(carried);
  });
});
