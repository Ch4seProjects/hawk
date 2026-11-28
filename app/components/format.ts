import { sgtTime } from "@/lib/alerts";
import type { AlertType } from "@/lib/schemas";

// Display helpers shared by the dashboard components. Pure; no time read.

/**
 * The one UI time format, the R37 one: "Tue 17 Nov 13:00", in Asia/Singapore
 * whatever the server or browser timezone (ADR 0010). Takes an ISO string.
 */
export const formatTime = sgtTime;

const STATE_LABELS: Record<string, string> = {
  not_recorded: "not recorded",
  in_review: "in review",
  link_only: "link only",
  access_ready: "access ready",
  claimed: "claimed",
  confirmed: "confirmed",
};

/** A stored or displayed item value as words: `in_review` → "in review" (R34: `not_recorded` → "not recorded"). */
export function stateLabel(value: string): string {
  return STATE_LABELS[value] ?? value.replaceAll("_", " ");
}

/** Pill colours per stored value; an unknown value looks like "not recorded" but keeps its own label. */
const STATE_PILL: Record<string, string> = {
  not_recorded: "bg-state-not-recorded-bg text-state-not-recorded",
  in_review: "bg-state-in-review-bg text-state-in-review",
  link_only: "bg-state-link-only-bg text-state-link-only",
  access_ready: "bg-state-access-ready-bg text-state-access-ready",
  claimed: "bg-state-claimed-bg text-state-claimed",
  confirmed: "bg-state-confirmed-bg text-state-confirmed",
};

export function statePillClass(value: string): string {
  return STATE_PILL[value] ?? STATE_PILL.not_recorded ?? "";
}

/** "Proof: M02" for `/threads/T-101#M02`; the message id is the link's fragment. */
export function proofLabel(link: string): string {
  const hash = link.indexOf("#");
  return hash === -1 || hash === link.length - 1 ? "Proof: message" : `Proof: ${link.slice(hash + 1)}`;
}

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  value_changed: "Value changed",
  claim_without_proof: "Claim without proof",
  source_blocked: "Source blocked",
  check_missed: "Check missed",
  done: "Done",
  expired: "Expired",
};

/** The toast's left accent bar per alert type; the type is always written out beside it. */
export const ALERT_ACCENT: Record<AlertType, string> = {
  value_changed: "border-l-accent-blue",
  claim_without_proof: "border-l-list-attention",
  source_blocked: "border-l-blocked",
  check_missed: "border-l-late",
  done: "border-l-state-confirmed",
  expired: "border-l-list-stopped",
};
