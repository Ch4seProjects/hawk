import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { MessageSchema, ThreadSchema, type ChatMessage, type Thread } from "@/lib/schemas";

// The chat reader (spec §9, R15–R17, ADR 0030). Plain code, not the AI: it
// only fetches the listed threads' messages. It is read-only (R16): it never
// changes the chat, the seed files or `last_seen`; the worker advances
// `last_seen` (R21). What a blocked source means is decided in `lib/blocked.ts`.

/** Why a listed source could not be read (R17). */
export type BlockedReason = "forbidden" | "not_found";

/** The seed chat: every thread and message, as stored. */
export type Chat = { threads: Thread[]; messages: ChatMessage[] };

/** One result per listed source, in first-listed order (R15, R17). */
export type SourceResult =
  | { thread_id: string; status: "ok"; messages: ChatMessage[] }
  | { thread_id: string; status: "blocked"; reason: BlockedReason };

/** What `readSources` reads: the block's sources, each thread's `last_seen`, and `now`. */
export type ReadOptions = {
  sources: string[];
  lastSeen: Record<string, string | null>;
  now: Date;
};

/** An unreadable source: a `forbidden` thread or one not in the chat (R17). */
export class SourceBlockedError extends Error {
  readonly thread_id: string;
  readonly reason: BlockedReason;

  constructor(thread_id: string, reason: BlockedReason) {
    super(`Source ${thread_id} is blocked (${reason})`);
    this.name = "SourceBlockedError";
    this.thread_id = thread_id;
    this.reason = reason;
  }
}

/** Reads and parses one JSON file in `seedDir` with `schema`. */
const loadJson = <T>(seedDir: string, file: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(fs.readFileSync(path.join(seedDir, file), "utf8")));

/**
 * Reads `<seedDir>/threads.json` and `<seedDir>/messages.json` and validates
 * them with the chat schemas. Read-only: no file is created or changed.
 * Throws if a file is missing, is not valid JSON, or fails its schema.
 */
export function loadChat(seedDir: string): Chat {
  return {
    threads: loadJson(seedDir, "threads.json", z.array(ThreadSchema)),
    messages: loadJson(seedDir, "messages.json", z.array(MessageSchema)),
  };
}

/** Ascending by instant (parsed, not string order), then by id (R15). */
const byTimestampThenId = (a: ChatMessage, b: ChatMessage): number => {
  const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  if (diff !== 0) return diff;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
};

/**
 * One thread's messages after `lastSeen` and with `timestamp <= now`, sorted
 * by timestamp then id. Throws `SourceBlockedError` if the thread is
 * `forbidden` or not in the chat, and a plain Error if `lastSeen` is not one
 * of the thread's messages.
 */
function readThread(chat: Chat, threadId: string, lastSeen: string | null, now: Date): ChatMessage[] {
  const thread = chat.threads.find((t) => t.id === threadId);
  if (thread === undefined) throw new SourceBlockedError(threadId, "not_found");
  if (thread.access === "forbidden") throw new SourceBlockedError(threadId, "forbidden");

  const sorted = chat.messages.filter((m) => m.thread_id === threadId).sort(byTimestampThenId);

  let start = 0;
  if (lastSeen !== null) {
    const index = sorted.findIndex((m) => m.id === lastSeen);
    if (index === -1) {
      throw new Error(`last_seen message ${lastSeen} is not in thread ${threadId}`);
    }
    start = index + 1;
  }

  const cutoff = now.getTime();
  return sorted.slice(start).filter((m) => new Date(m.timestamp).getTime() <= cutoff);
}

/**
 * Reads each listed source once, in first-listed order, and returns one result
 * per source: its new messages (R15), or `blocked` with the reason (R17). A
 * blocked source never stops the others. `last_seen` null or missing means
 * from the start. Pure: the inputs are not changed. Any error other than
 * `SourceBlockedError` (such as an unknown `last_seen`) is thrown.
 */
export function readSources(chat: Chat, { sources, lastSeen, now }: ReadOptions): SourceResult[] {
  const unique = [...new Set(sources)];
  return unique.map((threadId): SourceResult => {
    try {
      const messages = readThread(chat, threadId, lastSeen[threadId] ?? null, now);
      return { thread_id: threadId, status: "ok", messages };
    } catch (error) {
      if (error instanceof SourceBlockedError) {
        return { thread_id: error.thread_id, status: "blocked", reason: error.reason };
      }
      throw error;
    }
  });
}
