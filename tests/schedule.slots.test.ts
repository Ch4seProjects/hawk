import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { slotsBetween, nextSlot } from "@/lib/schedule";
import { AnswerKeySchema, BlockSchema, type CheckTimes } from "@/lib/schemas";
import { SIM_START } from "@/lib/state";

// Spec §10, plan milestone 3 batch B: check slots from `check_times` in
// Singapore time (ADR 0010), weekends skipped by `days`. `slotsBetween` returns
// slots with from < slot <= to, ascending (ADR 0028). `nextSlot` is the first
// slot strictly after `after`. All instants are built from explicit +08:00
// strings; results are compared as ISO instants (ADR 0009, ADR 0016).

const ROOT = path.resolve(__dirname, "..");
const readJson = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

/** H-001's check times: Mon–Fri at 09:00, 13:00, 17:00 (spec §12). */
const h001 = (): CheckTimes => ({ days: [1, 2, 3, 4, 5], times: ["09:00", "13:00", "17:00"] });
const checkTimes = (days: number[], times: string[]): CheckTimes => ({ days: [...days], times: [...times] });

/** SGT instant, e.g. at("2026-11-16", "09:00") → Mon 16 Nov 09:00 Singapore time. */
const at = (date: string, hms: string): Date =>
  new Date(`${date}T${hms.length === 5 ? `${hms}:00` : hms}+08:00`);
const iso = (d: Date): string => d.toISOString();
const isos = (ds: Date[]): string[] => ds.map(iso);
const expectedIsos = (sgtStrings: string[]): string[] => sgtStrings.map((s) => new Date(s).toISOString());

const answerKeySlots = (): string[] =>
  AnswerKeySchema.parse(readJson("docs", "answer-key.json")).slots.map((s) => s.at);

describe("slotsBetween", () => {
  it("schedule: H-001 seed check_times are Mon–Fri at 09:00, 13:00, 17:00 (precondition for these tests)", () => {
    const block = BlockSchema.parse(readJson("data", "seed", "blocks", "H-001.v1.json"));
    expect(block.check_times).toEqual(h001());
  });

  it("schedule: Mon 16 08:00 to Mon 23 13:00 gives exactly the 17 answer-key slot times", () => {
    const key = answerKeySlots();
    expect(key).toHaveLength(17);
    const got = slotsBetween(h001(), at("2026-11-16", "08:00"), at("2026-11-23", "13:00"));
    expect(isos(got)).toEqual(expectedIsos(key));
  });

  it("schedule: excludes `from` and includes `to` (Mon 09:00 to Mon 13:00 gives only Mon 13:00)", () => {
    const got = slotsBetween(h001(), at("2026-11-16", "09:00"), at("2026-11-16", "13:00"));
    expect(isos(got)).toEqual([iso(at("2026-11-16", "13:00"))]);
  });

  it("schedule: a slot exactly at `to` is included (Mon 08:59 to Mon 09:00 gives Mon 09:00)", () => {
    const got = slotsBetween(h001(), at("2026-11-16", "08:59"), at("2026-11-16", "09:00"));
    expect(isos(got)).toEqual([iso(at("2026-11-16", "09:00"))]);
  });

  it("schedule: `from` equal to `to` gives no slots, even when both sit on a slot", () => {
    expect(slotsBetween(h001(), at("2026-11-16", "09:00"), at("2026-11-16", "09:00"))).toEqual([]);
  });

  it("schedule: `from` after `to` gives no slots", () => {
    expect(slotsBetween(h001(), at("2026-11-23", "13:00"), at("2026-11-16", "08:00"))).toEqual([]);
  });

  it("schedule: Fri 20 17:00 to Mon 23 13:00 skips the weekend and gives Mon 09:00 and Mon 13:00", () => {
    const got = slotsBetween(h001(), at("2026-11-20", "17:00"), at("2026-11-23", "13:00"));
    expect(isos(got)).toEqual([iso(at("2026-11-23", "09:00")), iso(at("2026-11-23", "13:00"))]);
  });

  it("schedule: a whole weekend (Sat 21 00:00 to Sun 22 23:59) gives no slots for Mon–Fri check days", () => {
    expect(slotsBetween(h001(), at("2026-11-21", "00:00"), at("2026-11-22", "23:59"))).toEqual([]);
  });

  it("schedule: unsorted days and times give the same ascending output as sorted ones", () => {
    const from = at("2026-11-16", "08:00");
    const to = at("2026-11-23", "13:00");
    const unsorted = slotsBetween(checkTimes([5, 1, 3, 2, 4], ["17:00", "09:00", "13:00"]), from, to);
    const sorted = slotsBetween(h001(), from, to);
    expect(isos(unsorted)).toEqual(isos(sorted));
    expect(isos(unsorted)).toEqual(expectedIsos(answerKeySlots()));
  });

  it("schedule: check days [6, 7] give Saturday and Sunday slots only", () => {
    const got = slotsBetween(checkTimes([6, 7], ["09:00"]), at("2026-11-16", "00:00"), at("2026-11-23", "23:59"));
    expect(isos(got)).toEqual([iso(at("2026-11-21", "09:00")), iso(at("2026-11-22", "09:00"))]);
  });

  it("schedule: crosses a month boundary (Mon 30 Nov, Tue 1 Dec, Wed 2 Dec at 09:00)", () => {
    const got = slotsBetween(
      checkTimes([1, 2, 3, 4, 5], ["09:00"]),
      at("2026-11-30", "00:00"),
      at("2026-12-02", "10:00"),
    );
    expect(isos(got)).toEqual([
      iso(at("2026-11-30", "09:00")),
      iso(at("2026-12-01", "09:00")),
      iso(at("2026-12-02", "09:00")),
    ]);
  });
});

describe("nextSlot", () => {
  it("schedule: from SIM_START (Mon 16 08:00) the next slot is Mon 16 09:00", () => {
    expect(iso(nextSlot(h001(), new Date(SIM_START)))).toBe(iso(at("2026-11-16", "09:00")));
  });

  it("schedule: from exactly a slot (Mon 09:00) the next slot is the following one (Mon 13:00)", () => {
    expect(iso(nextSlot(h001(), at("2026-11-16", "09:00")))).toBe(iso(at("2026-11-16", "13:00")));
  });

  it("schedule: from Tue 13:00 the next slot is Tue 17:00", () => {
    expect(iso(nextSlot(h001(), at("2026-11-17", "13:00")))).toBe(iso(at("2026-11-17", "17:00")));
  });

  it("schedule: from one second after Tue 13:00 the next slot is Tue 17:00", () => {
    expect(iso(nextSlot(h001(), at("2026-11-17", "13:00:01")))).toBe(iso(at("2026-11-17", "17:00")));
  });

  it("schedule: from Fri 20 17:00 the next slot skips the weekend to Mon 23 09:00", () => {
    expect(iso(nextSlot(h001(), at("2026-11-20", "17:00")))).toBe(iso(at("2026-11-23", "09:00")));
  });

  it("schedule: from Sat 21 12:00 the next slot is Mon 23 09:00", () => {
    expect(iso(nextSlot(h001(), at("2026-11-21", "12:00")))).toBe(iso(at("2026-11-23", "09:00")));
  });

  it("schedule: throws when check_times has no days", () => {
    expect(() => nextSlot(checkTimes([], ["09:00"]), at("2026-11-16", "08:00"))).toThrow();
  });

  it("schedule: throws when check_times has no times", () => {
    expect(() => nextSlot(checkTimes([1, 2, 3, 4, 5], []), at("2026-11-16", "08:00"))).toThrow();
  });
});

describe("schedule timezone independence", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    // Assigning undefined would store the string "undefined", so delete instead.
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("schedule: slotsBetween and nextSlot give the same instants with process TZ set to UTC and America/Los_Angeles", () => {
    const expected17 = expectedIsos(answerKeySlots());
    const expectedNext = iso(at("2026-11-23", "09:00"));

    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (16:00Z is still the 15th locally in UTC).
    expect(new Date("2026-11-15T16:00:00Z").getDate()).toBe(15);

    for (const tz of ["UTC", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      if (tz === "America/Los_Angeles") {
        // Precondition: LA local hour of 2026-11-16T00:00Z is 16 (UTC-8), the previous day.
        expect(new Date("2026-11-16T00:00:00Z").getHours()).toBe(16);
      }
      const got = slotsBetween(h001(), at("2026-11-16", "08:00"), at("2026-11-23", "13:00"));
      expect(isos(got), `17 slots with TZ=${tz}`).toEqual(expected17);
      expect(iso(nextSlot(h001(), at("2026-11-20", "17:00"))), `nextSlot with TZ=${tz}`).toBe(expectedNext);
    }
  });
});
