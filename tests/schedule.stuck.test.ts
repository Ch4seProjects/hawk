import { describe, it, expect, afterEach } from "vitest";
import { quietDays, isStuck } from "@/lib/schedule";
import type { CheckTimes } from "@/lib/schemas";
import { SIM_START } from "@/lib/state";

// Spec §8 R35, ADR 0029, plan milestone 3 batch D: `quietDays` counts the
// Singapore calendar dates strictly after the date of `lastChangeAt`, up to and
// including the date of `now`, whose ISO weekday is in `checkDays`. Counted by
// date, not elapsed time. `isStuck` = `stuck_after_days > 0 && quietDays ≥
// stuck_after_days` (`0` turns the check off). All instants are built from
// explicit +08:00 strings (ADR 0009, ADR 0010, ADR 0016).

/** H-001's check days: Mon–Fri (spec §12). */
const weekdays = (): number[] => [1, 2, 3, 4, 5];
/** Every day of the week, Mon–Sun. */
const everyDay = (): number[] => [1, 2, 3, 4, 5, 6, 7];

/** H-001's check times: Mon–Fri at 09:00, 13:00, 17:00 (spec §12). */
const h001Times = (): CheckTimes => ({ days: weekdays(), times: ["09:00", "13:00", "17:00"] });

/** The block fields `isStuck` reads, H-001 by default (`stuck_after_days: 2`). */
const block = (
  over: Partial<{ check_times: CheckTimes; stuck_after_days: number }> = {},
): { check_times: CheckTimes; stuck_after_days: number } => ({
  check_times: h001Times(),
  stuck_after_days: 2,
  ...over,
});

/** SGT instant, e.g. at("2026-11-19", "09:00") → Thu 19 Nov 09:00 Singapore time. */
const at = (date: string, hms: string): Date =>
  new Date(`${date}T${hms.length === 5 ? `${hms}:00` : hms}+08:00`);

// Dates used below (Singapore): Mon 16 … Sun 22, Mon 23, Tue 24 Nov 2026,
// plus Wed 2 Dec 2026.
const MON = "2026-11-16";
const TUE = "2026-11-17";
const WED = "2026-11-18";
const THU = "2026-11-19";
const FRI = "2026-11-20";
const SUN = "2026-11-22";
const NEXT_MON = "2026-11-23";
const NEXT_TUE = "2026-11-24";
const DEC_WED = "2026-12-02";

describe("quietDays and isStuck: demo week, last change Tue 17 13:00", () => {
  const last = () => at(TUE, "13:00");

  it("R35: at Wed 18 09:00 there is 1 quiet day and H-001 is not stuck", () => {
    expect(quietDays(weekdays(), last(), at(WED, "09:00"))).toBe(1);
    expect(isStuck(block(), last(), at(WED, "09:00"))).toBe(false);
  });

  it("R35: at Wed 18 17:00 there is still 1 quiet day (counted by date, not hours) and not stuck", () => {
    expect(quietDays(weekdays(), last(), at(WED, "17:00"))).toBe(1);
    expect(isStuck(block(), last(), at(WED, "17:00"))).toBe(false);
  });

  it("R35: at Thu 19 09:00 there are 2 quiet days and H-001 is stuck, though only 44 hours have passed", () => {
    expect(quietDays(weekdays(), last(), at(THU, "09:00"))).toBe(2);
    expect(isStuck(block(), last(), at(THU, "09:00"))).toBe(true);
  });

  it("R35: at Thu 19 17:00 there are 2 quiet days and H-001 is stuck", () => {
    expect(quietDays(weekdays(), last(), at(THU, "17:00"))).toBe(2);
    expect(isStuck(block(), last(), at(THU, "17:00"))).toBe(true);
  });

  it("R35: at Fri 20 09:00 there are 3 quiet days and H-001 is stuck", () => {
    expect(quietDays(weekdays(), last(), at(FRI, "09:00"))).toBe(3);
    expect(isStuck(block(), last(), at(FRI, "09:00"))).toBe(true);
  });
});

describe("quietDays and isStuck: weekend, last change Fri 20 17:00", () => {
  const last = () => at(FRI, "17:00");

  it("R35: at Mon 23 09:00 there is 1 quiet day (Sat and Sun are not check days) and not stuck", () => {
    expect(quietDays(weekdays(), last(), at(NEXT_MON, "09:00"))).toBe(1);
    expect(isStuck(block(), last(), at(NEXT_MON, "09:00"))).toBe(false);
  });

  it("R35: at Tue 24 09:00 there are 2 quiet days and H-001 is stuck", () => {
    expect(quietDays(weekdays(), last(), at(NEXT_TUE, "09:00"))).toBe(2);
    expect(isStuck(block(), last(), at(NEXT_TUE, "09:00"))).toBe(true);
  });

  it("R35: with check days Mon–Sun, at Sun 22 09:00 Sat and Sun both count (2 quiet days)", () => {
    expect(quietDays(everyDay(), last(), at(SUN, "09:00"))).toBe(2);
    const sevenDay = block({ check_times: { days: everyDay(), times: ["09:00"] } });
    expect(isStuck(sevenDay, last(), at(SUN, "09:00"))).toBe(true);
  });
});

describe("quietDays and isStuck: same day and reversed order", () => {
  it("R35: a change earlier the same day gives 0 quiet days (Tue 09:00 → Tue 17:00)", () => {
    expect(quietDays(weekdays(), at(TUE, "09:00"), at(TUE, "17:00"))).toBe(0);
    expect(isStuck(block(), at(TUE, "09:00"), at(TUE, "17:00"))).toBe(false);
  });

  it("R35: a change at the same instant as now gives 0 quiet days", () => {
    expect(quietDays(weekdays(), at(FRI, "13:00"), at(FRI, "13:00"))).toBe(0);
    expect(isStuck(block(), at(FRI, "13:00"), at(FRI, "13:00"))).toBe(false);
  });

  it("R35: now before lastChangeAt gives 0 quiet days and not stuck", () => {
    expect(quietDays(weekdays(), at(FRI, "09:00"), at(TUE, "09:00"))).toBe(0);
    expect(isStuck(block(), at(FRI, "09:00"), at(TUE, "09:00"))).toBe(false);
    expect(isStuck(block({ stuck_after_days: 1 }), at(FRI, "09:00"), at(TUE, "09:00"))).toBe(false);
  });
});

describe("quietDays: Singapore midnight", () => {
  it("R35: a change at Tue 23:59:59 SGT gives 2 quiet days at Thu 00:00:00 SGT (Wed and Thu)", () => {
    expect(quietDays(weekdays(), at(TUE, "23:59:59"), at(THU, "00:00:00"))).toBe(2);
  });

  it("R35: a change at Wed 00:00:00 SGT gives 1 quiet day at Thu 00:00:00 SGT (Thu only)", () => {
    expect(quietDays(weekdays(), at(WED, "00:00:00"), at(THU, "00:00:00"))).toBe(1);
  });

  it("R35: a change given in UTC as 2026-11-17T16:00:00Z is Wed 00:00 in Singapore and counts as Wednesday", () => {
    const last = new Date("2026-11-17T16:00:00Z");
    // Precondition: the same instant as Wed 18 00:00:00 SGT (it is still Tue 17 in UTC).
    expect(last.toISOString()).toBe(at(WED, "00:00:00").toISOString());
    expect(quietDays(weekdays(), last, at(THU, "00:00:00"))).toBe(1);
    expect(quietDays(weekdays(), last, at(WED, "17:00"))).toBe(0);
  });
});

describe("isStuck: stuck_after_days", () => {
  it("R35: stuck_after_days 0 turns the check off: never stuck, even after 10 quiet days", () => {
    const last = at(TUE, "13:00");
    const now = at(DEC_WED, "09:00");
    // Precondition: Wed 18 Nov → Wed 2 Dec is 11 weekdays, so at least 10 quiet days.
    expect(quietDays(weekdays(), last, now)).toBeGreaterThanOrEqual(10);
    expect(isStuck(block({ stuck_after_days: 0 }), last, now)).toBe(false);
  });

  it("R35: stuck_after_days 0 is not stuck on the same day either", () => {
    expect(isStuck(block({ stuck_after_days: 0 }), at(TUE, "09:00"), at(TUE, "17:00"))).toBe(false);
  });

  it("R35: stuck_after_days 1 is not stuck on the day of the change and stuck on the next check day", () => {
    const one = block({ stuck_after_days: 1 });
    expect(isStuck(one, at(TUE, "13:00"), at(TUE, "17:00"))).toBe(false);
    expect(isStuck(one, at(TUE, "13:00"), at(WED, "09:00"))).toBe(true);
  });

  it("R35: stuck_after_days 1 after a Friday change is not stuck over the weekend and stuck on Monday", () => {
    const one = block({ stuck_after_days: 1 });
    expect(isStuck(one, at(FRI, "17:00"), at(SUN, "12:00"))).toBe(false);
    expect(isStuck(one, at(FRI, "17:00"), at(NEXT_MON, "09:00"))).toBe(true);
  });

  it("R35: isStuck reads the block's own check_times.days, not a fixed Mon–Fri", () => {
    const sevenDay = block({ check_times: { days: everyDay(), times: ["09:00"] }, stuck_after_days: 1 });
    // Fri 17:00 → Sun 09:00: with Mon–Fri days no quiet day; with Mon–Sun, Sat and Sun count.
    expect(isStuck(block({ stuck_after_days: 1 }), at(FRI, "17:00"), at(SUN, "09:00"))).toBe(false);
    expect(isStuck(sevenDay, at(FRI, "17:00"), at(SUN, "09:00"))).toBe(true);
  });
});

describe("quietDays and isStuck: go-live as the start", () => {
  it("R35: never changed, go-live at SIM_START (Mon 16 08:00): at Wed 18 09:00 there are 2 quiet days and stuck", () => {
    const goLive = new Date(SIM_START);
    // Precondition: SIM_START is Mon 16 08:00 Singapore time.
    expect(goLive.toISOString()).toBe(at(MON, "08:00").toISOString());
    expect(quietDays(weekdays(), goLive, at(WED, "09:00"))).toBe(2);
    expect(isStuck(block(), goLive, at(WED, "09:00"))).toBe(true);
  });
});

describe("stuck detection timezone independence", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    // Assigning undefined would store the string "undefined", so delete instead.
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("R35: quietDays and isStuck give the same results with process TZ set to UTC and America/Los_Angeles", () => {
    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (16:00Z is still the 15th locally in UTC).
    expect(new Date("2026-11-15T16:00:00Z").getDate()).toBe(15);

    for (const tz of ["UTC", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      if (tz === "America/Los_Angeles") {
        // Precondition: LA local hour of 2026-11-16T00:00Z is 16 (UTC-8), the previous day.
        expect(new Date("2026-11-16T00:00:00Z").getHours()).toBe(16);
      }
      // Midnight case: Tue 23:59:59 SGT is Tue 15:59:59Z and Tue 07:59:59 LA; Wed 00:00 SGT is still Tue in both.
      expect(quietDays(weekdays(), at(TUE, "23:59:59"), at(THU, "00:00:00")), `Tue 23:59:59, TZ=${tz}`).toBe(2);
      expect(quietDays(weekdays(), at(WED, "00:00:00"), at(THU, "00:00:00")), `Wed 00:00:00, TZ=${tz}`).toBe(1);
      // Demo case: Tue 17 13:00 → Thu 19 09:00 (Thu 01:00Z, Wed 17:00 LA) is 2 quiet days, stuck.
      expect(quietDays(weekdays(), at(TUE, "13:00"), at(THU, "09:00")), `Thu 09:00, TZ=${tz}`).toBe(2);
      expect(isStuck(block(), at(TUE, "13:00"), at(THU, "09:00")), `stuck Thu 09:00, TZ=${tz}`).toBe(true);
      // Weekend case: Fri 20 17:00 → Mon 23 09:00 (Mon 01:00Z, Sun 17:00 LA) is 1 quiet day, not stuck.
      expect(quietDays(weekdays(), at(FRI, "17:00"), at(NEXT_MON, "09:00")), `Mon 09:00, TZ=${tz}`).toBe(1);
      expect(isStuck(block(), at(FRI, "17:00"), at(NEXT_MON, "09:00")), `not stuck Mon 09:00, TZ=${tz}`).toBe(false);
    }
  });
});
