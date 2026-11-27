# Milestone 3: Clock, schedule and late detection, plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; merged to `main` with `--no-ff`)
Date: 2026-11-28
Branch: `feat/m3-schedule`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 3
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** pure, tested time functions answer "which slots are due", "what is the next slot", "is Hawk late", "which slots were missed" and "is this block stuck, and for how many days", plus a small validated reader/writer for `clock.json`.
- **Serves:** spec §14 row 3; **demo moment 6** (missed check, last-checked red) and the "no change for 2 days" label in the Wed–Thu quiet stretch. Brief: morning questions 3 and 4, "Flagging … a late check" (code), "last-checked time (red when late)".
- **Out of scope:** writing missed checks to history and the `check_missed` alert (M5); showing red, stuck and Needs attention (M8); dev-panel buttons and `npm run check` (M5/M8); dry run (M8 option, spec §16).

## 1. Rules in scope

| Rule | Summary (from §8, with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| §10 | `slotsBetween`, `nextSlot`: slots from `check_times` in Singapore time, weekends skipped | `tests/schedule.slots.test.ts` | `lib/schedule.ts` |
| R33 | Missed check: a slot passed plus 15 min grace with no check at or after it. M3 detects (`missedSlots`, `isLate`); M5 records and alerts | `tests/schedule.late.test.ts` | `lib/schedule.ts` |
| R35 | Stuck: no item change for `stuck_after_days` check days, counted by date. M3 decides (`quietDays`, `isStuck`); M8 shows | `tests/schedule.stuck.test.ts` | `lib/schedule.ts` |
| R34 (support) | The clock is read and written only through a validated helper; time logic takes `now` as input (ADR 0009) | `tests/clock.test.ts` | `lib/clock.ts`, `lib/sgt.ts` |

## 2. Decisions

All eight confirmed by the user on 2026-11-28.

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | Window ends | `slotsBetween(checkTimes, from, to)` returns slots with `from < slot ≤ to`, ascending. Back-to-back windows never overlap or leave gaps | 0028 |
| 2 | Grace boundary | 15 minutes (`GRACE_MINUTES`). A slot is late only when `now > slot + 15 min` strictly; at exactly 13:15:00 it is not late | 0028 |
| 3 | Never checked | Callers pass `since` = last check time, or the go-live time (`approved_at`) if the block has never been checked. Slots at or before `since` never count | 0028 |
| 4 | When a miss is recorded | Live: `isLate` is true from 13:15:01 (red on the dashboard). History: the next run records each missed slot once (`missedSlots(since = last check, now = run time)`), so the Thu 13:00 miss is recorded at the Thu 17:00 run. Confirms ADR 0025's provisional flag | 0028; amend 0025 |
| 5 | Stuck | Count calendar dates in Singapore strictly after the date of the last item change, up to and including today, that are check days. Stuck when the count ≥ `stuck_after_days`. Before any item changes, count from the go-live date. Matches all answer-key `stuck` flags | 0029 |
| 6 | Which days count | The block's `check_times.days` (identical to Mon–Fri for H-001) | 0029 |
| 7 | Clock file | `lib/clock.ts`: `readClock(stateDir): Date` and `writeClock(stateDir, now: Date): void`, validated with `ClockSchema`. The only code that touches `clock.json` (besides `resetState`). Time logic never reads it | 0028 |
| 8 | Layout | `lib/schedule.ts` pure (no fs); `lib/clock.ts` file I/O only; `lib/sgt.ts` gains Singapore helpers | 0028 |

Also decided in planning (follow from the above; for review at the check-in):
- **Signatures:**
  - `slotsBetween(checkTimes: CheckTimes, from: Date, to: Date): Date[]`
  - `nextSlot(checkTimes: CheckTimes, after: Date): Date`: first slot strictly after `after`
  - `missedSlots(checkTimes, since: Date, now: Date): Date[]`: slots with `since < slot` and `slot + 15 min < now`
  - `isLate(checkTimes, since: Date, now: Date): boolean` = `missedSlots(...).length > 0` (spec §10's `lastCheckedAt` is `since`)
  - `quietDays(checkDays: number[], lastChangeAt: Date, now: Date): number`: the N in "no change for N days"
  - `isStuck(block: { check_times, stuck_after_days }, lastChangeAt: Date, now: Date): boolean`
- **`stuck_after_days: 0` means "never stuck"** (the check is off), rather than "always stuck".
- **`lastChangeAt`** is the latest `since` across item states, or `approved_at` if none changed. The caller (M5/M8) computes it; M3 takes it as input.
- **`lib/sgt.ts` additions:** `toSgtIso(date): string` (ISO with `+08:00`, for `writeClock`) and a Singapore ISO-weekday helper. Slot instants are built from `YYYY-MM-DDTHH:MM:00+08:00` strings (ADR 0010: fixed offset, no DST).
- `nextSlot` throws if `check_times` has no days or times (lint R8 prevents that for any approved block).

Spec updates (documentation agent): §8 R33 (grace boundary, `since`, recorded at the next run) and R35 (count by date over check days, `0` = off); §10 function list and signatures; §7 layout notes `lib/schedule.ts`, `lib/clock.ts`; §16 mark R35 and the missed-check timing resolved; plus the dry-run note already drafted on `main`.

Spec gaps found: R35 says "weekdays"; resolved by decision 6. §10 `isLate`'s `lastCheckedAt` for a never-checked block; resolved by decision 3.

## 3. Files

| Path | Purpose |
|---|---|
| `lib/schedule.ts` | `GRACE_MINUTES`, `slotsBetween`, `nextSlot`, `missedSlots`, `isLate`, `quietDays`, `isStuck` |
| `lib/clock.ts` | `readClock`, `writeClock` |
| `lib/sgt.ts` | + `toSgtIso`, Singapore weekday helper |
| `tests/schedule.slots.test.ts`, `schedule.late.test.ts`, `schedule.stuck.test.ts`, `clock.test.ts`, `sgt.iso.test.ts`, `schedule.answer-key.test.ts` | Tests below |
| `docs/adr/0028-schedule-and-clock.md`, `0029-stuck-by-check-days.md` | New ADRs; amend 0025 |

Who writes what: test-writer → `tests/`; code-writer → `lib/`; documentation → `docs/`.

Dependencies: **none**.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`) → documentation if needed. One commit per batch; one check-in at the end.

All tests build `Date`s from explicit `+08:00` or `Z` strings, and include at least one case run with the process TZ switched (as `tests/sgt.test.ts` does).

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 3 plan and schedule decisions` | 0 | — | This plan; ADRs 0028, 0029; spec §7, §8, §10, §16 (incl. dry-run note) |
| **B** `feat(schedule): list check slots` | 1 | `schedule:` H-001 times, Mon 16 08:00 → Mon 23 13:00 gives the 17 answer-key slots; `from` excluded, `to` included; `from == to` → `[]`; Fri 17:00 → Mon 13:00 gives Mon 09:00, Mon 13:00 (weekend skipped); unsorted days/times still give ascending output; `nextSlot` from SIM_START = Mon 09:00, from Tue 13:00 = Tue 17:00, from Fri 17:00 = Mon 09:00; same results with process TZ = UTC and Los Angeles | `lib/schedule.ts`, `lib/sgt.ts` helpers |
| **C** `feat(schedule): detect late and missed checks` | 2 | `R33:` last check Thu 09:00: at 13:15:00 not late, at 13:15:01 late, at 13:30 late with `missedSlots = [Thu 13:00]`; at Thu 17:00 `missedSlots = [Thu 13:00]` (17:00 itself not missed); a check exactly at a slot covers it; `since` = go-live Mon 12:00 → Mon 09:00 never missed; Sat 12:00 with last check Fri 17:00 → not late; Mon 09:16 with last check Fri 17:00 → missed `[Mon 09:00]` only; `isLate` ≡ `missedSlots(...).length > 0` | `lib/schedule.ts` |
| **D** `feat(schedule): detect stuck blocks` | 3 | `R35:` last change Tue 17 13:00: Wed 09:00 → 1, not stuck; Thu 09:00 → 2, stuck; Fri 09:00 → 3, stuck. Last change Fri 20 17:00: Mon 23 09:00 → 1 (weekend skipped). Same-day change → 0. Change at Tue 23:59:59 SGT vs Wed 00:00:00 SGT counts differently. Check days `[1..7]` count Sat/Sun. `stuck_after_days: 0` → never stuck. TZ-independent | `lib/schedule.ts` |
| **E** `feat(clock): read and write the simulated clock` | 4 | `clock:` write then read round-trips (temp dir); `writeClock` of a `Z` date stores the same instant ending `+08:00`; file is `{ "now": … }` 2-space JSON + newline; `readClock` throws a clear error on a missing file, invalid JSON, or a non-`+08:00` time; `writeClock` touches no other file. `schema:` `toSgtIso` cases | `lib/clock.ts`, `lib/sgt.ts` |
| **F** `test(schedule): cross-check the answer key` | 5 | `R33:`/`R35:` for every slot in `docs/answer-key.json`: `slotsBetween(H-001, start, last)` equals the 17 slot times; at each run slot, `missedSlots(since = previous run slot or start, now = slot)` equals `missed_checks_new`; `isStuck` (last change = the latest slot whose `items_after` changed, or `start`) equals `stuck` | none expected; documentation marks ADR 0025's provisional flags confirmed |

## 5. Acceptance criteria

From spec §14:
- [x] `slotsBetween`, `isLate` tests pass incl. weekend and grace. Proven by: `npm test`; `tests/schedule.slots.test.ts` (weekend) and `tests/schedule.late.test.ts` (13:15:00 vs 13:15:01) green. **Evidence:** 20 + 18 tests green
- [x] Answer key agrees. Proven by: `tests/schedule.answer-key.test.ts` green for all 17 slots (missed and stuck). **Evidence:** 38 tests green; Thu 17:00 finds Thu 13:00; stuck true exactly at Thu 09:00, Thu 17:00, Fri 09:00
- [x] Time logic is pure and timezone-safe. Proven by: TZ-switch tests green; `lib/schedule.ts` has no `fs` import and no argument-less `new Date()` / `Date.now()` (hook + grep). **Evidence:** grep empty; TZ tests green under UTC and Los Angeles
- [x] Only `lib/clock.ts` (and `resetState`) touch `clock.json`. Proven by: grep for `clock.json` in `lib/` and `scripts/`. **Evidence:** file access only in `lib/clock.ts` and `lib/state.ts`; other hits are comments
- [x] Open items resolved. Proven by: spec §16 no longer lists R35 or missed-check timing as open; ADR 0025 marks them confirmed. **Evidence:** §16 entries ticked "resolved in M3"; ADR 0025 "Confirmed in Milestone 3"

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint` green
- [x] Every rule in scope has a test titled with its ID, committed with or before its code. Proven by: `git log`, test titles. **Evidence:** batches B–E commit tests with code; F is tests only
- [x] Decisions recorded as ADRs with spec updates. Proven by: ADRs 0028, 0029; spec diff. **Evidence:** commit cb64938, plus ADR 0025 amendment in 704c0f2
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; doc nits addressed)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | Pass: 18 files, 618 tests |
| Types | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Container (`lib/` changed) | `docker compose up` serves :3000; `docker compose run --rm app npm test` | Pass: HTTP 200, reset line and "Ready" in logs; container 18 files, 618 tests |
| Each acceptance criterion | its "proven by" check from §5 | All ticked with evidence except merge-reviewer (next) |

## 7. Open items

- **Recording missed checks and the `check_missed` alert:** M5 (worker), using `missedSlots`.
- **Showing red, "no change for N days" and Needs attention:** M8, using `isLate`, `quietDays`, `isStuck`.
- **`ItemState.since` (slot time or message time):** still M5; either gives the same date in the demo week, so stuck is unaffected.
- **Dev panel "Skip next check"** = move the clock to `nextSlot + 30 min` without running: M8.
- **Block v2 schedule (M6):** the answer-key cross-check uses v1's `check_times` and `stuck_after_days` for every slot. The v2 file written in M6 must keep both unchanged (the Wed edit only drops T-103 and adds a lookalike), or the walk must switch blocks by `block_version`.
