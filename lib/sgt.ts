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
