# 0029. "Stuck" counted by check days, by date

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §8 R35, §10, §12 (Check schedule and events), §16

## Context

R35 says a block is stuck after "no item change for `stuck_after_days` weekdays", but not how days are counted. Spec §12 expects "no change for 2 days" at Thu 09:00. The last change was at the Tue 17 13:00 check (M06, both apps `claimed`), only 44 hours earlier. "Weekdays" is also wrong for a block whose `check_times.days` are not Mon–Fri. The answer key's `stuck` flags were provisional until M3 ([ADR 0025](0025-answer-key-per-check-slot.md)).

## Decision

- **`quietDays(checkDays, lastChangeAt, now): number`** is the N in "no change for N days". It counts the Singapore calendar dates strictly after the date of `lastChangeAt`, up to and including the date of `now`, whose ISO weekday is in `checkDays`. A change earlier today gives 0.
- **Which days count:** the block's `check_times.days`. For H-001 that is `[1, 2, 3, 4, 5]`, the same as Mon–Fri.
- **`isStuck(block, lastChangeAt, now): boolean`** takes `{ check_times, stuck_after_days }`. Stuck when `quietDays ≥ stuck_after_days`.
- **`stuck_after_days: 0` means the check is off** (never stuck), not "always stuck".
- **`lastChangeAt`** is the latest `since` across the block's item states, or `approved_at` (go-live) if no item has changed yet. The caller (M5/M8) computes it; `lib/schedule.ts` takes it as input.
- Dates come from the Singapore helpers in `lib/sgt.ts` ([ADR 0010](0010-timezone-asia-singapore.md)), so a change at Tue 23:59:59 and one at Wed 00:00:00 Singapore time count differently on any host.

Demo week (H-001, `stuck_after_days: 2`), matching every `stuck` flag in `docs/answer-key.json`:

| Check | Last change | `quietDays` | Stuck |
|---|---|---|---|
| Wed 18 09:00, 13:00, 17:00 | Tue 17 | 1 | no |
| Thu 19 09:00, 17:00 | Tue 17 | 2 | **yes** |
| Fri 20 09:00 | Tue 17 | 3 | **yes** |
| Fri 20 13:00 | Fri 20 (M08) | 0 | no |
| Mon 23 09:00 | Fri 20 (M09, M10) | 1 (Sat, Sun skipped) | no |

## Alternatives considered

- **Elapsed hours (48 h per 2 days):** at Thu 09:00 only about 44 hours have passed since Tue 13:00, so the block is not stuck. That contradicts spec §12.
- **Fixed Mon–Fri:** gives the same answer for H-001, but a block checked only on weekends (`days: [6, 7]`) would never count a day and never be stuck.

## Consequences

- The dashboard label and the stuck flag come from one number, so they cannot disagree.
- M8 shows "no change for N days" and moves the card to Needs attention using `quietDays` and `isStuck`.
- `ItemState.since` (slot time or message time) is still open for M5; both give the same dates in the demo week, so stuck is unaffected.
- Tests: `tests/schedule.stuck.test.ts` (with a process-TZ switch) and `tests/schedule.answer-key.test.ts`.
