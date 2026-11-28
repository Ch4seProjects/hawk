import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { buildAiInput, type MessageReader } from "@/lib/ai";
import { alertText, type AlertEvent } from "@/lib/alerts";
import { applyMessage, isDone } from "@/lib/apply";
import { blockedSourceChanges, checkStatus, type CheckStatus } from "@/lib/blocked";
import { readBlocks, writeBlock } from "@/lib/blocks";
import { readHistory, writeHistory } from "@/lib/history";
import { loadChat, readSources, type Chat, type SourceResult } from "@/lib/reader";
import { missedSlots } from "@/lib/schedule";
import {
  PersonSchema,
  type Alert,
  type AlertType,
  type Block,
  type ChatMessage,
  type History,
  type Person,
  type StopReason,
} from "@/lib/schemas";
import { sgtDate, toSgtIso } from "@/lib/sgt";

// The worker (spec §5, §8 R10, R13, R17, R20, R21, R31–R33; ADR 0030, 0031, 0033).
// One call runs one check for every live, approved block. The AI only reads;
// every verdict, state, alert and stop is decided here and in `lib/apply.ts`.
// Time comes in as `now` (ADR 0009). Run order per block: R10 skip → R32
// expiry → R33 missed slots → read → AI → checks → apply → R31 done → check
// record → block file if stopped.

export type RunCheckOptions = {
  seedDir: string;
  stateDir: string;
  now: Date;
  reader: MessageReader;
};

/** What one block's run did, for the CLI and the dev panel. */
export type CheckSummary = {
  block_id: string;
  version: number;
  outcome: "checked" | "expired" | "done";
  /** The check record's status; absent for an expiry run, which writes no check (R32). */
  status?: CheckStatus;
  /** Message ids read and recorded this run, in processing order. */
  read: string[];
  /** Sources that could not be read this run (R17). */
  blocked: string[];
  /** Alert types raised this run, in order. */
  alerts: AlertType[];
};

/** Reads and validates `<seedDir>/people.json`. Throws on a missing or invalid file. */
export function loadPeople(seedDir: string): Person[] {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(seedDir, "people.json"), "utf8"));
  return z.array(PersonSchema).parse(raw);
}

/** R10: only a `live` block with `approved_by` set runs. */
function isRunnable(block: Block): boolean {
  return block.status === "live" && block.approved_by !== null;
}

/**
 * R13: the highest-numbered runnable version of each block ID (by `version`,
 * not file name), in the order those files were listed. Lower live versions
 * are skipped and left as they are.
 */
function highestPerBlock(blocks: Block[]): Block[] {
  const highest = new Map<string, Block>();
  for (const block of blocks) {
    const current = highest.get(block.id);
    if (current === undefined || block.version > current.version) highest.set(block.id, block);
  }
  return blocks.filter((block) => highest.get(block.id) === block);
}

/**
 * The blocks the next check would run: in `<stateDir>/blocks`, `live` with
 * `approved_by` set (R10), only the highest such version per block ID (R13),
 * in file-name order. Never writes.
 */
export function liveBlocks(stateDir: string): Block[] {
  return highestPerBlock(
    readBlocks(stateDir)
      .map((entry) => entry.block)
      .filter((block): block is Block => block !== null && isRunnable(block)),
  );
}

/** A system alert (not tied to a message), kept only if its type is in `alert_on` (R36). */
function systemAlert(block: Block, event: AlertEvent, now: Date): Alert[] {
  if (!block.alert_on.includes(event.type)) return [];
  return [{ at: toSgtIso(now), type: event.type, text: alertText(event) }];
}

/** The block file after a stop (R31, R32). */
const stopped = (block: Block, reason: StopReason): Block => ({ ...block, status: "stopped", stop_reason: reason });

/** R32: the run that finds the block past `expires_on`. Nothing is read; no check or miss is recorded. */
function expire(stateDir: string, block: Block, history: History, now: Date): CheckSummary {
  const alerts = systemAlert(block, { type: "expired", expires_on: block.expires_on, version: block.version }, now);
  writeHistory(stateDir, { ...history, alerts: [...history.alerts, ...alerts] });
  writeBlock(stateDir, stopped(block, "expired"));
  return {
    block_id: block.id,
    version: block.version,
    outcome: "expired",
    read: [],
    blocked: [],
    alerts: alerts.map((a) => a.type),
  };
}

/** R33: slots missed since the last check of any status, or since go-live if never checked. */
function newMisses(block: Block, history: History, now: Date): Date[] {
  const since = history.checks.at(-1)?.at ?? block.approved_at;
  // An approved block always has approved_at in practice; without either there is no baseline.
  if (since === null) return [];
  return missedSlots(block.check_times, new Date(since), now);
}

/**
 * Ascending by instant (parsed, not string order), then by id. The same order
 * `readSources` uses within a thread; kept here because the reader's export
 * surface is fixed (R16).
 */
const byTimestampThenId = (a: ChatMessage, b: ChatMessage): number => {
  const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  if (diff !== 0) return diff;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
};

/** New messages from every readable source, in one timestamp-then-id order (ADR 0033). */
function mergedMessages(results: SourceResult[]): ChatMessage[] {
  return results.flatMap((r) => (r.status === "ok" ? r.messages : [])).sort(byTimestampThenId);
}

type Context = { stateDir: string; chat: Chat; people: Person[]; now: Date; reader: MessageReader };

/** One check for one runnable block. */
async function checkBlock(ctx: Context, block: Block): Promise<CheckSummary> {
  const { stateDir, chat, people, now, reader } = ctx;
  const history = readHistory(stateDir, block);

  if (sgtDate(now) > block.expires_on) return expire(stateDir, block, history, now);

  const alerts: Alert[] = [];
  const observations = [...history.observations];
  const lastSeen = { ...history.last_seen };
  let items = { ...history.items };

  // R33: each newly missed slot, recorded once at this run.
  const misses = newMisses(block, history, now).map((slot) => toSgtIso(slot));
  for (const slot of misses) {
    alerts.push(...systemAlert(block, { type: "check_missed", slot, version: block.version }, now));
  }

  // R15–R17: read the listed sources; alert once per newly blocked source.
  const results = readSources(chat, { sources: block.sources, lastSeen: history.last_seen, now });
  const { blocked, newlyBlocked } = blockedSourceChanges(history.checks.at(-1)?.blocked_sources ?? [], results);
  for (const threadId of newlyBlocked) {
    const result = results.find((r) => r.thread_id === threadId);
    const reason = result?.status === "blocked" ? result.reason : "not_found";
    alerts.push(...systemAlert(block, { type: "source_blocked", thread_id: threadId, reason, version: block.version }, now));
  }

  // R20, R21: read each message; a throw stops its thread for this check only.
  const failedThreads = new Set<string>();
  const read: string[] = [];
  for (const message of mergedMessages(results)) {
    if (failedThreads.has(message.thread_id)) continue;
    let output: unknown;
    try {
      output = await reader.read(buildAiInput(message, block));
    } catch {
      failedThreads.add(message.thread_id);
      continue;
    }
    const applied = applyMessage({ block, people, items, message, output, now });
    items = applied.items;
    observations.push(...applied.observations);
    alerts.push(...applied.alerts);
    lastSeen[message.thread_id] = message.id;
    read.push(message.id);
  }

  // R31: done is decided after every reading of this check is applied.
  const done = isDone(block.done_when, items);
  if (done) alerts.push(...systemAlert(block, { type: "done", version: block.version }, now));

  const status = checkStatus({ blockedSources: blocked, aiFailed: failedThreads.size > 0 });
  writeHistory(stateDir, {
    ...history,
    last_seen: lastSeen,
    items,
    observations,
    checks: [...history.checks, { at: toSgtIso(now), block_version: block.version, status, blocked_sources: blocked }],
    missed_checks: [...history.missed_checks, ...misses.map((slot) => ({ slot, detected_at: toSgtIso(now) }))],
    alerts: [...history.alerts, ...alerts],
  });
  if (done) writeBlock(stateDir, stopped(block, "done"));

  return {
    block_id: block.id,
    version: block.version,
    outcome: done ? "done" : "checked",
    status,
    read,
    blocked,
    alerts: alerts.map((a) => a.type),
  };
}

/**
 * Runs one check at `now` for every block in `<stateDir>/blocks` that is
 * `live` with `approved_by` set (R10), only the highest such version per block
 * ID (R13), in file-name order, and writes each
 * one's history (and its block file if it stopped). Seed files are only read.
 * Returns one summary per block that ran; `[]` if none did.
 */
export async function runCheck({ seedDir, stateDir, now, reader }: RunCheckOptions): Promise<CheckSummary[]> {
  const blocks = liveBlocks(stateDir);
  if (blocks.length === 0) return [];

  const ctx: Context = { stateDir, chat: loadChat(seedDir), people: loadPeople(seedDir), now, reader };
  const summaries: CheckSummary[] = [];
  for (const block of blocks) summaries.push(await checkBlock(ctx, block));
  return summaries;
}
