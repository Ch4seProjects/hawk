import path from "node:path";
import { describe, it, expect } from "vitest";
import type { ChatMessage, Thread } from "@/lib/schemas";
import { loadChat, readSources, SourceBlockedError } from "@/lib/reader";

// Plan milestone 4 batch C (ADR 0030, spec §8 R17, §9 "Chat reader"): an
// unreadable source comes back as a blocked result, one per source, and never
// stops the other sources. A `forbidden` thread gives reason "forbidden"; a
// thread ID not in threads.json gives reason "not_found".
//
// Assumptions stated here so code-writer can match them:
// - `new SourceBlockedError(thread_id, reason)` takes two positional arguments
//   (the plan gives the fields `{ thread_id, reason }`, not the constructor).
// - The access check happens before the last_seen lookup: a blocked thread
//   never throws a last_seen error, whatever its last_seen value.
//
// Every instant is an explicit +08:00 string (ADR 0009, ADR 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");

type Chat = { threads: Thread[]; messages: ChatMessage[] };
type Result = ReturnType<typeof readSources>[number];

// --- Small local factories, fresh per test -------------------------------

const thread = (id: string, access: Thread["access"] = "allowed"): Thread => ({
  id,
  name: `#${id.toLowerCase()}`,
  access,
});

const msg = (id: string, thread_id: string, timestamp: string): ChatMessage => ({
  id,
  thread_id,
  author_id: "u_kim",
  timestamp,
  text: `Message ${id}.`,
});

/** T-1 and T-3 allowed, T-2 forbidden; each thread has messages before NOW. */
const mixedChat = (): Chat => ({
  threads: [thread("T-1"), thread("T-2", "forbidden"), thread("T-3")],
  messages: [
    msg("A1", "T-1", "2026-11-16T09:00:00+08:00"),
    msg("F1", "T-2", "2026-11-16T09:05:00+08:00"),
    msg("C1", "T-3", "2026-11-16T09:10:00+08:00"),
    msg("A2", "T-1", "2026-11-16T09:15:00+08:00"),
  ],
});

const NOW = "2026-11-16T12:00:00+08:00";

const at = (iso: string): Date => new Date(iso);

/** The single result for `threadId`; fails the test if there is not exactly one. */
const resultFor = (results: Result[], threadId: string): Result => {
  const found = results.filter((r) => r.thread_id === threadId);
  expect(found, `one result for ${threadId}`).toHaveLength(1);
  return found[0]!;
};

/** Message IDs of the ok result for `threadId`; fails the test if missing or not ok. */
const okIds = (results: Result[], threadId: string): string[] => {
  const result = resultFor(results, threadId);
  expect(result.status, `${threadId} status`).toBe("ok");
  if (result.status !== "ok") return [];
  return result.messages.map((m) => m.id);
};

/** Asserts the result for `threadId` is exactly a blocked result with `reason`. */
const expectBlocked = (
  results: Result[],
  threadId: string,
  reason: "forbidden" | "not_found",
): void => {
  const result = resultFor(results, threadId);
  expect(result).toStrictEqual({ thread_id: threadId, status: "blocked", reason });
  expect("messages" in result, `${threadId} blocked result has no messages key`).toBe(false);
};

/** Every message ID returned in any ok result. */
const allOkIds = (results: Result[]): string[] =>
  results.flatMap((r) => (r.status === "ok" ? r.messages.map((m) => m.id) : []));

// --- In-memory chats ---------------------------------------------------------

describe("readSources: blocked sources (R17)", () => {
  it("R17: a forbidden thread gives a blocked result with reason forbidden and no messages", () => {
    const results = readSources(mixedChat(), {
      sources: ["T-2"],
      lastSeen: {},
      now: at(NOW),
    });
    expect(results).toHaveLength(1);
    expectBlocked(results, "T-2", "forbidden");
    expect(allOkIds(results)).not.toContain("F1");
  });

  it("R17: a thread ID not in threads gives a blocked result with reason not_found", () => {
    const results = readSources(mixedChat(), {
      sources: ["T-9"],
      lastSeen: {},
      now: at(NOW),
    });
    expect(results).toHaveLength(1);
    expectBlocked(results, "T-9", "not_found");
  });

  it("R17: messages whose thread is missing from threads are still not_found, never returned", () => {
    const chat: Chat = {
      threads: [thread("T-1")],
      messages: [msg("A1", "T-1", "2026-11-16T09:00:00+08:00"), msg("X1", "T-9", "2026-11-16T09:05:00+08:00")],
    };
    const results = readSources(chat, { sources: ["T-1", "T-9"], lastSeen: {}, now: at(NOW) });
    expect(okIds(results, "T-1")).toEqual(["A1"]);
    expectBlocked(results, "T-9", "not_found");
    expect(allOkIds(results)).not.toContain("X1");
  });

  it("R17: a blocked source does not stop the others; results stay in source order", () => {
    const results = readSources(mixedChat(), {
      sources: ["T-1", "T-2", "T-3"],
      lastSeen: {},
      now: at(NOW),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-1", "T-2", "T-3"]);
    expect(okIds(results, "T-1")).toEqual(["A1", "A2"]);
    expectBlocked(results, "T-2", "forbidden");
    expect(okIds(results, "T-3")).toEqual(["C1"]);
  });

  it("R17: forbidden and not_found sources side by side each get their own reason", () => {
    const results = readSources(mixedChat(), {
      sources: ["T-9", "T-1", "T-2"],
      lastSeen: {},
      now: at(NOW),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-9", "T-1", "T-2"]);
    expectBlocked(results, "T-9", "not_found");
    expect(okIds(results, "T-1")).toEqual(["A1", "A2"]);
    expectBlocked(results, "T-2", "forbidden");
  });

  it("R17: a blocked source listed twice gives one blocked result", () => {
    const results = readSources(mixedChat(), {
      sources: ["T-2", "T-1", "T-2"],
      lastSeen: {},
      now: at(NOW),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-2", "T-1"]);
    expectBlocked(results, "T-2", "forbidden");
  });
});

describe("readSources: access is checked before last_seen (R17)", () => {
  const cases: { label: string; lastSeen: Record<string, string | null> }[] = [
    { label: "last_seen is null", lastSeen: { "T-2": null, "T-9": null } },
    { label: "the thread has no last_seen key", lastSeen: {} },
    { label: "last_seen is the forbidden thread's own message", lastSeen: { "T-2": "F1", "T-9": null } },
    { label: "last_seen is an ID in no thread", lastSeen: { "T-2": "ZZ9", "T-9": "ZZ9" } },
    { label: "last_seen is another thread's message", lastSeen: { "T-2": "A1", "T-9": "A1" } },
  ];

  for (const { label, lastSeen } of cases) {
    it(`R17: blocked results are identical and nothing throws when ${label}`, () => {
      const call = () =>
        readSources(mixedChat(), {
          sources: ["T-1", "T-2", "T-9"],
          lastSeen,
          now: at(NOW),
        });
      expect(call).not.toThrow();
      const results = call();
      expectBlocked(results, "T-2", "forbidden");
      expectBlocked(results, "T-9", "not_found");
      expect(okIds(results, "T-1")).toEqual(["A1", "A2"]);
    });
  }
});

// --- SourceBlockedError -----------------------------------------------------

describe("SourceBlockedError (R17)", () => {
  it("R17: is an Error and a SourceBlockedError, carrying thread_id and reason forbidden", () => {
    const error = new SourceBlockedError("T-103", "forbidden");
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(SourceBlockedError);
    expect(error.thread_id).toBe("T-103");
    expect(error.reason).toBe("forbidden");
  });

  it("R17: carries reason not_found for an unknown thread", () => {
    const error = new SourceBlockedError("T-104", "not_found");
    expect(error).toBeInstanceOf(SourceBlockedError);
    expect(error.thread_id).toBe("T-104");
    expect(error.reason).toBe("not_found");
  });

  it("R17: its message names the thread", () => {
    expect(new SourceBlockedError("T-103", "forbidden").message).toContain("T-103");
    expect(new SourceBlockedError("T-104", "not_found").message).toContain("T-104");
  });
});

// --- Real seed ---------------------------------------------------------------

describe("readSources: real seed blocked sources (R17)", () => {
  it("R17: H-001 sources at Mon 09:00 from the start → T-101 [M01], T-102 [], T-103 blocked forbidden", () => {
    const chat = loadChat(SEED_DIR);
    const results = readSources(chat, {
      sources: ["T-101", "T-102", "T-103"],
      lastSeen: { "T-101": null, "T-102": null, "T-103": null },
      now: at("2026-11-16T09:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-101", "T-102", "T-103"]);
    expect(okIds(results, "T-101")).toEqual(["M01"]);
    expect(okIds(results, "T-102")).toEqual([]);
    expectBlocked(results, "T-103", "forbidden");
  });

  it("R17: H-002's thread-ID sources → T-104 blocked not_found, the others still read", () => {
    const chat = loadChat(SEED_DIR);
    const results = readSources(chat, {
      sources: ["T-101", "T-102", "T-103", "T-104"],
      lastSeen: {},
      now: at("2026-11-16T09:00:00+08:00"),
    });
    expect(results.map((r) => r.thread_id)).toEqual(["T-101", "T-102", "T-103", "T-104"]);
    expect(okIds(results, "T-101")).toEqual(["M01"]);
    expect(okIds(results, "T-102")).toEqual([]);
    expectBlocked(results, "T-103", "forbidden");
    expectBlocked(results, "T-104", "not_found");
  });

  it("R17: M04 is never returned at any hour from Mon 16 08:00 to Mon 23 13:00, and T-103 is always blocked", () => {
    const chat = loadChat(SEED_DIR);
    const start = new Date("2026-11-16T08:00:00+08:00");
    const end = new Date("2026-11-23T13:00:00+08:00");
    const HOUR_MS = 60 * 60 * 1000;
    let checked = 0;
    for (let t = start.getTime(); t <= end.getTime(); t += HOUR_MS) {
      const now = new Date(t);
      const results = readSources(chat, {
        sources: ["T-101", "T-102", "T-103"],
        lastSeen: { "T-101": null, "T-102": null, "T-103": null },
        now,
      });
      expect(allOkIds(results), `M04 at ${now.toISOString()}`).not.toContain("M04");
      expectBlocked(results, "T-103", "forbidden");
      checked += 1;
    }
    // 7 days x 24 hours + 5 hours, inclusive of both ends.
    expect(checked).toBe(174);
  });
});
