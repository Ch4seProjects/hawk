import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it, expect } from "vitest";
import type { ChatMessage, Thread } from "@/lib/schemas";
import * as reader from "@/lib/reader";
import { loadChat, readSources, SourceBlockedError } from "@/lib/reader";

// Plan milestone 4 batch B (ADR 0030): the reader returns, per listed source,
// only the messages after `last_seen` and up to `now`, and never writes.
// In-memory chats use "allowed" threads only; blocked sources are batch C.
// Every instant is an explicit +08:00 string (ADR 0009, ADR 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const READER_FILE = path.join(ROOT, "lib", "reader.ts");

type Chat = { threads: Thread[]; messages: ChatMessage[] };

// --- Small local factories, fresh per test -------------------------------

const thread = (id: string): Thread => ({ id, name: `#${id.toLowerCase()}`, access: "allowed" });

const msg = (id: string, thread_id: string, timestamp: string): ChatMessage => ({
  id,
  thread_id,
  author_id: "u_kim",
  timestamp,
  text: `Message ${id}.`,
});

const chatOf = (threadIds: string[], messages: ChatMessage[]): Chat => ({
  threads: threadIds.map(thread),
  messages,
});

const at = (iso: string): Date => new Date(iso);

/** Message IDs of the ok result for `threadId`; fails the test if missing or not ok. */
const okIds = (results: ReturnType<typeof readSources>, threadId: string): string[] => {
  const found = results.filter((r) => r.thread_id === threadId);
  expect(found, `one result for ${threadId}`).toHaveLength(1);
  const result = found[0]!;
  expect(result.status, `${threadId} status`).toBe("ok");
  if (result.status !== "ok") return [];
  return result.messages.map((m) => m.id);
};

/** Run `fn` and return what it threw (fails the test if it did not throw). */
const thrownBy = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  expect.fail("expected the call to throw");
};

// --- R15: what the reader returns -----------------------------------------

describe("readSources: only listed threads (R15)", () => {
  it("R15: never returns a message from an allowed thread that is not in sources", () => {
    const chat = chatOf(
      ["T-1", "T-2"],
      [msg("A1", "T-1", "2026-11-16T09:00:00+08:00"), msg("B1", "T-2", "2026-11-16T09:05:00+08:00")],
    );
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: {},
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-1"]);
    expect(okIds(results, "T-1")).toEqual(["A1"]);
    const allIds = results.flatMap((r) => (r.status === "ok" ? r.messages.map((m) => m.id) : []));
    expect(allIds).not.toContain("B1");
  });

  it("R15: returns one result per listed source, each with its own thread's messages only", () => {
    const chat = chatOf(
      ["T-1", "T-2"],
      [
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("B1", "T-2", "2026-11-16T09:05:00+08:00"),
        msg("A2", "T-1", "2026-11-16T09:10:00+08:00"),
      ],
    );
    const results = readSources(chat, {
      sources: ["T-1", "T-2"],
      lastSeen: {},
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(results).toHaveLength(2);
    expect(okIds(results, "T-1")).toEqual(["A1", "A2"]);
    expect(okIds(results, "T-2")).toEqual(["B1"]);
    for (const r of results) {
      if (r.status === "ok") {
        for (const m of r.messages) expect(m.thread_id).toBe(r.thread_id);
      }
    }
  });

  it("R15: keeps results in the order the sources are listed", () => {
    const chat = chatOf(
      ["T-1", "T-2"],
      [msg("A1", "T-1", "2026-11-16T09:00:00+08:00"), msg("B1", "T-2", "2026-11-16T09:05:00+08:00")],
    );
    const results = readSources(chat, {
      sources: ["T-2", "T-1"],
      lastSeen: {},
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-2", "T-1"]);
  });

  it("R15: returns no results when no sources are listed", () => {
    const chat = chatOf(["T-1"], [msg("A1", "T-1", "2026-11-16T09:00:00+08:00")]);
    const results = readSources(chat, {
      sources: [],
      lastSeen: {},
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(results).toEqual([]);
  });

  it("R15: a duplicate source is read once, results in first-listed order, messages not repeated", () => {
    const chat = chatOf(
      ["T-1", "T-2"],
      [
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("B1", "T-2", "2026-11-16T09:05:00+08:00"),
        msg("A2", "T-1", "2026-11-16T09:10:00+08:00"),
      ],
    );
    const results = readSources(chat, {
      sources: ["T-1", "T-2", "T-1"],
      lastSeen: {},
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-1", "T-2"]);
    expect(okIds(results, "T-1")).toEqual(["A1", "A2"]);
    expect(okIds(results, "T-2")).toEqual(["B1"]);
  });
});

describe("readSources: only messages up to now (R15)", () => {
  it("R15: includes a message timestamped exactly at now", () => {
    const chat = chatOf(["T-1"], [msg("A1", "T-1", "2026-11-16T09:00:00+08:00")]);
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: {},
      now: at("2026-11-16T09:00:00+08:00"),
    });
    expect(okIds(results, "T-1")).toEqual(["A1"]);
  });

  it("R15: excludes a message timestamped one second after now", () => {
    const chat = chatOf(
      ["T-1"],
      [msg("A1", "T-1", "2026-11-16T09:00:00+08:00"), msg("A2", "T-1", "2026-11-16T09:00:01+08:00")],
    );
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: {},
      now: at("2026-11-16T09:00:00+08:00"),
    });
    expect(okIds(results, "T-1")).toEqual(["A1"]);
  });

  it("R15: returns an ok result with no messages when every message is after now", () => {
    const chat = chatOf(["T-1"], [msg("A1", "T-1", "2026-11-16T09:00:00+08:00")]);
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: {},
      now: at("2026-11-16T08:59:59+08:00"),
    });
    expect(okIds(results, "T-1")).toEqual([]);
  });
});

describe("readSources: only messages after last_seen (R15)", () => {
  const threeMessages = (): Chat =>
    chatOf(
      ["T-1"],
      [
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A2", "T-1", "2026-11-16T10:00:00+08:00"),
        msg("A3", "T-1", "2026-11-16T11:00:00+08:00"),
      ],
    );
  const NOW = "2026-11-16T12:00:00+08:00";

  it("R15: returns only the messages after the last_seen message", () => {
    const results = readSources(threeMessages(), {
      sources: ["T-1"],
      lastSeen: { "T-1": "A1" },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual(["A2", "A3"]);
  });

  it("R15: returns nothing new when last_seen is the thread's latest message", () => {
    const results = readSources(threeMessages(), {
      sources: ["T-1"],
      lastSeen: { "T-1": "A3" },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual([]);
  });

  it("R15: reads from the start when last_seen is null", () => {
    const results = readSources(threeMessages(), {
      sources: ["T-1"],
      lastSeen: { "T-1": null },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual(["A1", "A2", "A3"]);
  });

  it("R15: reads from the start when the thread has no last_seen key", () => {
    const results = readSources(threeMessages(), {
      sources: ["T-1"],
      lastSeen: { "T-9": null },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual(["A1", "A2", "A3"]);
  });

  it("R15: applies both last_seen and now together", () => {
    const results = readSources(threeMessages(), {
      sources: ["T-1"],
      lastSeen: { "T-1": "A1" },
      now: at("2026-11-16T10:00:00+08:00"),
    });
    expect(okIds(results, "T-1")).toEqual(["A2"]);
  });

  it("R15: a message sharing last_seen's timestamp is new only if its id sorts after last_seen", () => {
    const chat = chatOf(
      ["T-1"],
      [
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A2", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A3", "T-1", "2026-11-16T09:00:00+08:00"),
      ],
    );
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: { "T-1": "A2" },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual(["A3"]);
  });

  it("R15: throws a clear error, not a SourceBlockedError, when last_seen is not in the chat", () => {
    const call = () =>
      readSources(threeMessages(), {
        sources: ["T-1"],
        lastSeen: { "T-1": "A9" },
        now: at(NOW),
      });
    expect(call).toThrow(/A9/);
    const error = thrownBy(call);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SourceBlockedError);
  });

  it("R15: throws a clear error, not a SourceBlockedError, when last_seen belongs to another thread", () => {
    const chat = chatOf(
      ["T-1", "T-2"],
      [msg("A1", "T-1", "2026-11-16T09:00:00+08:00"), msg("B1", "T-2", "2026-11-16T09:05:00+08:00")],
    );
    const call = () =>
      readSources(chat, {
        sources: ["T-1"],
        lastSeen: { "T-1": "B1" },
        now: at(NOW),
      });
    expect(call).toThrow(/B1/);
    const error = thrownBy(call);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SourceBlockedError);
  });
});

describe("readSources: ordering (R15)", () => {
  const NOW = "2026-11-16T12:00:00+08:00";

  it("R15: orders messages with the same timestamp by id", () => {
    const chat = chatOf(
      ["T-1"],
      [
        msg("A3", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A2", "T-1", "2026-11-16T09:00:00+08:00"),
      ],
    );
    const results = readSources(chat, { sources: ["T-1"], lastSeen: {}, now: at(NOW) });
    expect(okIds(results, "T-1")).toEqual(["A1", "A2", "A3"]);
  });

  it("R15: returns unsorted input ascending by timestamp, then id", () => {
    const chat = chatOf(
      ["T-1"],
      [
        msg("A4", "T-1", "2026-11-16T11:00:00+08:00"),
        msg("A2", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A9", "T-1", "2026-11-16T08:00:00+08:00"),
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
      ],
    );
    const results = readSources(chat, { sources: ["T-1"], lastSeen: {}, now: at(NOW) });
    expect(okIds(results, "T-1")).toEqual(["A9", "A1", "A2", "A4"]);
  });

  it("R15: finds last_seen by position in sorted order, even when input is unsorted", () => {
    const chat = chatOf(
      ["T-1"],
      [
        msg("A3", "T-1", "2026-11-16T11:00:00+08:00"),
        msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
        msg("A2", "T-1", "2026-11-16T10:00:00+08:00"),
      ],
    );
    const results = readSources(chat, {
      sources: ["T-1"],
      lastSeen: { "T-1": "A1" },
      now: at(NOW),
    });
    expect(okIds(results, "T-1")).toEqual(["A2", "A3"]);
  });

  it("R15: returns full message objects, unchanged", () => {
    const original = msg("A1", "T-1", "2026-11-16T09:00:00+08:00");
    const chat = chatOf(["T-1"], [{ ...original }]);
    const results = readSources(chat, { sources: ["T-1"], lastSeen: {}, now: at(NOW) });
    const result = results[0]!;
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.messages).toEqual([original]);
  });
});

describe("readSources: real seed (R15)", () => {
  it("R15: at Mon 17:00 with last_seen T-101 → M02, returns T-101 [M03] and T-102 []", () => {
    const chat = loadChat(SEED_DIR);
    const results = readSources(chat, {
      sources: ["T-101", "T-102"],
      lastSeen: { "T-101": "M02", "T-102": null },
      now: at("2026-11-16T17:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-101", "T-102"]);
    expect(okIds(results, "T-101")).toEqual(["M03"]);
    expect(okIds(results, "T-102")).toEqual([]);
  });

  it("R15: at Mon 09:00 from the start, returns T-101 [M01] and T-102 []", () => {
    const chat = loadChat(SEED_DIR);
    const results = readSources(chat, {
      sources: ["T-101", "T-102"],
      lastSeen: { "T-101": null, "T-102": null },
      now: at("2026-11-16T09:00:00+08:00"),
    });
    expect(okIds(results, "T-101")).toEqual(["M01"]);
    expect(okIds(results, "T-102")).toEqual([]);
  });
});

// --- R16: the reader is read-only ------------------------------------------

describe("reader module surface (R16)", () => {
  it("R16: exports exactly SourceBlockedError, loadChat and readSources", () => {
    expect(Object.keys(reader).sort()).toEqual(["SourceBlockedError", "loadChat", "readSources"]);
  });

  it("R16: lib/reader.ts source has no fs write, rename or delete calls", () => {
    const source = readFileSync(READER_FILE, "utf8")
      // Ignore comments, so prose about what the reader must not do is allowed.
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    const writeCall =
      /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|unlink|unlinkSync|rm|rmSync|rename|renameSync|mkdir|mkdirSync|copyFile|copyFileSync)\s*\(/;
    expect(source).not.toMatch(writeCall);
  });

  it("R16: readSources does not change the chat it is given", () => {
    const chat = chatOf(
      ["T-1"],
      [msg("A2", "T-1", "2026-11-16T10:00:00+08:00"), msg("A1", "T-1", "2026-11-16T09:00:00+08:00")],
    );
    const before = structuredClone(chat);
    readSources(chat, {
      sources: ["T-1"],
      lastSeen: { "T-1": null },
      now: at("2026-11-16T12:00:00+08:00"),
    });
    expect(chat).toEqual(before);
  });
});

describe("loadChat (R16)", () => {
  const tempDirs: string[] = [];

  /** A fresh temp dir holding copies of the real seed's threads.json and messages.json. */
  const tempSeedCopy = (): string => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hawk-reader-"));
    tempDirs.push(dir);
    for (const file of ["threads.json", "messages.json"]) {
      copyFileSync(path.join(SEED_DIR, file), path.join(dir, file));
    }
    return dir;
  };

  /** File names and contents of a directory, for before/after comparison. */
  const snapshot = (dir: string): Record<string, string> =>
    Object.fromEntries(
      readdirSync(dir)
        .sort()
        .map((name) => [name, readFileSync(path.join(dir, name), "utf8")]),
    );

  /** Overwrite messages.json in `dir` with the real seed messages after `change`. */
  const withMessages = (dir: string, change: (messages: Record<string, unknown>[]) => void): void => {
    const file = path.join(dir, "messages.json");
    const messages = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[];
    change(messages);
    writeFileSync(file, JSON.stringify(messages, null, 2));
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("R16: returns the seed's threads and messages as stored", () => {
    const dir = tempSeedCopy();
    const chat = loadChat(dir);
    const threads = JSON.parse(readFileSync(path.join(dir, "threads.json"), "utf8")) as unknown;
    const messages = JSON.parse(readFileSync(path.join(dir, "messages.json"), "utf8")) as unknown;
    expect(chat.threads).toEqual(threads);
    expect(chat.messages).toEqual(messages);
  });

  it("R16: leaves the seed directory unchanged (same files, same contents)", () => {
    const dir = tempSeedCopy();
    const before = snapshot(dir);
    loadChat(dir);
    expect(snapshot(dir)).toEqual(before);
  });

  it("R16: rejects a seed whose message is missing text", () => {
    const dir = tempSeedCopy();
    withMessages(dir, (messages) => {
      delete messages[0]!.text;
    });
    expect(() => loadChat(dir)).toThrow();
  });

  it("R16: rejects a seed whose message timestamp is not +08:00", () => {
    const dir = tempSeedCopy();
    withMessages(dir, (messages) => {
      messages[0]!.timestamp = "2026-11-16T00:40:00Z";
    });
    expect(() => loadChat(dir)).toThrow();
  });

  it("R16: rejects a seed whose thread has an unknown access value", () => {
    const dir = tempSeedCopy();
    const file = path.join(dir, "threads.json");
    const threads = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[];
    threads[0]!.access = "public";
    writeFileSync(file, JSON.stringify(threads, null, 2));
    expect(() => loadChat(dir)).toThrow();
  });
});
