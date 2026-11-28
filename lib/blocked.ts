import type { CheckRun } from "@/lib/schemas";
import type { SourceResult } from "@/lib/reader";

// What a blocked source means (spec §8 R17, §9 "Chat reader", ADR 0030).
// Plain code, not the reader and not the AI: the reader only reports which
// sources it could not read; this module compares that with the last check's
// `blocked_sources` to decide what is new, what is still blocked and what has
// cleared, and whether the check is `ok` or `partial`. Pure: no I/O, no time.

/** How this check's blocked sources compare with the last check's. */
export type BlockedSourceChanges = {
  /** Every blocked source in this check, in results order, no duplicates. */
  blocked: string[];
  /** Blocked now but not in the last check: alert once for each (R17). */
  newlyBlocked: string[];
  /** Blocked in the last check, now read ok or no longer listed. */
  cleared: string[];
};

/** The status of one check run. */
export type CheckStatus = CheckRun["status"];

/**
 * Compares `results` with `previousBlocked` (the last check's
 * `blocked_sources`). A `forbidden` and a `not_found` source count the same.
 * A source that recovers and fails again is a new episode and is newly
 * blocked again. The inputs are not changed.
 */
export function blockedSourceChanges(
  previousBlocked: string[],
  results: SourceResult[],
): BlockedSourceChanges {
  const blocked = [
    ...new Set(results.filter((r) => r.status === "blocked").map((r) => r.thread_id)),
  ];
  const previous = new Set(previousBlocked);
  const current = new Set(blocked);

  return {
    blocked,
    newlyBlocked: blocked.filter((id) => !previous.has(id)),
    cleared: [...previous].filter((id) => !current.has(id)),
  };
}

/** A check with any blocked source, or a failed AI call (R21), is `partial`. */
export function checkStatus(input: { blockedSources: string[]; aiFailed: boolean }): CheckStatus {
  return input.blockedSources.length > 0 || input.aiFailed ? "partial" : "ok";
}
