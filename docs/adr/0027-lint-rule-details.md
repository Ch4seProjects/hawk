# 0027. Lint rule details: expiry date, vague goal, sources, items, check times

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (Folder layout), §8 R2, R3, R4, R5, R8, R32

## Context

The §8 wording of R2–R8 leaves details open that tests must pin down. "Expires after `now`" compares a date with a timestamp: is a block that expires today still valid? R4 lists vague phrases but not how to match them, or what "one sentence" means. R3 says "exact thread ID" but not whether the thread must exist. R5 and R8 say "valid" without saying what valid is. Dates must not depend on the process timezone ([ADR 0010](0010-timezone-asia-singapore.md)).

## Decision

- **Singapore date helper.** `lib/sgt.ts` exports `sgtDate(now: Date): string`. It returns the `YYYY-MM-DD` date in Singapore, using `Intl.DateTimeFormat` with `timeZone: "Asia/Singapore"`. Example: `2026-11-15T16:00:00Z` → `2026-11-16`. M3 and M5 reuse it.
- **R2 and R32 agree on one meaning.** A block runs **through the end of** its `expires_on` day, Singapore time.
  - Lint (R2): `expires_on` must be a real `YYYY-MM-DD` date (`2026-02-30` fails) and `expires_on >= sgtDate(now)`. Today and later pass; yesterday fails.
  - Worker (R32, M5): the block stops as `expired` once `sgtDate(now) > expires_on`.
- **R3 checks format only.** 1–3 entries (one reason for the count), each matching `/^T-\d+$/` (one reason per bad entry). `"mobile release"` and `"t-101"` fail. A well-formed ID for a thread that doesn't exist (H-002's `T-104`) passes lint; the reader catches it in M4.
- **R4 vague phrases.** Case-insensitive; the phrase must start at a word boundary: `/\b(keep an eye|monitor|track|status of|follow up|asap|soon)/i`. "Tracking" and "monitoring" match; "racetrack" doesn't. One R4 reason lists every phrase found.
- **R4 one sentence:** no run of `.`, `!` or `?` followed by more non-space text. A run counts as one end mark. "Done. Then more." fails; a trailing period, "..." or "?!" passes. (Run rule amended 2026-11-28 at the milestone check-in.)
- **R4 words:** split on whitespace; more than 30 fails. Too long and not one sentence are separate R4 reasons.
- **R5:** an `items` object with zero items fails. Each item needs ≥ 2 values. A proof rule fails if it has a key other than `requires` or `author_in`, a `requires` entry other than `url`/`login`, or an empty `author_in`.
- **R8 `check_times`:** at least one day and one time. Days are integers 1–7 (ISO, Monday = 1). Times are `HH:MM` from 00:00 to 23:59 (`"9:00"` and `"25:00"` fail). No duplicate days or times. Only the keys `days` and `times` (others, e.g. `tz`, fail).
- **R8 `alert_on`:** a non-empty list using only the five events: `value_changed`, `claim_without_proof`, `source_blocked`, `check_missed`, `done`.
- **Amended in Milestone 5 (2026-11-28):** R8 now accepts six alert events, adding `expired` so R32 has an alert ([ADR 0033](0033-history-alerts-and-worker.md)). H-002 still gives exactly seven reasons.

## Alternatives considered

- **R2 as "expires_on after now" on timestamps** (expiry at 00:00 that day): a block set to expire on 18 Dec would stop at the start of 18 Dec, which is not what a coordinator expects.
- **Plain substring match for vague phrases:** "racetrack" would match "track".
- **Lint checks that each source thread exists:** lint would need the threads file. Existence is a read-time question, and the reader already handles unreadable sources (R17).

## Consequences

- R2 and R32 cannot disagree about the last day, and neither depends on the host timezone.
- A goal containing "e.g." or a version number such as "1.2" counts as more than one sentence; the coordinator rewrites it.
- H-002's `T-104` gives no lint reason, so H-002 still gives exactly seven reasons.
- Tests: `tests/sgt.test.ts` covers the Singapore midnight boundary; `tests/lint.*.test.ts` cover each rule.
