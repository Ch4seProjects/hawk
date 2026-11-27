import { describe, it, expect, afterEach } from "vitest";
import { missedSlots, isLate, GRACE_MINUTES } from "@/lib/schedule";
import type { CheckTimes } from "@/lib/schemas";
import { SIM_START } from "@/lib/state";

// Spec §8 R33, §10, plan milestone 3 batch C: a slot is missed when
// `since < slot` and `slot + 15 min < now` (strict, ADR 0028). `since` is the
// last check time, or go-live (`approved_at`) if the block was never checked.
// `isLate` = `missedSlots(...).length > 0`. All instants are built from explicit
// +08:00 strings; results are compared as ISO instants (ADR 0009, ADR 0016).

/** H-001's check times: Mon–Fri at 09:00, 13:00, 17:00 (spec §12). */
const h001 = (): CheckTimes => ({ days: [1, 2, 3, 4, 5], times: ["09:00", "13:00", "17:00"] });

/** SGT instant, e.g. at("2026-11-19", "13:15:01") → Thu 19 Nov 13:15:01 Singapore time. */
const at = (date: string, hms: string): Date =>
  new Date(`${date}T${hms.length === 5 ? `${hms}:00` : hms}+08:00`);
const iso = (d: Date): string => d.toISOString();
const isos = (ds: Date[]): string[] => ds.map(iso);

// Dates used below (Singapore): Mon 16, Tue 17, Wed 18, Thu 19, Fri 20, Sat 21, Mon 23 Nov 2026.
const MON = "2026-11-16";
const TUE = "2026-11-17";
const WED = "2026-11-18";
const THU = "2026-11-19";
const FRI = "2026-11-20";
const SAT = "2026-11-21";
const NEXT_MON = "2026-11-23";

type Case = { name: string; since: Date; now: Date; missed: Date[] };

/** Every case in this file, shared by the per-case tests and the isLate table. */
const cases = (): Case[] => [
  { name: "Thu 09:00 → Thu 13:15:00 (grace boundary)", since: at(THU, "09:00"), now: at(THU, "13:15:00"), missed: [] },
  { name: "Thu 09:00 → Thu 13:15:01", since: at(THU, "09:00"), now: at(THU, "13:15:01"), missed: [at(THU, "13:00")] },
  { name: "Thu 09:00 → Thu 13:30", since: at(THU, "09:00"), now: at(THU, "13:30"), missed: [at(THU, "13:00")] },
  { name: "Thu 09:00 → Thu 17:00", since: at(THU, "09:00"), now: at(THU, "17:00"), missed: [at(THU, "13:00")] },
  { name: "Thu 09:00 → Thu 17:15:00", since: at(THU, "09:00"), now: at(THU, "17:15:00"), missed: [at(THU, "13:00")] },
  {
    name: "Thu 09:00 → Thu 17:15:01",
    since: at(THU, "09:00"),
    now: at(THU, "17:15:01"),
    missed: [at(THU, "13:00"), at(THU, "17:00")],
  },
  { name: "Thu 13:00 → Thu 13:30 (check at the slot)", since: at(THU, "13:00"), now: at(THU, "13:30"), missed: [] },
  { name: "go-live Mon 12:00 → Mon 13:00", since: at(MON, "12:00"), now: at(MON, "13:00"), missed: [] },
  { name: "go-live SIM_START → Mon 09:20", since: new Date(SIM_START), now: at(MON, "09:20"), missed: [at(MON, "09:00")] },
  { name: "Fri 17:00 → Sat 12:00", since: at(FRI, "17:00"), now: at(SAT, "12:00"), missed: [] },
  { name: "Fri 17:00 → Mon 09:15:00", since: at(FRI, "17:00"), now: at(NEXT_MON, "09:15:00"), missed: [] },
  { name: "Fri 17:00 → Mon 09:16", since: at(FRI, "17:00"), now: at(NEXT_MON, "09:16"), missed: [at(NEXT_MON, "09:00")] },
  {
    name: "Tue 09:00 → Wed 09:30",
    since: at(TUE, "09:00"),
    now: at(WED, "09:30"),
    missed: [at(TUE, "13:00"), at(TUE, "17:00"), at(WED, "09:00")],
  },
  { name: "now equal to since", since: at(THU, "13:00"), now: at(THU, "13:00"), missed: [] },
  { name: "now before since", since: at(THU, "17:30"), now: at(THU, "09:00"), missed: [] },
];

describe("GRACE_MINUTES", () => {
  it("R33: the grace period after a slot is 15 minutes", () => {
    expect(GRACE_MINUTES).toBe(15);
  });
});

describe("missedSlots and isLate: grace boundary", () => {
  it("R33: since Thu 09:00, at Thu 13:15:00 exactly nothing is missed and Hawk is not late", () => {
    const since = at(THU, "09:00");
    const now = at(THU, "13:15:00");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });

  it("R33: since Thu 09:00, at Thu 13:15:01 Thu 13:00 is missed and Hawk is late", () => {
    const since = at(THU, "09:00");
    const now = at(THU, "13:15:01");
    expect(isos(missedSlots(h001(), since, now))).toEqual([iso(at(THU, "13:00"))]);
    expect(isLate(h001(), since, now)).toBe(true);
  });

  it("R33: since Thu 09:00, at Thu 13:30 Thu 13:00 is missed and Hawk is late", () => {
    const since = at(THU, "09:00");
    const now = at(THU, "13:30");
    expect(isos(missedSlots(h001(), since, now))).toEqual([iso(at(THU, "13:00"))]);
    expect(isLate(h001(), since, now)).toBe(true);
  });
});

describe("missedSlots: recorded at the next run", () => {
  it("R33: since Thu 09:00, the Thu 17:00 run finds Thu 13:00 missed but not 17:00 itself", () => {
    const got = missedSlots(h001(), at(THU, "09:00"), at(THU, "17:00"));
    expect(isos(got)).toEqual([iso(at(THU, "13:00"))]);
  });

  it("R33: since Thu 09:00, at Thu 17:15:00 only Thu 13:00 is missed (17:00 is still in grace)", () => {
    const got = missedSlots(h001(), at(THU, "09:00"), at(THU, "17:15:00"));
    expect(isos(got)).toEqual([iso(at(THU, "13:00"))]);
  });

  it("R33: since Thu 09:00, at Thu 17:15:01 Thu 13:00 and Thu 17:00 are missed, ascending", () => {
    const got = missedSlots(h001(), at(THU, "09:00"), at(THU, "17:15:01"));
    expect(isos(got)).toEqual([iso(at(THU, "13:00")), iso(at(THU, "17:00"))]);
  });
});

describe("missedSlots and isLate: since", () => {
  it("R33: a check exactly at a slot covers it (since Thu 13:00, at Thu 13:30 not late)", () => {
    const since = at(THU, "13:00");
    const now = at(THU, "13:30");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });

  it("R33: never checked, go-live Mon 12:00: at Mon 13:00 not late (Mon 09:00 before go-live never counts)", () => {
    const since = at(MON, "12:00");
    const now = at(MON, "13:00");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });

  it("R33: never checked, go-live at SIM_START (Mon 08:00): at Mon 09:20 Mon 09:00 is missed and Hawk is late", () => {
    const since = new Date(SIM_START);
    // Precondition: SIM_START is Mon 16 08:00 Singapore time.
    expect(iso(since)).toBe(iso(at(MON, "08:00")));
    const now = at(MON, "09:20");
    expect(isos(missedSlots(h001(), since, now))).toEqual([iso(at(MON, "09:00"))]);
    expect(isLate(h001(), since, now)).toBe(true);
  });

  it("R33: now equal to since gives no missed slots and not late", () => {
    const t = at(THU, "13:00");
    expect(missedSlots(h001(), t, t)).toEqual([]);
    expect(isLate(h001(), t, t)).toBe(false);
  });

  it("R33: now before since gives no missed slots and not late", () => {
    const since = at(THU, "17:30");
    const now = at(THU, "09:00");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });
});

describe("missedSlots and isLate: weekend and several misses", () => {
  it("R33: since Fri 17:00, at Sat 12:00 not late (no weekend slots)", () => {
    const since = at(FRI, "17:00");
    const now = at(SAT, "12:00");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });

  it("R33: since Fri 17:00, at Mon 09:15:00 exactly not late", () => {
    const since = at(FRI, "17:00");
    const now = at(NEXT_MON, "09:15:00");
    expect(missedSlots(h001(), since, now)).toEqual([]);
    expect(isLate(h001(), since, now)).toBe(false);
  });

  it("R33: since Fri 17:00, at Mon 09:16 only Mon 09:00 is missed (no weekend slots)", () => {
    const since = at(FRI, "17:00");
    const now = at(NEXT_MON, "09:16");
    expect(isos(missedSlots(h001(), since, now))).toEqual([iso(at(NEXT_MON, "09:00"))]);
    expect(isLate(h001(), since, now)).toBe(true);
  });

  it("R33: since Tue 09:00, at Wed 09:30 Tue 13:00, Tue 17:00 and Wed 09:00 are missed, ascending", () => {
    const got = missedSlots(h001(), at(TUE, "09:00"), at(WED, "09:30"));
    expect(isos(got)).toEqual([iso(at(TUE, "13:00")), iso(at(TUE, "17:00")), iso(at(WED, "09:00"))]);
  });
});

describe("isLate matches missedSlots", () => {
  it("R33: isLate equals missedSlots(...).length > 0 for every case in this file", () => {
    for (const c of cases()) {
      const missed = missedSlots(h001(), c.since, c.now);
      expect(isos(missed), `missedSlots: ${c.name}`).toEqual(isos(c.missed));
      expect(isLate(h001(), c.since, c.now), `isLate: ${c.name}`).toBe(missed.length > 0);
      expect(isLate(h001(), c.since, c.now), `isLate expected: ${c.name}`).toBe(c.missed.length > 0);
    }
  });
});

describe("late detection timezone independence", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    // Assigning undefined would store the string "undefined", so delete instead.
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("R33: isLate and missedSlots give the same results with process TZ set to UTC and America/Los_Angeles", () => {
    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (16:00Z is still the 15th locally in UTC).
    expect(new Date("2026-11-15T16:00:00Z").getDate()).toBe(15);

    for (const tz of ["UTC", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      if (tz === "America/Los_Angeles") {
        // Precondition: LA local hour of 2026-11-16T00:00Z is 16 (UTC-8), the previous day.
        expect(new Date("2026-11-16T00:00:00Z").getHours()).toBe(16);
      }
      // Late case: grace boundary on Thu 13:00.
      expect(isLate(h001(), at(THU, "09:00"), at(THU, "13:15:00")), `not late at 13:15:00, TZ=${tz}`).toBe(false);
      expect(isLate(h001(), at(THU, "09:00"), at(THU, "13:15:01")), `late at 13:15:01, TZ=${tz}`).toBe(true);
      // Missed case: several misses across a day boundary (Tue 17:00 SGT is Tue 09:00Z, Tue 01:00 LA).
      expect(isos(missedSlots(h001(), at(TUE, "09:00"), at(WED, "09:30"))), `missed, TZ=${tz}`).toEqual([
        iso(at(TUE, "13:00")),
        iso(at(TUE, "17:00")),
        iso(at(WED, "09:00")),
      ]);
    }
  });
});
