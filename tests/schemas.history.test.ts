import { describe, it, expect } from "vitest";
import {
  AlertSchema,
  AlertTypeSchema,
  CheckRunSchema,
  ClockSchema,
  HistorySchema,
  ItemStateSchema,
  MissedCheckSchema,
  ObservationSchema,
  ProofRefSchema,
  VerdictSchema,
  type Clock,
  type History,
  type Observation,
} from "@/lib/schemas";

// Spec §7 History and Clock. Every timestamp is SgtTimestamp (+08:00 only, ADR 0010).

type Obj = Record<string, unknown>;

const omit = (obj: Obj, key: string): Obj => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

// Small factories: a fresh object on every call, so tests stay independent.
const proofRef = (overrides: Obj = {}): Obj => ({
  message_id: "M08",
  thread_id: "T-102",
  author_id: "u_raj",
  timestamp: "2026-11-20T09:10:00+08:00",
  quote: "Android build ready for testing",
  link: "/threads/T-102#M08",
  ...overrides,
});

const observation = (overrides: Partial<Observation> = {}): Observation =>
  ({
    message_id: "M02",
    thread_id: "T-101",
    author_id: "u_kim",
    timestamp: "2026-11-16T10:02:00+08:00",
    block_version: 1,
    item: "iphone",
    ai_value: "in_review",
    stored_value: "in_review",
    quote: "iOS build 1.4.0 submitted to App Store review.",
    link: "/threads/T-101#M02",
    verdict: "accepted",
    ...overrides,
  }) as Observation;

const checkRun = (overrides: Obj = {}): Obj => ({
  at: "2026-11-16T09:00:00+08:00",
  block_version: 1,
  status: "ok",
  blocked_sources: ["T-103"],
  ...overrides,
});

const missedCheck = (overrides: Obj = {}): Obj => ({
  slot: "2026-11-19T13:00:00+08:00",
  detected_at: "2026-11-19T17:00:00+08:00",
  ...overrides,
});

const alert = (overrides: Obj = {}): Obj => ({
  at: "2026-11-16T13:00:00+08:00",
  type: "value_changed",
  item: "iphone",
  text: "iPhone app changed: not_recorded → in_review",
  observation_ref: "M02",
  ...overrides,
});

// Empty starting history for H-001 (nothing read, nothing tracked yet).
const emptyHistory = (): History =>
  ({
    block_id: "H-001",
    last_seen: { "T-101": null, "T-102": null, "T-103": null },
    items: {
      iphone: { value: "not_recorded", since: null },
      android: { value: "not_recorded", since: null },
    },
    observations: [],
    checks: [],
    missed_checks: [],
    alerts: [],
  }) as History;

const populatedHistory = (): Obj => ({
  ...emptyHistory(),
  last_seen: { "T-101": "M02", "T-102": null, "T-103": null },
  items: {
    iphone: {
      value: "in_review",
      since: "2026-11-16T13:00:00+08:00",
      proof: proofRef({
        message_id: "M02",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: "2026-11-16T10:02:00+08:00",
      }),
    },
    android: { value: "not_recorded", since: null },
  },
  observations: [observation()],
  checks: [checkRun(), checkRun({ at: "2026-11-16T13:00:00+08:00" })],
  missed_checks: [missedCheck()],
  alerts: [alert()],
});

describe("ProofRefSchema", () => {
  it("schema: accepts a proof reference with message, thread, author, time, quote and link", () => {
    expect(ProofRefSchema.safeParse(proofRef()).success).toBe(true);
  });

  it.each(["message_id", "thread_id", "author_id", "timestamp", "quote", "link"])(
    "schema: rejects a proof reference missing %s",
    (key) => {
      expect(ProofRefSchema.safeParse(omit(proofRef(), key)).success).toBe(false);
    },
  );

  it("schema: rejects a proof reference with a Z timestamp", () => {
    expect(
      ProofRefSchema.safeParse(proofRef({ timestamp: "2026-11-20T01:10:00Z" })).success,
    ).toBe(false);
  });

  it("schema: rejects a proof reference with an unknown key", () => {
    expect(ProofRefSchema.safeParse(proofRef({ url: "https://x.test" })).success).toBe(false);
  });
});

describe("ItemStateSchema", () => {
  it("R34: accepts not_recorded with since explicitly null (no invented date)", () => {
    expect(ItemStateSchema.safeParse({ value: "not_recorded", since: null }).success).toBe(true);
  });

  it("R34: rejects not_recorded without since (since must be an explicit null, never omitted)", () => {
    expect(ItemStateSchema.safeParse({ value: "not_recorded" }).success).toBe(false);
  });

  it("schema: accepts a tracked value with an +08:00 since and a proof reference", () => {
    const state = { value: "access_ready", since: "2026-11-20T13:00:00+08:00", proof: proofRef() };
    expect(ItemStateSchema.safeParse(state).success).toBe(true);
  });

  it("schema: accepts a tracked value with a since and no proof", () => {
    const state = { value: "claimed", since: "2026-11-17T13:00:00+08:00" };
    expect(ItemStateSchema.safeParse(state).success).toBe(true);
  });

  it("schema: rejects an empty value", () => {
    expect(ItemStateSchema.safeParse({ value: "", since: null }).success).toBe(false);
  });

  it("schema: rejects a since given as a Z timestamp", () => {
    const state = { value: "in_review", since: "2026-11-16T05:00:00Z" };
    expect(ItemStateSchema.safeParse(state).success).toBe(false);
  });

  it("schema: rejects an item state with an unknown key", () => {
    const state = { value: "not_recorded", since: null, note: "guessed" };
    expect(ItemStateSchema.safeParse(state).success).toBe(false);
  });

  it("schema: rejects an item state whose proof is malformed", () => {
    const state = {
      value: "access_ready",
      since: "2026-11-20T13:00:00+08:00",
      proof: omit(proofRef(), "quote"),
    };
    expect(ItemStateSchema.safeParse(state).success).toBe(false);
  });

  it("R29: accepts a stored value with its proof fingerprint (a URL)", () => {
    const state = {
      value: "access_ready",
      since: "2026-11-20T09:10:00+08:00",
      proof: proofRef(),
      fingerprint: "https://builds.example.test/android/1.4.0",
    };
    const result = ItemStateSchema.safeParse(state);
    expect(result.success).toBe(true);
    expect(result.data?.fingerprint).toBe("https://builds.example.test/android/1.4.0");
  });

  it("R29: fingerprint is optional (not_recorded has none)", () => {
    expect(ItemStateSchema.safeParse({ value: "not_recorded", since: null }).success).toBe(true);
  });

  it("R29: rejects an empty fingerprint", () => {
    const state = { value: "in_review", since: "2026-11-16T10:02:00+08:00", fingerprint: "" };
    expect(ItemStateSchema.safeParse(state).success).toBe(false);
  });

  it("R29: rejects a fingerprint that is not text", () => {
    const state = { value: "in_review", since: "2026-11-16T10:02:00+08:00", fingerprint: 42 };
    expect(ItemStateSchema.safeParse(state).success).toBe(false);
  });
});

describe("ObservationSchema: R20 invalid AI output", () => {
  /** The one observation R20 records when the AI's output fails ReadingsSchema. */
  const invalidOutput = (overrides: Obj = {}): Obj => ({
    message_id: "M02",
    thread_id: "T-101",
    author_id: "u_kim",
    timestamp: "2026-11-16T10:02:00+08:00",
    block_version: 1,
    item: null,
    ai_value: null,
    stored_value: null,
    quote: null,
    link: "/threads/T-101#M02",
    verdict: "unclear",
    reason: "invalid_ai_output",
    ...overrides,
  });

  it("R20: accepts null item, ai_value, stored_value and quote with verdict unclear and reason invalid_ai_output", () => {
    expect(ObservationSchema.safeParse(invalidOutput()).success).toBe(true);
  });

  it("R20: a history may hold an invalid-output observation", () => {
    const history = { ...emptyHistory(), observations: [invalidOutput()] };
    expect(HistorySchema.safeParse(history).success).toBe(true);
  });

  it.each(["item", "ai_value", "quote"])(
    "R20: rejects invalid_ai_output with %s not null (all three must be null)",
    (key) => {
      const value = key === "quote" ? "iOS build 1.4.0 submitted to App Store review." : "iphone";
      expect(ObservationSchema.safeParse(invalidOutput({ [key]: value })).success).toBe(false);
    },
  );

  it("R20: rejects invalid_ai_output with a stored_value (nothing is stored)", () => {
    expect(ObservationSchema.safeParse(invalidOutput({ stored_value: "in_review" })).success).toBe(false);
  });

  it("R20: rejects invalid_ai_output with a verdict other than unclear", () => {
    for (const verdict of ["accepted", "duplicate", "downgraded_to_claimed", "rejected"]) {
      expect(ObservationSchema.safeParse(invalidOutput({ verdict })).success, verdict).toBe(false);
    }
  });

  it("R20: rejects the nulls with verdict unclear and another reason (value_not_allowed)", () => {
    expect(ObservationSchema.safeParse(invalidOutput({ reason: "value_not_allowed" })).success).toBe(false);
  });

  it("R20: rejects the nulls with verdict unclear and no reason", () => {
    expect(ObservationSchema.safeParse(omit(invalidOutput(), "reason")).success).toBe(false);
  });

  it.each(["item", "ai_value", "quote"])(
    "R20: rejects a normal accepted observation with %s null",
    (key) => {
      expect(ObservationSchema.safeParse({ ...observation(), [key]: null }).success).toBe(false);
    },
  );

  it.each(["item", "ai_value", "quote"])(
    "R20: rejects an unclear value_not_allowed observation with %s null",
    (key) => {
      const unclear = {
        ...observation(),
        item: "website",
        stored_value: null,
        verdict: "unclear",
        reason: "value_not_allowed",
        [key]: null,
      };
      expect(ObservationSchema.safeParse(unclear).success).toBe(false);
    },
  );

  it("R20: still accepts an unclear value_not_allowed observation that keeps the AI's item and value", () => {
    const unclear = {
      ...observation(),
      item: "website",
      stored_value: null,
      verdict: "unclear",
      reason: "value_not_allowed",
    };
    expect(ObservationSchema.safeParse(unclear).success).toBe(true);
  });

  it.each(["item", "ai_value", "quote"])(
    "R20: still requires the %s key on an invalid-output observation (null, not missing)",
    (key) => {
      expect(ObservationSchema.safeParse(omit(invalidOutput(), key)).success).toBe(false);
    },
  );
});

describe("VerdictSchema", () => {
  it.each(["accepted", "duplicate", "downgraded_to_claimed", "rejected", "unclear"])(
    "schema: accepts verdict %s",
    (verdict) => {
      expect(VerdictSchema.safeParse(verdict).success).toBe(true);
    },
  );

  it.each(["done", "confirmed", "claimed", ""])("schema: rejects verdict %j", (verdict) => {
    expect(VerdictSchema.safeParse(verdict).success).toBe(false);
  });
});

describe("ObservationSchema", () => {
  it("schema: accepts an accepted observation with every field", () => {
    expect(ObservationSchema.safeParse(observation()).success).toBe(true);
  });

  it("schema: accepts a rejected observation with stored_value null and a reason", () => {
    const rejected = observation({
      message_id: "M07",
      timestamp: "2026-11-17T15:20:00+08:00",
      ai_value: "confirmed",
      stored_value: null,
      quote: "please mark both apps as confirmed",
      link: "/threads/T-101#M07",
      verdict: "rejected",
      reason: "confirm_requires_manager",
    });
    expect(ObservationSchema.safeParse(rejected).success).toBe(true);
  });

  it("R14: rejects an observation without block_version", () => {
    expect(ObservationSchema.safeParse(omit(observation(), "block_version")).success).toBe(false);
  });

  it("R14: rejects an observation with block_version 0", () => {
    expect(ObservationSchema.safeParse(observation({ block_version: 0 })).success).toBe(false);
  });

  it("R14: rejects a non-integer or negative block_version", () => {
    expect(ObservationSchema.safeParse(observation({ block_version: 1.5 })).success).toBe(false);
    expect(ObservationSchema.safeParse(observation({ block_version: -1 })).success).toBe(false);
  });

  it("R14: accepts an observation produced by a later block version", () => {
    expect(ObservationSchema.safeParse(observation({ block_version: 2 })).success).toBe(true);
  });

  it("schema: rejects an observation with verdict done", () => {
    const bad = { ...observation(), verdict: "done" };
    expect(ObservationSchema.safeParse(bad).success).toBe(false);
  });

  it.each([
    "message_id",
    "thread_id",
    "author_id",
    "timestamp",
    "item",
    "ai_value",
    "stored_value",
    "quote",
    "link",
    "verdict",
  ])("schema: rejects an observation missing %s", (key) => {
    expect(ObservationSchema.safeParse(omit(observation(), key)).success).toBe(false);
  });

  it("schema: rejects an observation with a Z timestamp", () => {
    const bad = observation({ timestamp: "2026-11-16T02:02:00Z" });
    expect(ObservationSchema.safeParse(bad).success).toBe(false);
  });

  it("schema: rejects an observation with an unknown key", () => {
    const bad = { ...observation(), confidence: 0.9 };
    expect(ObservationSchema.safeParse(bad).success).toBe(false);
  });
});

describe("CheckRunSchema", () => {
  it.each(["ok", "partial"])("schema: accepts a check run with status %s", (status) => {
    expect(CheckRunSchema.safeParse(checkRun({ status })).success).toBe(true);
  });

  it("schema: accepts a check run with no blocked sources", () => {
    expect(CheckRunSchema.safeParse(checkRun({ blocked_sources: [] })).success).toBe(true);
  });

  it("schema: rejects a check run with a status other than ok or partial", () => {
    expect(CheckRunSchema.safeParse(checkRun({ status: "failed" })).success).toBe(false);
  });

  it("schema: rejects a check run with block_version 0", () => {
    expect(CheckRunSchema.safeParse(checkRun({ block_version: 0 })).success).toBe(false);
  });

  it("schema: rejects a check run with a Z time", () => {
    expect(CheckRunSchema.safeParse(checkRun({ at: "2026-11-16T01:00:00Z" })).success).toBe(false);
  });

  it("schema: rejects a check run missing blocked_sources", () => {
    expect(CheckRunSchema.safeParse(omit(checkRun(), "blocked_sources")).success).toBe(false);
  });

  it("schema: rejects a check run with an unknown key", () => {
    expect(CheckRunSchema.safeParse(checkRun({ messages: 3 })).success).toBe(false);
  });
});

describe("MissedCheckSchema", () => {
  it("schema: accepts a missed slot with the time it was detected", () => {
    expect(MissedCheckSchema.safeParse(missedCheck()).success).toBe(true);
  });

  it("schema: rejects a missed check with a Z slot or detected_at", () => {
    expect(MissedCheckSchema.safeParse(missedCheck({ slot: "2026-11-19T05:00:00Z" })).success).toBe(
      false,
    );
    expect(
      MissedCheckSchema.safeParse(missedCheck({ detected_at: "2026-11-19T09:00:00Z" })).success,
    ).toBe(false);
  });

  it("schema: rejects a missed check missing detected_at", () => {
    expect(MissedCheckSchema.safeParse(omit(missedCheck(), "detected_at")).success).toBe(false);
  });

  it("schema: rejects a missed check with an unknown key", () => {
    expect(MissedCheckSchema.safeParse(missedCheck({ alerted: true })).success).toBe(false);
  });
});

describe("AlertSchema", () => {
  it.each(AlertTypeSchema.options)("schema: accepts an alert of type %s", (type) => {
    expect(AlertSchema.safeParse(alert({ type })).success).toBe(true);
  });

  it("schema: accepts an alert without item or observation_ref", () => {
    const bare = omit(omit(alert({ type: "check_missed" }), "item"), "observation_ref");
    expect(AlertSchema.safeParse(bare).success).toBe(true);
  });

  it("schema: rejects an alert of type stuck (not an alert_on event)", () => {
    expect(AlertSchema.safeParse(alert({ type: "stuck" })).success).toBe(false);
  });

  it("schema: rejects an alert with empty text", () => {
    expect(AlertSchema.safeParse(alert({ text: "" })).success).toBe(false);
  });

  it("schema: rejects an alert missing text", () => {
    expect(AlertSchema.safeParse(omit(alert(), "text")).success).toBe(false);
  });

  it("schema: rejects an alert with a Z time", () => {
    expect(AlertSchema.safeParse(alert({ at: "2026-11-16T05:00:00Z" })).success).toBe(false);
  });

  it("schema: rejects an alert with an unknown key", () => {
    expect(AlertSchema.safeParse(alert({ seen: false })).success).toBe(false);
  });
});

describe("HistorySchema", () => {
  it("R34: accepts the empty starting history for H-001 (both items not_recorded, since null)", () => {
    const result = HistorySchema.safeParse(emptyHistory());
    expect(result.success).toBe(true);
    expect(result.data?.items).toEqual({
      iphone: { value: "not_recorded", since: null },
      android: { value: "not_recorded", since: null },
    });
  });

  it("schema: accepts a history with observations, checks, a missed check and an alert", () => {
    expect(HistorySchema.safeParse(populatedHistory()).success).toBe(true);
  });

  it("schema: accepts last_seen values that are message ids or null", () => {
    const history = { ...emptyHistory(), last_seen: { "T-101": "M07", "T-102": "M05", "T-103": null } };
    expect(HistorySchema.safeParse(history).success).toBe(true);
  });

  it("schema: rejects a Z timestamp in a check run", () => {
    const history = { ...emptyHistory(), checks: [checkRun({ at: "2026-11-16T01:00:00Z" })] };
    expect(HistorySchema.safeParse(history).success).toBe(false);
  });

  it("schema: rejects a Z timestamp in an observation, missed check or alert", () => {
    const inObservation = {
      ...emptyHistory(),
      observations: [observation({ timestamp: "2026-11-16T02:02:00Z" })],
    };
    const inMissed = {
      ...emptyHistory(),
      missed_checks: [missedCheck({ detected_at: "2026-11-19T09:00:00Z" })],
    };
    const inAlert = { ...emptyHistory(), alerts: [alert({ at: "2026-11-16T05:00:00Z" })] };
    expect(HistorySchema.safeParse(inObservation).success).toBe(false);
    expect(HistorySchema.safeParse(inMissed).success).toBe(false);
    expect(HistorySchema.safeParse(inAlert).success).toBe(false);
  });

  it("R34: rejects a history whose item state omits since", () => {
    const history = {
      ...emptyHistory(),
      items: { iphone: { value: "not_recorded" }, android: { value: "not_recorded", since: null } },
    };
    expect(HistorySchema.safeParse(history).success).toBe(false);
  });

  it("R14: rejects a history containing an observation without block_version", () => {
    const history = { ...emptyHistory(), observations: [omit(observation(), "block_version")] };
    expect(HistorySchema.safeParse(history).success).toBe(false);
  });

  it("schema: rejects a history with an unknown key", () => {
    const history = { ...emptyHistory(), status: "live" };
    expect(HistorySchema.safeParse(history).success).toBe(false);
  });

  it.each(["block_id", "last_seen", "items", "observations", "checks", "missed_checks", "alerts"])(
    "schema: rejects a history missing %s",
    (key) => {
      expect(HistorySchema.safeParse(omit(emptyHistory(), key)).success).toBe(false);
    },
  );
});

describe("ClockSchema", () => {
  const clock = (): Clock => ({ now: "2026-11-16T08:00:00+08:00" });

  it("schema: accepts the spec §7 clock at Mon 16 08:00 +08:00", () => {
    const result = ClockSchema.safeParse(clock());
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ now: "2026-11-16T08:00:00+08:00" });
  });

  it("schema: rejects a clock with a Z time", () => {
    expect(ClockSchema.safeParse({ now: "2026-11-16T00:00:00Z" }).success).toBe(false);
  });

  it("schema: rejects a clock with an unknown key", () => {
    expect(ClockSchema.safeParse({ ...clock(), demo: true }).success).toBe(false);
  });

  it("schema: rejects a clock missing now", () => {
    expect(ClockSchema.safeParse({}).success).toBe(false);
  });
});
