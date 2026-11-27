import type { CheckTimes } from "@/lib/schemas";
import { addDays, isoWeekday, sgtDate } from "@/lib/sgt";

/**
 * Check slots from `check_times` in Singapore time (spec §10, ADR 0028).
 * Pure: every function takes its instants as input (ADR 0009). Slots are
 * built from explicit `+08:00` strings; Singapore has a fixed offset and no
 * DST, so the process timezone never matters (ADR 0010).
 */

/** Minutes after a slot before a missing check counts as late (R33, ADR 0028). */
export const GRACE_MINUTES = 15;

/** Days `nextSlot` scans forward: a full week plus one covers any non-empty `days`. */
const NEXT_SLOT_SCAN_DAYS = 8;

/** All slot instants on the Singapore dates `firstDate` … `firstDate + count - 1`, ascending and unique. */
function slotsOnDates(checkTimes: CheckTimes, firstDate: string, count: number): Date[] {
  const days = new Set(checkTimes.days);
  const instants = new Set<number>();
  for (let i = 0; i < count; i++) {
    const date = addDays(firstDate, i);
    if (!days.has(isoWeekday(date))) continue;
    for (const time of checkTimes.times) {
      instants.add(new Date(`${date}T${time}:00+08:00`).getTime());
    }
  }
  return [...instants].sort((a, b) => a - b).map((ms) => new Date(ms));
}

/** Number of Singapore calendar dates from `from`'s to `to`'s, inclusive (0 if `to` is on an earlier date). */
function datesSpanned(from: Date, to: Date): number {
  const start = sgtDate(from);
  const end = sgtDate(to);
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000) + 1);
}

/** Check slots with `from < slot ≤ to`, ascending; `[]` when `from >= to` (ADR 0028). */
export function slotsBetween(checkTimes: CheckTimes, from: Date, to: Date): Date[] {
  if (from.getTime() >= to.getTime()) return [];
  return slotsOnDates(checkTimes, sgtDate(from), datesSpanned(from, to)).filter(
    (slot) => slot.getTime() > from.getTime() && slot.getTime() <= to.getTime(),
  );
}

/**
 * Missed check slots (R33, ADR 0028): slots with `since < slot` and
 * `slot + GRACE_MINUTES min < now` (strict), ascending; `[]` when `now <= since`.
 * `since` is the last check time, or go-live (`approved_at`) if the block was
 * never checked. A check exactly at a slot covers it; a slot exactly
 * `GRACE_MINUTES` before `now` is still in grace, so not missed.
 */
export function missedSlots(checkTimes: CheckTimes, since: Date, now: Date): Date[] {
  const cutoff = now.getTime() - GRACE_MINUTES * 60_000;
  // slotsBetween includes its upper bound; drop a slot at the cutoff to keep the rule strict.
  return slotsBetween(checkTimes, since, new Date(cutoff)).filter((slot) => slot.getTime() < cutoff);
}

/**
 * Whether the block is late (R33, ADR 0028): `missedSlots(...).length > 0`.
 * `since` is the last check time, or go-live (`approved_at`) if never checked.
 */
export function isLate(checkTimes: CheckTimes, since: Date, now: Date): boolean {
  return missedSlots(checkTimes, since, now).length > 0;
}

/** The first check slot strictly after `after`. Throws if `check_times` has no days or no times. */
export function nextSlot(checkTimes: CheckTimes, after: Date): Date {
  if (checkTimes.days.length === 0) throw new Error("nextSlot: check_times.days is empty, so there is no next slot.");
  if (checkTimes.times.length === 0) throw new Error("nextSlot: check_times.times is empty, so there is no next slot.");
  const next = slotsOnDates(checkTimes, sgtDate(after), NEXT_SLOT_SCAN_DAYS).find(
    (slot) => slot.getTime() > after.getTime(),
  );
  if (!next) throw new Error("nextSlot: no slot within a week; check_times.days must use ISO weekdays 1–7.");
  return next;
}

/**
 * The N in "no change for N days" (R35, ADR 0029): the number of Singapore
 * calendar dates `d` with `sgtDate(lastChangeAt) < d ≤ sgtDate(now)` whose ISO
 * weekday is in `checkDays`. Counted by date, not elapsed time; 0 when `now`
 * is on or before the date of `lastChangeAt`. `lastChangeAt` is the latest
 * item `since`, or go-live (`approved_at`) if no item has changed; the caller
 * computes it.
 */
export function quietDays(checkDays: number[], lastChangeAt: Date, now: Date): number {
  const days = new Set(checkDays);
  const start = sgtDate(lastChangeAt);
  // datesSpanned counts the change date itself; the quiet dates are the ones after it.
  const after = datesSpanned(lastChangeAt, now) - 1;
  let count = 0;
  for (let i = 1; i <= after; i++) {
    if (days.has(isoWeekday(addDays(start, i)))) count++;
  }
  return count;
}

/**
 * Whether the block is stuck (R35, ADR 0029): `stuck_after_days > 0` and
 * `quietDays(check_times.days, lastChangeAt, now) ≥ stuck_after_days`.
 * `stuck_after_days: 0` turns the check off. `lastChangeAt` is the latest
 * item `since`, or go-live (`approved_at`) if no item has changed; the caller
 * computes it.
 */
export function isStuck(
  block: { check_times: CheckTimes; stuck_after_days: number },
  lastChangeAt: Date,
  now: Date,
): boolean {
  if (block.stuck_after_days <= 0) return false;
  return quietDays(block.check_times.days, lastChangeAt, now) >= block.stuck_after_days;
}
