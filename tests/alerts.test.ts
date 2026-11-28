import { afterEach, describe, it, expect } from "vitest";
import { alertText, type AlertEvent } from "@/lib/alerts";

// Plan milestone 5 batch D (ADR 0033 decision 9, spec §8 R37): every alert
// uses a fixed template: what changed, item, old → new value, exact quote,
// author, time, proof link, block version. Times are formatted in
// Asia/Singapore no matter the process timezone (ADR 0010); `not_recorded`
// shows as "not recorded" (R34). Spec example:
//   iPhone app: in_review → claimed. "Both apps are done!" (Kim Lee, Tue 17 Nov 11:30).
//   Proof: /threads/T-101#M06. Block v1.

// --- Small local factories, fresh per call ---------------------------------

type ChangeEvent = Extract<AlertEvent, { type: "value_changed" | "claim_without_proof" }>;

/** The spec R37 example event: M06, Kim's "Both apps are done!" on the iPhone. */
const m06Claim = (overrides: Partial<ChangeEvent> = {}): AlertEvent =>
  ({
    type: "claim_without_proof",
    itemLabel: "iPhone app",
    from: "in_review",
    to: "claimed",
    quote: "Both apps are done!",
    authorName: "Kim Lee",
    timestamp: "2026-11-17T11:30:00+08:00",
    link: "/threads/T-101#M06",
    version: 1,
    ...overrides,
  }) as AlertEvent;

/** M02: the first iPhone value, from not_recorded. */
const m02Change = (overrides: Partial<ChangeEvent> = {}): AlertEvent =>
  ({
    type: "value_changed",
    itemLabel: "iPhone app",
    from: "not_recorded",
    to: "in_review",
    quote: "iOS build 1.4.0 submitted to App Store review.",
    authorName: "Kim Lee",
    timestamp: "2026-11-16T10:02:00+08:00",
    link: "/threads/T-101#M02",
    version: 1,
    ...overrides,
  }) as AlertEvent;

/** Index of `part` in `text`; fails the test if it is missing. */
const indexOf = (text: string, part: string): number => {
  expect(text).toContain(part);
  return text.indexOf(part);
};

// --- TZ guard (same pattern as tests/sgt.test.ts) ---------------------------

const originalTz = process.env.TZ;

afterEach(() => {
  // Assigning undefined would store the string "undefined", so delete instead.
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const OTHER_TIMEZONES = ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"];

// ---------------------------------------------------------------------------

describe("alertText: claim_without_proof (spec R37 example)", () => {
  it("R37: names the item label, then old → new with the → arrow", () => {
    const text = alertText(m06Claim());
    expect(indexOf(text, "iPhone app")).toBeLessThan(indexOf(text, "in_review → claimed"));
  });

  it("R37: includes the exact quote in double quotes", () => {
    expect(alertText(m06Claim())).toContain('"Both apps are done!"');
  });

  it("R37: names the author by name and the message time in Singapore (Tue 17 Nov 11:30)", () => {
    const text = alertText(m06Claim());
    expect(text).toContain("Kim Lee");
    expect(text).toContain("Tue 17 Nov 11:30");
  });

  it("R37: includes the proof link and the block version", () => {
    const text = alertText(m06Claim());
    expect(text).toContain("/threads/T-101#M06");
    expect(text).toContain("Block v1");
  });

  it("R37: keeps the spec order: item, old → new, quote, author, time, link, version", () => {
    const text = alertText(m06Claim());
    const order = [
      "iPhone app",
      "in_review → claimed",
      '"Both apps are done!"',
      "Kim Lee",
      "Tue 17 Nov 11:30",
      "/threads/T-101#M06",
      "Block v1",
    ].map((part) => indexOf(text, part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("R37: uses the given version, label, quote, author and link, not fixed text (v2, Android)", () => {
    const text = alertText(
      m06Claim({
        itemLabel: "Android app",
        from: "link_only",
        quote: "Both apps are done!",
        authorName: "u_kim",
        link: "/threads/T-101#M06",
        version: 2,
      }),
    );
    expect(text).toContain("Android app");
    expect(text).toContain("link_only → claimed");
    expect(text).toContain("u_kim");
    expect(text).toContain("Block v2");
    expect(text).not.toContain("Block v1");
    expect(text).not.toContain("iPhone app");
  });
});

describe("alertText: value_changed", () => {
  it('R37: R34: shows not_recorded as "not recorded" in old → new', () => {
    const text = alertText(m02Change());
    expect(text).toContain("not recorded → in_review");
    expect(text).not.toContain("not_recorded");
  });

  it("R37: includes item label, quote in double quotes, author, Singapore time, link and version", () => {
    const text = alertText(m02Change());
    expect(text).toContain("iPhone app");
    expect(text).toContain('"iOS build 1.4.0 submitted to App Store review."');
    expect(text).toContain("Kim Lee");
    expect(text).toContain("Mon 16 Nov 10:02");
    expect(text).toContain("/threads/T-101#M02");
    expect(text).toContain("Block v1");
  });

  it("R37: an early-morning Singapore time keeps its Singapore date (07:30 SGT is 23:30 UTC the day before)", () => {
    const text = alertText(m02Change({ timestamp: "2026-11-17T07:30:00+08:00" }));
    expect(text).toContain("Tue 17 Nov 07:30");
    expect(text).not.toContain("Mon 16 Nov");
  });

  it("R37: an access_ready → confirmed change by Maya names her and the new value", () => {
    const text = alertText(
      m02Change({
        itemLabel: "Android app",
        from: "access_ready",
        to: "confirmed",
        quote: "I'm in on Android, it works.",
        authorName: "Maya Tan",
        timestamp: "2026-11-20T15:45:00+08:00",
        link: "/threads/T-102#M09",
        version: 2,
      }),
    );
    expect(text).toContain("Android app");
    expect(text).toContain("access_ready → confirmed");
    expect(text).toContain(`"I'm in on Android, it works."`);
    expect(text).toContain("Maya Tan");
    expect(text).toContain("Fri 20 Nov 15:45");
    expect(text).toContain("/threads/T-102#M09");
    expect(text).toContain("Block v2");
  });
});

describe("alertText: source_blocked", () => {
  it("R37: names the blocked thread, the reason forbidden and the block version", () => {
    const text = alertText({ type: "source_blocked", thread_id: "T-103", reason: "forbidden", version: 1 });
    expect(text).toContain("T-103");
    expect(text).toMatch(/forbidden/i);
    expect(text).toContain("Block v1");
  });

  it("R37: names a source that is not in the chat and says it was not found", () => {
    const text = alertText({
      type: "source_blocked",
      thread_id: "mobile release",
      reason: "not_found",
      version: 2,
    });
    expect(text).toContain("mobile release");
    expect(text).toMatch(/not[ _]found/i);
    expect(text).toContain("Block v2");
  });
});

describe("alertText: check_missed", () => {
  it("R37: names the missed slot in Singapore time (Thu 19 Nov 13:00) and the block version", () => {
    const text = alertText({ type: "check_missed", slot: "2026-11-19T13:00:00+08:00", version: 2 });
    expect(text).toContain("Thu 19 Nov 13:00");
    expect(text).toContain("Block v2");
  });

  it("R37: a 09:00 slot is shown at 09:00 on its own Singapore date (01:00 UTC)", () => {
    const text = alertText({ type: "check_missed", slot: "2026-11-23T09:00:00+08:00", version: 1 });
    expect(text).toContain("Mon 23 Nov 09:00");
  });
});

describe("alertText: done", () => {
  it("R37: says the block is done and names the block version", () => {
    const text = alertText({ type: "done", version: 2 });
    expect(text).toMatch(/done/i);
    expect(text).toContain("Block v2");
  });
});

describe("alertText: expired", () => {
  it("R37: names the expiry date and the block version", () => {
    const text = alertText({ type: "expired", expires_on: "2026-12-18", version: 1 });
    expect(text).toContain("2026-12-18");
    expect(text).toContain("Block v1");
  });
});

describe("alertText: every type", () => {
  const events = (): AlertEvent[] => [
    m02Change(),
    m06Claim(),
    { type: "source_blocked", thread_id: "T-103", reason: "forbidden", version: 1 },
    { type: "check_missed", slot: "2026-11-19T13:00:00+08:00", version: 2 },
    { type: "done", version: 2 },
    { type: "expired", expires_on: "2026-12-18", version: 1 },
  ];

  it("R37: returns non-empty text for each of the six alert types", () => {
    for (const event of events()) {
      expect(alertText(event).length, event.type).toBeGreaterThan(0);
    }
  });

  it("R37: is fixed: the same event gives the same text every call", () => {
    for (const event of events()) {
      expect(alertText(event), event.type).toBe(alertText(event));
    }
  });

  it("R37: times do not depend on the process timezone (ADR 0010)", () => {
    const baseline = events().map((event) => alertText(event));
    expect(baseline[1]).toContain("Tue 17 Nov 11:30");
    expect(baseline[3]).toContain("Thu 19 Nov 13:00");
    for (const tz of OTHER_TIMEZONES) {
      process.env.TZ = tz;
      expect(
        events().map((event) => alertText(event)),
        `TZ=${tz}`,
      ).toEqual(baseline);
    }
  });

  it("R37: the early-morning boundary holds under TZ=UTC (07:30 SGT stays Tue 17 Nov)", () => {
    process.env.TZ = "UTC";
    // Precondition: the runtime switch took effect (local date is the UTC date).
    expect(new Date("2026-11-17T07:30:00+08:00").getDate()).toBe(16);
    expect(alertText(m02Change({ timestamp: "2026-11-17T07:30:00+08:00" }))).toContain(
      "Tue 17 Nov 07:30",
    );
  });
});
