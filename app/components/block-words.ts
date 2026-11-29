import { stateLabel } from "@/app/components/format";
import type { LintReason } from "@/lib/lint";
import type { AlertType, Block, CheckTimes, Person, ProofRule, Thread } from "@/lib/schemas";

// A block in plain words for a non-technical manager (review page, ADR 0035):
// names instead of user ids, channel names instead of thread ids, stage words
// instead of value keys, and a schedule sentence instead of `check_times`.
// Pure; no time read (the expiry date is formatted from the block itself).

/** "u_maya" → "Maya Tan"; an unknown id is shown as it is. */
export function personName(people: Person[], id: string): string {
  return people.find((p) => p.id === id)?.name ?? id;
}

/** A list of names: "A", "A and B", "A, B and C". */
export function andList(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export type SourceWords = { id: string; label: string; problem: "forbidden" | "not_found" | null };

/** A source thread as its channel name, flagged when Hawk can't read it (R16, R17). */
export function sourceWords(threads: Thread[], id: string): SourceWords {
  const thread = threads.find((t) => t.id === id);
  if (thread === undefined) return { id, label: id, problem: "not_found" };
  return { id, label: thread.name, problem: thread.access === "forbidden" ? "forbidden" : null };
}

/** What proof one stage needs, in words (R25–R27). */
export function stageNeeds(key: string, rule: ProofRule, people: Person[]): string {
  if (key === "claimed") return "“done” with no proof (flagged to you)";
  const parts: string[] = [];
  const requires = rule.requires ?? [];
  if (requires.includes("url") && requires.includes("login")) parts.push("needs a link and a login");
  else if (requires.includes("url")) parts.push("needs a link");
  else if (requires.includes("login")) parts.push("needs a login");
  if (rule.author_in !== undefined && rule.author_in.length > 0) {
    const who = andList(rule.author_in.map((id) => personName(people, id)));
    parts.push(key === "confirmed" ? `only ${who} can confirm` : `only ${who} can set it`);
  }
  return parts.length === 0 ? "a message saying so" : parts.join("; ");
}

const WEEKDAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** ISO weekdays as words: [1,2,3,4,5] → "Mon–Fri", [1,3] → "Mon and Wed". */
export function daysWords(days: number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const runs: string[] = [];
  let start = 0;
  for (let i = 1; i <= sorted.length; i++) {
    if (i < sorted.length && sorted[i] === (sorted[i - 1] ?? 0) + 1) continue;
    const from = sorted[start] ?? 0;
    const to = sorted[i - 1] ?? 0;
    if (to - from >= 2) runs.push(`${WEEKDAYS[from]}–${WEEKDAYS[to]}`);
    else for (let d = from; d <= to; d++) runs.push(WEEKDAYS[d] ?? String(d));
    start = i;
  }
  return andList(runs);
}

/** "Checks Mon–Fri at 09:00, 13:00 and 17:00 (Singapore)". */
export function scheduleWords(times: CheckTimes): string {
  return `Checks ${daysWords(times.days)} at ${andList(times.times)} (Singapore)`;
}

/** "2026-12-18" → "Fri 18 Dec 2026", read as a Singapore calendar date (ADR 0010). */
export function dateWords(isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Singapore",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")} ${part("year")}`;
}

const ALERT_WORDS: Record<AlertType, string> = {
  value_changed: "value changes",
  claim_without_proof: "claims without proof",
  source_blocked: "blocked sources",
  check_missed: "missed checks",
  done: "done",
  expired: "expired",
};

export const alertWords = (type: AlertType): string => ALERT_WORDS[type];

/** "iPhone app is confirmed and Android app is confirmed". */
export function doneWhenWords(block: Pick<Block, "done_when" | "items">): string {
  return andList(
    block.done_when.all.map(({ item, is }) => `${block.items[item]?.label ?? item} is ${stateLabel(is)}`),
  );
}

/** The review sheet's name for each block field, used for the list of changes. */
export const FIELD_WORDS: Record<string, string> = {
  title: "Title",
  request: "The request",
  requested_by: "Requested by",
  goal: "Done when",
  done_when: "Done when (per item)",
  items: "What Hawk tracks",
  not_counted: "Doesn't count",
  sources: "Where Hawk looks",
  people_who_count: "Whose messages count",
  check_times: "Schedule",
  stuck_after_days: "Stuck after",
  stop_when: "Stops",
  expires_on: "Expires",
  alert_on: "Alerts",
  visible_to: "Who sees it",
};

/** A changed field's name in words; `items.iphone` → "What Hawk tracks: iPhone app". */
export function fieldWords(field: string, items: Block["items"]): string {
  if (field.startsWith("items.")) {
    const name = field.slice("items.".length);
    return `${FIELD_WORDS.items}: ${items[name]?.label ?? name}`;
  }
  return FIELD_WORDS[field] ?? field;
}

/** One value of a changed field in words (list entries, scalars and the structured fields). */
export function valueWords(
  field: string,
  value: unknown,
  ctx: { people: Person[]; threads: Thread[]; items: Block["items"] },
): string {
  if (value === null || value === undefined) return "none";
  if (field === "sources" && typeof value === "string") {
    const source = sourceWords(ctx.threads, value);
    if (source.problem === "forbidden") return `${source.label} (Hawk can't read it)`;
    if (source.problem === "not_found") return `${source.label} (not found in the chat)`;
    return source.label;
  }
  if ((field === "people_who_count" || field === "visible_to" || field === "requested_by") && typeof value === "string") {
    return personName(ctx.people, value);
  }
  if (field === "alert_on" && typeof value === "string") return ALERT_WORDS[value as AlertType] ?? value;
  if (field === "expires_on" && typeof value === "string") return dateWords(value);
  if (field === "stuck_after_days" && typeof value === "number") return `${value} ${value === 1 ? "day" : "days"} with no change`;
  if (field === "check_times" && typeof value === "object") return scheduleWords(value as CheckTimes);
  if (field === "done_when" && typeof value === "object") {
    return doneWhenWords({ done_when: value as Block["done_when"], items: ctx.items });
  }
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/** The review sheet's sections, in its order, and the block fields each one shows. */
export const SHEET_SECTIONS: { title: string; fields: string[] }[] = [
  { title: "Title", fields: ["title"] },
  { title: "The request", fields: ["request", "requested_by"] },
  { title: "Done when", fields: ["goal", "done_when"] },
  { title: "What Hawk tracks", fields: ["items"] },
  { title: "Doesn't count", fields: ["not_counted"] },
  { title: "Where Hawk looks", fields: ["sources", "people_who_count"] },
  { title: "Schedule", fields: ["check_times", "stuck_after_days", "stop_when", "expires_on"] },
  { title: "Alerts", fields: ["alert_on"] },
  { title: "Who sees it", fields: ["visible_to"] },
];

/**
 * A lint field path's review-sheet section: `sources.4` → "Where Hawk looks",
 * `done_when.all.0.item` → "Done when". A field no section shows (id, version,
 * status, approval, stop reason) is "Other".
 */
export function sectionOfField(field: string): string {
  const top = field.split(".")[0] ?? field;
  return SHEET_SECTIONS.find((s) => s.fields.includes(top))?.title ?? "Other";
}

/**
 * Lint reasons grouped by the review sheet section their field belongs to
 * ("Done when" holds `goal` and `done_when`), sections in the sheet's order,
 * any other section after them; reasons keep their own order. Pure.
 */
export function groupBySection(reasons: LintReason[]): { section: string; reasons: LintReason[] }[] {
  const groups = new Map<string, LintReason[]>();
  for (const reason of reasons) {
    const section = sectionOfField(reason.field);
    groups.set(section, [...(groups.get(section) ?? []), reason]);
  }
  const rank = (section: string): number => {
    const i = SHEET_SECTIONS.findIndex((s) => s.title === section);
    return i === -1 ? SHEET_SECTIONS.length : i;
  };
  return [...groups].map(([section, list]) => ({ section, reasons: list })).sort((x, y) => rank(x.section) - rank(y.section));
}
