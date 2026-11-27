import { describe, it, expect, afterEach } from "vitest";
import { sgtDate } from "@/lib/sgt";

// sgtDate must give the Singapore calendar date (UTC+08:00) no matter what
// timezone the process runs in (ADR 0010). vitest.config.ts sets
// TZ=Asia/Singapore only as a safety net, so the last test below switches the
// process TZ at runtime to prove the result does not depend on it.

describe("sgtDate", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    // Assigning undefined would store the string "undefined", so delete instead.
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("schema: 16:00 UTC is midnight in Singapore, so the date is the next day", () => {
    expect(sgtDate(new Date("2026-11-15T16:00:00Z"))).toBe("2026-11-16");
  });

  it("schema: one second before Singapore midnight is still the same day", () => {
    expect(sgtDate(new Date("2026-11-15T15:59:59Z"))).toBe("2026-11-15");
  });

  it("schema: a +08:00 timestamp gives its own calendar date", () => {
    expect(sgtDate(new Date("2026-11-16T08:00:00+08:00"))).toBe("2026-11-16");
  });

  it("schema: rolls over from 31 Dec to 1 Jan of the next year at Singapore midnight", () => {
    expect(sgtDate(new Date("2026-12-31T15:59:59Z"))).toBe("2026-12-31");
    expect(sgtDate(new Date("2026-12-31T16:00:00Z"))).toBe("2027-01-01");
  });

  it("schema: zero-pads month and day", () => {
    expect(sgtDate(new Date("2027-01-04T09:00:00+08:00"))).toBe("2027-01-04");
  });

  it("schema: gives the same date whatever the process timezone is", () => {
    const cases: Array<[string, string]> = [
      ["2026-11-15T16:00:00Z", "2026-11-16"],
      ["2026-11-15T15:59:59Z", "2026-11-15"],
      ["2026-12-31T16:00:00Z", "2027-01-01"],
    ];
    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (local date is now the UTC date).
    expect(new Date("2026-11-15T16:00:00Z").getDate()).toBe(15);
    for (const tz of ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = tz;
      for (const [iso, expected] of cases) {
        expect(sgtDate(new Date(iso)), `${iso} with TZ=${tz}`).toBe(expected);
      }
    }
  });
});
