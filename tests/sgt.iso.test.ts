import { afterEach, describe, expect, it } from "vitest";
import { SgtTimestamp } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// toSgtIso formats an instant as ISO 8601 in Singapore time with a fixed
// +08:00 offset, to the second (ADR 0010, ADR 0028). It is what writeClock
// stores, so it must never depend on the process timezone.

describe("toSgtIso", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    // Assigning undefined would store the string "undefined", so delete instead.
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("schema: 16:00 UTC is midnight the next day in Singapore", () => {
    expect(toSgtIso(new Date("2026-11-15T16:00:00Z"))).toBe("2026-11-16T00:00:00+08:00");
  });

  it("schema: a +08:00 instant formats back to the same string", () => {
    expect(toSgtIso(new Date("2026-11-16T08:00:00+08:00"))).toBe("2026-11-16T08:00:00+08:00");
  });

  it("schema: keeps seconds", () => {
    expect(toSgtIso(new Date("2026-11-19T13:15:05+08:00"))).toBe("2026-11-19T13:15:05+08:00");
  });

  it("schema: drops milliseconds without rounding up", () => {
    expect(toSgtIso(new Date("2026-11-19T13:15:05.789+08:00"))).toBe(
      "2026-11-19T13:15:05+08:00",
    );
  });

  it("schema: rolls over to 1 Jan of the next year at Singapore midnight", () => {
    expect(toSgtIso(new Date("2026-12-31T15:59:59Z"))).toBe("2026-12-31T23:59:59+08:00");
    expect(toSgtIso(new Date("2026-12-31T16:00:00Z"))).toBe("2027-01-01T00:00:00+08:00");
  });

  it("schema: the result parses with SgtTimestamp", () => {
    for (const iso of [
      "2026-11-15T16:00:00Z",
      "2026-11-19T05:30:00Z",
      "2026-11-19T13:15:05.789+08:00",
    ]) {
      expect(SgtTimestamp.safeParse(toSgtIso(new Date(iso))).success, iso).toBe(true);
    }
  });

  it("schema: the result is the same instant as the input, to the second", () => {
    const input = new Date("2026-11-20T09:00:00Z");
    expect(new Date(toSgtIso(input)).getTime()).toBe(input.getTime());
  });

  it("schema: gives the same string whatever the process timezone is", () => {
    const cases: Array<[string, string]> = [
      ["2026-11-15T16:00:00Z", "2026-11-16T00:00:00+08:00"],
      ["2026-11-15T15:59:59Z", "2026-11-15T23:59:59+08:00"],
      ["2026-11-16T08:00:00+08:00", "2026-11-16T08:00:00+08:00"],
      ["2026-12-31T16:00:00Z", "2027-01-01T00:00:00+08:00"],
    ];
    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (local hour is now the UTC hour).
    expect(new Date("2026-11-15T16:00:00Z").getHours()).toBe(16);
    for (const tz of ["UTC", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      for (const [iso, expected] of cases) {
        expect(toSgtIso(new Date(iso)), `${iso} with TZ=${tz}`).toBe(expected);
      }
    }
  });

  it("schema: throws on an invalid Date", () => {
    // Guard: a missing export would also throw (TypeError) and pass falsely.
    expect(typeof toSgtIso).toBe("function");
    expect(() => toSgtIso(new Date("nope"))).toThrow();
  });
});
