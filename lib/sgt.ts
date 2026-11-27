/** Formats a moment as its calendar date in Singapore, never the process timezone (ADR 0010). */
const SGT_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The `YYYY-MM-DD` date of `now` in Singapore (ADR 0027), e.g. `2026-11-15T16:00:00Z` → `2026-11-16`. */
export function sgtDate(now: Date): string {
  const parts = SGT_DATE.formatToParts(now);
  const part = (type: "year" | "month" | "day"): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses `YYYY-MM-DD` to UTC midnight of that calendar date; date arithmetic only, never local getters. */
function utcMidnight(date: string): Date {
  const match = DATE_RE.exec(date);
  if (!match) throw new Error(`Expected a YYYY-MM-DD date, got "${date}".`);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** The `YYYY-MM-DD` date `n` calendar days after `date` (negative `n` goes back), e.g. `2026-11-30` + 1 → `2026-12-01`. */
export function addDays(date: string, n: number): string {
  const d = utcMidnight(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday of a `YYYY-MM-DD` calendar date: 1 = Monday … 7 = Sunday, e.g. `2026-11-16` → 1. */
export function isoWeekday(date: string): number {
  const day = utcMidnight(date).getUTCDay();
  return day === 0 ? 7 : day;
}
