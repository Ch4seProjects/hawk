import type { BlockedReason } from "@/lib/reader";

// Fixed alert text (spec §8 R37, ADR 0033). Pure: no I/O, no time read.
// Times are formatted in Asia/Singapore, never the process timezone (ADR 0010).

/** An item change: an accepted new value or a claim without proof (R36). */
export type ChangeAlertEvent = {
  type: "value_changed" | "claim_without_proof";
  itemLabel: string;
  /** The value before; `not_recorded` shows as "not recorded" (R34). */
  from: string;
  to: string;
  quote: string;
  /** The author's name, or their id when people has no entry. */
  authorName: string;
  /** The message timestamp (+08:00). */
  timestamp: string;
  link: string;
  version: number;
};

/** Everything an alert's text is built from, one shape per alert type. */
export type AlertEvent =
  | ChangeAlertEvent
  | { type: "source_blocked"; thread_id: string; reason: BlockedReason; version: number }
  | { type: "check_missed"; slot: string; version: number }
  | { type: "done"; version: number }
  | { type: "expired"; expires_on: string; version: number };

const SGT_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Singapore",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `timestamp` in Singapore as e.g. "Tue 17 Nov 11:30"; parts in a fixed order. */
export function sgtTime(timestamp: string): string {
  const parts = SGT_TIME.formatToParts(new Date(timestamp));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")} ${part("hour")}:${part("minute")}`;
}

/** Shows `not_recorded` as "not recorded" (R34, R37). */
function showValue(value: string): string {
  return value === "not_recorded" ? "not recorded" : value;
}

const BLOCKED_REASON_TEXT: Record<BlockedReason, string> = {
  forbidden: "Hawk is forbidden to read it",
  not_found: "it was not found in the chat",
};

/** The fixed text for one alert (R37). */
export function alertText(event: AlertEvent): string {
  const block = `Block v${event.version}.`;
  switch (event.type) {
    case "value_changed":
    case "claim_without_proof":
      return (
        `${event.itemLabel}: ${showValue(event.from)} → ${showValue(event.to)}. ` +
        `"${event.quote}" (${event.authorName}, ${sgtTime(event.timestamp)}). ` +
        `Proof: ${event.link}. ${block}`
      );
    case "source_blocked":
      return `Source ${event.thread_id} is blocked: ${BLOCKED_REASON_TEXT[event.reason]} (${event.reason}). ${block}`;
    case "check_missed":
      return `Check missed: the ${sgtTime(event.slot)} check did not run. ${block}`;
    case "done":
      return `Done: every item has its done value; the block has stopped. ${block}`;
    case "expired":
      return `Expired: the block passed its expiry date ${event.expires_on} and has stopped. ${block}`;
  }
}
