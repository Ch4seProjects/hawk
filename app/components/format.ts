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

/** The History timeline's left accent bar per alert type; the type is always written out beside it. */
export const ALERT_ACCENT: Record<AlertType, string> = {
  value_changed: "border-l-accent-blue",
  claim_without_proof: "border-l-list-attention",
  source_blocked: "border-l-blocked",
  check_missed: "border-l-late",
  done: "border-l-state-confirmed",
  expired: "border-l-list-stopped",
};

/**
 * The toast title's colour per alert type: the title says the alert's nature
 * in words and colour (all pass 4.5:1 on the white card).
 */
export const ALERT_TITLE_COLOR: Record<AlertType, string> = {
  value_changed: "text-changed",
  claim_without_proof: "text-state-claimed",
  source_blocked: "text-blocked",
  check_missed: "text-late",
  done: "text-state-confirmed",
  expired: "text-ink-muted",
};

/** An observation's reason code as one plain sentence (History page). */
const REASON_TEXT: Record<string, string> = {
  quote_not_found: "The quote is not in the message word for word.",
  author_not_counted: "The author is not one of the people who count for this block.",
  value_not_allowed: "The value is not one this item allows.",
  confirm_requires_manager: "Only the manager can confirm this.",
  proof_missing: "The message lacks the proof this value needs, and the item can't be claimed.",
  would_downgrade: "A claim can't replace a value that was already proven.",
  confirmed_is_final: "The item is already confirmed; confirmed is final.",
  invalid_ai_output: "The AI output failed the schema, so nothing was read.",
};

/** A reason code in words; an unknown code falls back to the code with underscores as spaces. */
export function reasonText(code: string): string {
  return REASON_TEXT[code] ?? code.replaceAll("_", " ");
}

const CHECK_STATUS_TEXT: Record<string, string> = {
  ok: "ok: every source was read",
  partial: "partial: a source was blocked or an AI call failed; unread messages are tried again next check",
};

/** A check's status in words. */
export function checkStatusText(status: string): string {
  return CHECK_STATUS_TEXT[status] ?? status;
}

export type CodePart = { code: boolean; text: string };

/**
 * A lint message split on paired backticks into text and code parts, with no
 * empty parts. An unpaired backtick stays literal in the text.
 */
export function codeParts(text: string): CodePart[] {
  const parts: CodePart[] = [];
  const push = (code: boolean, value: string): void => {
    if (value !== "") parts.push({ code, text: value });
  };
  let rest = text;
  for (;;) {
    const open = rest.indexOf("`");
    const close = open === -1 ? -1 : rest.indexOf("`", open + 1);
    if (close === -1) {
      push(false, rest);
      return parts;
    }
    push(false, rest.slice(0, open));
    push(true, rest.slice(open + 1, close));
    rest = rest.slice(close + 1);
  }
}

/** Short words kept lower case inside a title (they are still capitalised first and last). */
const MINOR_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "per", "the", "to", "via", "vs"]);

/**
 * A card title in title case, for display only (the stored title is unchanged):
 * "Mobile apps test readiness" → "Mobile Apps Test Readiness", "Apps follow-up" → "Apps Follow-Up".
 * Short words stay lower case unless first or last; a word that already has a capital
 * after its first letter (iOS, QA, T-101) is left as written.
 */
export function titleCase(title: string): string {
  const words = title.split(/(\s+)/);
  const last = words.length - 1;
  return words
    .map((word, index) => {
      if (/^\s*$/.test(word)) return word;
      if (/[A-Z]/.test(word.slice(1))) return word;
      return word
        .split("-")
        .map((part, partIndex) => {
          const lower = part.toLowerCase();
          const edge = (index === 0 && partIndex === 0) || index === last;
          if (!edge && partIndex === 0 && MINOR_WORDS.has(lower)) return lower;
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join("-");
    })
    .join("");
}
