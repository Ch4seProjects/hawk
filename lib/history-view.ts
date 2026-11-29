import {
  alertChange,
  alertVersion,
  type AlertChange,
  cardVersion,
  findViewer,
  nameOf,
  seesAlerts,
  type DashboardBlockEntry,
} from "@/lib/dashboard";
import type { Chat } from "@/lib/reader";
import type { AlertType, Block, ChatMessage, History, Person, Verdict } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// The history page and thread viewer view-models (spec §7 History, §11; R14,
// R15–R17, R20, R27, R29, R33, R38; ADR 0035). Pure: no file reads and no real
// time; `now` comes in (ADR 0009). Every time out is a +08:00 ISO string (ADR 0010).

export type TimelineEntry =
  | { kind: "check"; at: string; version: number; status: "ok" | "partial"; blockedSources: string[] }
  | {
      kind: "observation";
      /** The message's timestamp. */
      at: string;
      version: number;
      messageId: string;
      threadId: string;
      /** The author's name. */
      author: string;
      link: string;
      /** What the AI said; all null only for an invalid AI output (R20). */
      ai: { item: string | null; value: string | null; quote: string | null };
      /** What code decided. */
      verdict: Verdict;
      reason?: string;
      storedValue: string | null;
    }
  | {
      kind: "alert";
      at: string;
      version: number | null;
      type: AlertType;
      text: string;
      /** The value change behind a value-changed or claim alert, as on the Notifications panel. */
      change?: AlertChange;
    }
  | {
      kind: "missed";
      /** The slot that did not run. */
      at: string;
      /** When the miss was detected. */
      recordedAt: string;
      /** The version of the check that detected it, if that check is in the history. */
      version?: number;
    };

export type HistoryView = { blockId: string; title: string; entries: TimelineEntry[] };

export type HistoryViewInput = {
  blockId: string;
  blocks: DashboardBlockEntry[];
  /** The block's one history (R14). */
  history: History;
  people: Person[];
  /** Not used to filter: the history only holds what has happened by `now`. */
  now: Date;
  viewerId: string;
};

const sgt = (iso: string): string => toSgtIso(new Date(iso));

/** Same-instant order as it happened: check, observation, alert, missed (the timeline shows it reversed). */
const KIND_RANK: Record<TimelineEntry["kind"], number> = { check: 0, observation: 1, alert: 2, missed: 3 };

/** The version the page shows: the card version (as on the dashboard), else the highest parsed one. */
function shownBlock(blocks: DashboardBlockEntry[], blockId: string): Block | undefined {
  const versions = blocks.map((e) => e.block).filter((b): b is Block => b !== null && b.id === blockId);
  return (
    cardVersion(versions)?.block ??
    versions.reduce<Block | undefined>((best, b) => (best === undefined || b.version > best.version ? b : best), undefined)
  );
}

/**
 * One block's timeline for `viewerId`, newest first (spec §11 History page).
 * Ties at one instant go missed, alert, observation, check; within one kind,
 * the later history entry first. R38: alerts are left out unless the viewer is in the shown
 * version's `visible_to`. Throws for an unknown viewer or a block id with no
 * parsed block entry. Pure.
 */
export function buildHistoryView({ blockId, blocks, history, people, viewerId }: HistoryViewInput): HistoryView {
  const viewer = findViewer(people, viewerId, "buildHistoryView");
  const block = shownBlock(blocks, blockId);
  if (block === undefined) throw new Error(`buildHistoryView: unknown block ${blockId}.`);

  const checks = history.checks.map(
    (c): TimelineEntry => ({
      kind: "check",
      at: sgt(c.at),
      version: c.block_version,
      status: c.status,
      blockedSources: [...c.blocked_sources],
    }),
  );

  const observations = history.observations.map((o): TimelineEntry => {
    const entry: TimelineEntry = {
      kind: "observation",
      at: sgt(o.timestamp),
      version: o.block_version,
      messageId: o.message_id,
      threadId: o.thread_id,
      author: nameOf(people, o.author_id),
      link: o.link,
      ai: { item: o.item, value: o.ai_value, quote: o.quote },
      verdict: o.verdict,
      storedValue: o.stored_value,
    };
    return o.reason === undefined ? entry : { ...entry, reason: o.reason };
  });

  const alerts = seesAlerts(block, viewer.id)
    ? history.alerts.map((a): TimelineEntry => {
        const entry: TimelineEntry = {
          kind: "alert",
          at: sgt(a.at),
          version: alertVersion(a, history),
          type: a.type,
          text: a.text,
        };
        const change = alertChange(a, block, history, people);
        return change === undefined ? entry : { ...entry, change };
      })
    : [];

  const missed = history.missed_checks.map((m): TimelineEntry => {
    const detectedBy = history.checks.find((c) => Date.parse(c.at) === Date.parse(m.detected_at));
    const entry: TimelineEntry = { kind: "missed", at: sgt(m.slot), recordedAt: sgt(m.detected_at) };
    return detectedBy === undefined ? entry : { ...entry, version: detectedBy.block_version };
  });

  // Newest first: the exact reverse of the oldest-first order, so at one instant the
  // latest thing that happened (missed, alert, observation, check) is on top.
  const entries = [...checks, ...observations, ...alerts, ...missed]
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        Date.parse(b.entry.at) - Date.parse(a.entry.at) ||
        KIND_RANK[b.entry.kind] - KIND_RANK[a.entry.kind] ||
        b.index - a.index,
    )
    .map(({ entry }) => entry);

  return { blockId, title: block.title, entries };
}

export type ThreadMessage = { id: string; author: string; at: string; text: string };

export type ThreadView =
  | { kind: "ok"; name: string; messages: ThreadMessage[] }
  | { kind: "forbidden"; name: string }
  | { kind: "not_found" };

/**
 * Ascending by instant, then by id: the reader's R15 order. A local copy,
 * because `lib/reader.ts` keeps its exports to exactly three (R16 surface test).
 */
const byTimestampThenId = (a: ChatMessage, b: ChatMessage): number =>
  Date.parse(a.timestamp) - Date.parse(b.timestamp) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export type ThreadViewInput = { threadId: string; chat: Chat; people: Person[]; now: Date };

/**
 * One thread as the viewer shows it (spec §11, ADR 0035 §12): messages with
 * `timestamp <= now`, by timestamp then id (R15). A forbidden thread never
 * returns messages (R16); one not in the chat is `not_found` (R17). Pure.
 */
export function buildThreadView({ threadId, chat, people, now }: ThreadViewInput): ThreadView {
  const thread = chat.threads.find((t) => t.id === threadId);
  if (thread === undefined) return { kind: "not_found" };
  if (thread.access === "forbidden") return { kind: "forbidden", name: thread.name };

  const cutoff = now.getTime();
  const messages = chat.messages
    .filter((m) => m.thread_id === threadId && Date.parse(m.timestamp) <= cutoff)
    .sort(byTimestampThenId)
    .map((m) => ({ id: m.id, author: nameOf(people, m.author_id), at: sgt(m.timestamp), text: m.text }));
  return { kind: "ok", name: thread.name, messages };
}
