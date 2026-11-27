# 0028. Check slots, late detection and the clock file

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (Clock, Folder layout), §8 R33, §10, §16

## Context

Milestone 3 needs pure functions for "which slots are due", "is Hawk late" and "which slots were missed". The spec leaves edges open. Does a window include both ends? Is a check late at exactly 13:15:00? What is `lastCheckedAt` for a block that has never been checked? Is the Thu 13:00 miss written to history when the dashboard turns red, or at the next run? [ADR 0025](0025-answer-key-per-check-slot.md) recorded it at the Thu 17:00 run, provisionally. Logic must take `now` as input ([ADR 0009](0009-simulated-clock-now-parameter.md)) and must not depend on the process timezone ([ADR 0010](0010-timezone-asia-singapore.md)).

## Decision

- **Layout.** `lib/schedule.ts` is pure: no `fs`, no real time. `lib/clock.ts` does the file I/O for `clock.json` and nothing else. `lib/sgt.ts` gains `toSgtIso(date): string` (ISO with `+08:00`) and a Singapore ISO-weekday helper.
- **Slot instants** are built from `YYYY-MM-DDTHH:MM:00+08:00` strings (fixed offset, no DST), so the host timezone never matters.
- **`slotsBetween(checkTimes, from, to): Date[]`** returns slots with `from < slot ≤ to`, ascending. Back-to-back windows never overlap or leave a gap. Days not in `check_times.days` are skipped: Fri 17:00 → Mon 13:00 gives Mon 09:00 and Mon 13:00.
- **`nextSlot(checkTimes, after): Date`** is the first slot strictly after `after`. It throws if `check_times` has no days or times (lint R8 rules that out for an approved block).
- **Grace.** `GRACE_MINUTES = 15`. A slot is late only when `now > slot + 15 min`, strictly. For Thu 13:00: not late at 13:15:00, late at 13:15:01.
- **`since`.** Callers pass `since` = the last check time, or the go-live time (`approved_at`) if the block has never been checked. Slots at or before `since` never count, so a check exactly at a slot covers it, and Mon 09:00 is never missed for a block that went live at Mon 12:00.
- **`missedSlots(checkTimes, since, now): Date[]`** = slots with `since < slot` and `slot + 15 min < now`.
- **`isLate(checkTimes, since, now): boolean`** = `missedSlots(...).length > 0`. Spec §10's `lastCheckedAt` is `since`.
- **Live vs history.** `isLate` drives the red last-checked time from 13:15:01. History records each missed slot **once, at the next run**: `missedSlots(since = last check, now = run time)`. The Thu 13:00 miss is recorded at the Thu 17:00 run (17:00 itself is not missed). This confirms ADR 0025's provisional flag.
- **Clock file.** `lib/clock.ts` exports `readClock(stateDir): Date` and `writeClock(stateDir, now: Date): void`, validated with `ClockSchema`. They are the only code that touches `clock.json`, besides `resetState`. Time logic never reads it; entry points read it and pass `now` down.

## Alternatives considered

- **Window inclusive at both ends:** a slot on the boundary of two back-to-back windows is counted twice.
- **Late at ≥ 15 min:** the card flips red at 13:15:00 exactly, on the dot of the grace period.
- **Record the miss when the dashboard notices it:** history would be written outside a run, and the UI would become a writer of append-only history ([ADR 0005](0005-json-file-storage.md)).
- **Read the clock inside the logic:** hides an input and breaks ADR 0009.

## Consequences

- One rule serves both the dashboard (M8, `isLate`) and the worker (M5, `missedSlots` → `missed_checks` and the `check_missed` alert).
- The dev panel's "Skip next check" moves the clock to `nextSlot + 30 min`, past grace (M8).
- Tests: `tests/schedule.slots.test.ts` and `tests/schedule.late.test.ts` (each with a process-TZ switch), `tests/clock.test.ts`, and `tests/sgt.iso.test.ts` (`toSgtIso`, with a process-TZ switch); `tests/schedule.answer-key.test.ts` cross-checks `missed_checks_new` for all 17 slots.
