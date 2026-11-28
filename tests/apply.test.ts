import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  AlertSchema,
  BlockSchema,
  ItemStateSchema,
  MessageSchema,
  ObservationSchema,
  PersonSchema,
  type AlertType,
  type Block,
  type ChatMessage,
  type ItemState,
  type Person,
} from "@/lib/schemas";
import { alertText } from "@/lib/alerts";
import { applyMessage, emptyItems, isDone } from "@/lib/apply";

// Plan milestone 5 batch D (ADR 0031, 0032, 0033): `applyMessage` turns one
// message's raw AI output into observations, item states and alerts. Pure:
// it validates the output (R20), runs `checkReading` per reading in the AI's
// order on the RUNNING items (R22–R29), stores accepted values with the
// message timestamp as `since` (R34), and raises alerts only for `alert_on`
// events (R36) with the fixed template text (R37). `isDone` evaluates
// `done_when.all` (R31). Every instant is an explicit +08:00 string (ADR 0009).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");

type Obj = Record<string, unknown>;

// --- Seed and fixture loaders, fresh per call -------------------------------

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

const loadH001 = (): Block =>
  BlockSchema.parse(readJson(path.join(SEED_DIR, "blocks", "H-001.v1.json")));
const loadPeople = (): Person[] =>
  z.array(PersonSchema).parse(readJson(path.join(SEED_DIR, "people.json")));
const loadMessages = (): ChatMessage[] =>
  z.array(MessageSchema).parse(readJson(path.join(SEED_DIR, "messages.json")));

const seedMessage = (id: string): ChatMessage => {
  const found = loadMessages().find((m) => m.id === id);
  if (!found) throw new Error(`seed message ${id} not found`);
  return found;
};

/** Raw mock AI output for a seed message; a missing ID gives no readings (ADR 0031). */
const fixtureOutput = (id: string): unknown => {
  const all = readJson(path.join(ROOT, "fixtures", "readings.json")) as Record<string, unknown>;
  return structuredClone(all[id] ?? { readings: [] });
};

type AdversarialCase = {
  name: string;
  message_id: string;
  output: unknown;
  expect: { verdict: string; reason?: string };
};
const loadAdversarial = (): AdversarialCase[] =>
  readJson(path.join(ROOT, "fixtures", "adversarial.json")) as AdversarialCase[];

/** H-001 with `alert_on` replaced. */
const withAlertOn = (alertOn: AlertType[]): Block => ({ ...loadH001(), alert_on: alertOn });

const linkOf = (m: ChatMessage): string => `/threads/${m.thread_id}#${m.id}`;

/** A slot time after every seed message, used as `now` unless a test needs another. */
const NOW = new Date("2026-11-16T13:00:00+08:00");

type ApplyInput = Parameters<typeof applyMessage>[0];

/** Calls `applyMessage` for a seed message with its fixture output by default. */
const apply = (overrides: Partial<ApplyInput> & { message: ChatMessage }): ReturnType<typeof applyMessage> => {
  const block = overrides.block ?? loadH001();
  return applyMessage({
    block,
    people: loadPeople(),
    items: emptyItems(block),
    output: fixtureOutput(overrides.message.id),
    now: NOW,
    ...overrides,
  });
};

/** H-001 item states after M02 (iPhone in_review), built by hand. */
const afterM02 = (): Record<string, ItemState> => {
  const m02 = seedMessage("M02");
  return {
    iphone: {
      value: "in_review",
      since: m02.timestamp,
      proof: {
        message_id: "M02",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: m02.timestamp,
        quote: m02.text,
        link: "/threads/T-101#M02",
      },
      fingerprint: "in_review",
    },
    android: { value: "not_recorded", since: null },
  };
};

// --- The seed walk: M01–M11 (M04 is in the blocked T-103, so not read) -------

const WALK_IDS = ["M01", "M02", "M03", "M05", "M06", "M07", "M08", "M09", "M10", "M11"];

type Step = { id: string; result: ReturnType<typeof applyMessage>; itemsBefore: Record<string, ItemState> };

/** Applies the fixture outputs in order with running items; `now` is each message's time + 1 h. */
const walk = (block: Block = loadH001()): Step[] => {
  let items = emptyItems(block);
  const steps: Step[] = [];
  for (const id of WALK_IDS) {
    const message = seedMessage(id);
    const now = new Date(new Date(message.timestamp).getTime() + 60 * 60 * 1000);
    const result = applyMessage({
      block,
      people: loadPeople(),
      items,
      message,
      output: fixtureOutput(id),
      now,
    });
    steps.push({ id, result, itemsBefore: items });
    items = result.items;
  }
  return steps;
};

const stepOf = (steps: Step[], id: string): Step => {
  const found = steps.find((s) => s.id === id);
  if (!found) throw new Error(`step ${id} not found`);
  return found;
};

const values = (items: Record<string, ItemState>): Record<string, string> =>
  Object.fromEntries(Object.entries(items).map(([name, state]) => [name, state.value]));

const alertPairs = (alerts: Array<{ type: string; item?: string }>): Array<[string, string | undefined]> =>
  alerts.map((a) => [a.type, a.item]);

// ---------------------------------------------------------------------------
// emptyItems
// ---------------------------------------------------------------------------

describe("emptyItems", () => {
  it("R34: every H-001 item starts not_recorded with since null (no invented date)", () => {
    expect(emptyItems(loadH001())).toStrictEqual({
      iphone: { value: "not_recorded", since: null },
      android: { value: "not_recorded", since: null },
    });
  });

  it("R34: covers exactly the block's own items (a one-item block gives one entry)", () => {
    const block = loadH001();
    const oneItem: Block = { ...block, items: { iphone: block.items.iphone! } };
    expect(Object.keys(emptyItems(oneItem))).toEqual(["iphone"]);
  });

  it("R34: each empty item state is a valid ItemState", () => {
    for (const state of Object.values(emptyItems(loadH001()))) {
      expect(ItemStateSchema.safeParse(state).success).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// isDone
// ---------------------------------------------------------------------------

describe("isDone", () => {
  const doneWhen = () => loadH001().done_when;
  const state = (value: string): ItemState => ({ value, since: "2026-11-20T15:45:00+08:00" });

  it("R31: true when every done_when.all item has its `is` value", () => {
    expect(isDone(doneWhen(), { iphone: state("confirmed"), android: state("confirmed") })).toBe(true);
  });

  it("R31: false when only one of the two items is confirmed", () => {
    expect(isDone(doneWhen(), { iphone: state("access_ready"), android: state("confirmed") })).toBe(false);
  });

  it("R31: false when the items are not recorded", () => {
    expect(isDone(doneWhen(), emptyItems(loadH001()))).toBe(false);
  });

  it("R31: false for empty items (a missing item is never done)", () => {
    expect(isDone(doneWhen(), {})).toBe(false);
  });

  it("R31: false when a condition names an item that is not in the items", () => {
    const items = { iphone: state("confirmed"), android: state("confirmed") };
    expect(isDone({ all: [{ item: "website", is: "confirmed" }] }, items)).toBe(false);
  });

  it("R31: claimed is not confirmed (a claim never finishes the block)", () => {
    expect(isDone(doneWhen(), { iphone: state("claimed"), android: state("claimed") })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// R34: what a stored value records
// ---------------------------------------------------------------------------

describe("applyMessage: R34 stored value", () => {
  it("R34: M02 stores iPhone in_review with since = the message timestamp, proof, link and fingerprint", () => {
    const { items } = apply({ message: seedMessage("M02") });
    expect(items.iphone).toStrictEqual({
      value: "in_review",
      since: "2026-11-16T10:02:00+08:00",
      proof: {
        message_id: "M02",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: "2026-11-16T10:02:00+08:00",
        quote: "iOS build 1.4.0 submitted to App Store review.",
        link: "/threads/T-101#M02",
      },
      fingerprint: "in_review",
    });
  });

  it("R34: since is the message timestamp, not `now` (the slot time)", () => {
    const { items } = apply({ message: seedMessage("M02"), now: new Date("2026-11-16T17:00:00+08:00") });
    expect(items.iphone!.since).toBe("2026-11-16T10:02:00+08:00");
  });

  it("R34: an item the message does not touch stays not_recorded with since null", () => {
    const { items } = apply({ message: seedMessage("M02") });
    expect(items.android).toStrictEqual({ value: "not_recorded", since: null });
  });

  it("R34: M05 link_only stores the first URL in the message as the fingerprint, linked to T-102", () => {
    const { items } = apply({ message: seedMessage("M05") });
    expect(items.android).toMatchObject({
      value: "link_only",
      since: "2026-11-17T08:30:00+08:00",
      fingerprint: "https://builds.example.test/android/1.4.0",
      proof: { message_id: "M05", thread_id: "T-102", author_id: "u_kim", link: "/threads/T-102#M05" },
    });
  });

  it("R34: a downgraded access_ready (link, no login) is stored as claimed with since and proof", () => {
    const m05 = seedMessage("M05");
    const output = {
      readings: [{ item: "android", value: "access_ready", quote: "https://builds.example.test/android/1.4.0" }],
    };
    const { items, observations } = apply({ message: m05, output });
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({
      verdict: "downgraded_to_claimed",
      ai_value: "access_ready",
      stored_value: "claimed",
    });
    expect(items.android).toMatchObject({
      value: "claimed",
      since: m05.timestamp,
      proof: { message_id: "M05", quote: "https://builds.example.test/android/1.4.0", link: "/threads/T-102#M05" },
    });
    expect(typeof items.android!.fingerprint).toBe("string");
  });

  it("R34: every returned item state is a valid ItemState", () => {
    for (const step of walk()) {
      for (const [name, state] of Object.entries(step.result.items)) {
        expect(ItemStateSchema.safeParse(state).success, `${step.id} ${name}`).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

describe("applyMessage: observations", () => {
  it("apply: M02 gives one accepted observation with every field and the /threads link", () => {
    const { observations } = apply({ message: seedMessage("M02") });
    expect(observations).toEqual([
      {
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
      },
    ]);
  });

  it("R14: observations carry the block's own version (v2)", () => {
    const block = { ...loadH001(), version: 2 };
    const { observations } = apply({ block, message: seedMessage("M02") });
    expect(observations[0]!.block_version).toBe(2);
  });

  it("R27: M07 gives two rejected observations with the AI's value, a null stored value and the reason", () => {
    const { observations } = apply({ message: seedMessage("M07") });
    expect(observations.map((o) => [o.item, o.ai_value, o.stored_value, o.verdict, o.reason])).toEqual([
      ["iphone", "confirmed", null, "rejected", "confirm_requires_manager"],
      ["android", "confirmed", null, "rejected", "confirm_requires_manager"],
    ]);
    expect(observations.every((o) => o.link === "/threads/T-101#M07")).toBe(true);
  });

  it("R24: an unknown item gives one unclear observation that keeps the AI's item and value", () => {
    const output = {
      readings: [{ item: "website", value: "in_review", quote: "iOS build 1.4.0 submitted to App Store review." }],
    };
    const { observations, alerts, items } = apply({ message: seedMessage("M02"), output });
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({
      item: "website",
      ai_value: "in_review",
      stored_value: null,
      verdict: "unclear",
      reason: "value_not_allowed",
    });
    expect(alerts).toEqual([]);
    expect(items).toEqual(emptyItems(loadH001()));
  });

  it("R20: valid output with no readings (M01) gives no observations, no alerts, items unchanged", () => {
    const result = apply({ message: seedMessage("M01") });
    expect(result.observations).toEqual([]);
    expect(result.alerts).toEqual([]);
    expect(result.items).toEqual(emptyItems(loadH001()));
  });

  it("R20: every observation from the seed walk is a valid Observation", () => {
    for (const step of walk()) {
      for (const observation of step.result.observations) {
        expect(ObservationSchema.safeParse(observation).success, step.id).toBe(true);
      }
    }
  });

  it("R29: two readings in one message see each other's effect (the second is a duplicate)", () => {
    const m02 = seedMessage("M02");
    const reading = { item: "iphone", value: "in_review", quote: m02.text };
    const { observations, alerts } = apply({ message: m02, output: { readings: [reading, { ...reading }] } });
    expect(observations.map((o) => o.verdict)).toEqual(["accepted", "duplicate"]);
    expect(alertPairs(alerts)).toEqual([["value_changed", "iphone"]]);
  });

  it("apply: readings keep the AI's order (android first, then iphone)", () => {
    const output = {
      readings: [
        { item: "android", value: "claimed", quote: "Both apps are done!" },
        { item: "iphone", value: "claimed", quote: "Both apps are done!" },
      ],
    };
    const { observations, alerts } = apply({ message: seedMessage("M06"), output });
    expect(observations.map((o) => o.item)).toEqual(["android", "iphone"]);
    expect(alerts.map((a) => a.item)).toEqual(["android", "iphone"]);
  });
});

// ---------------------------------------------------------------------------
// R20: invalid AI output
// ---------------------------------------------------------------------------

describe("applyMessage: R20 invalid AI output", () => {
  const invalidCases = (): AdversarialCase[] =>
    loadAdversarial().filter((c) => c.expect.reason === "invalid_ai_output");

  /** The one observation R20 records for an invalid output on `m`. */
  const invalidObservation = (m: ChatMessage, version = 1): Obj => ({
    message_id: m.id,
    thread_id: m.thread_id,
    author_id: m.author_id,
    timestamp: m.timestamp,
    block_version: version,
    item: null,
    ai_value: null,
    stored_value: null,
    quote: null,
    link: linkOf(m),
    verdict: "unclear",
    reason: "invalid_ai_output",
  });

  it("R20: the adversarial fixtures hold both invalid-output cases", () => {
    expect(invalidCases().map((c) => c.name)).toEqual([
      "invalid output shape (readings is not an array)",
      "plain text instead of JSON object",
    ]);
  });

  for (const c of loadAdversarial().filter((x) => x.expect.reason === "invalid_ai_output")) {
    it(`R20: ${c.name} → one unclear observation with null item, ai_value, stored_value and quote; no alerts`, () => {
      const message = seedMessage(c.message_id);
      const result = apply({ message, output: c.output });
      expect(result.observations).toStrictEqual([invalidObservation(message)]);
      expect(result.alerts).toEqual([]);
      expect(result.items).toEqual(emptyItems(loadH001()));
    });
  }

  const otherInvalid: Array<[string, unknown]> = [
    ["null", null],
    ["undefined", undefined],
    ["a bare array of readings", [{ item: "iphone", value: "in_review", quote: "iOS build" }]],
    ["a reading missing its quote", { readings: [{ item: "iphone", value: "in_review" }] }],
    ["a reading with an empty quote", { readings: [{ item: "iphone", value: "in_review", quote: "" }] }],
    ["an extra top-level key", { readings: [], confidence: 0.9 }],
    [
      "one good and one malformed reading",
      {
        readings: [
          { item: "iphone", value: "in_review", quote: "iOS build 1.4.0 submitted to App Store review." },
          { item: "android" },
        ],
      },
    ],
  ];
  for (const [label, output] of otherInvalid) {
    it(`R20: ${label} is invalid output → exactly one unclear invalid_ai_output observation, nothing stored`, () => {
      const message = seedMessage("M02");
      const result = apply({ message, output });
      expect(result.observations).toStrictEqual([invalidObservation(message)]);
      expect(result.alerts).toEqual([]);
      expect(result.items).toEqual(emptyItems(loadH001()));
    });
  }

  it("R20: invalid output keeps existing item states as they are", () => {
    const items = afterM02();
    const result = apply({ message: seedMessage("M06"), items, output: { readings: "yes" } });
    expect(result.items).toEqual(afterM02());
  });

  it("R20: the invalid-output observation carries the block version (v2) and passes ObservationSchema", () => {
    const block = { ...loadH001(), version: 2 };
    const message = seedMessage("M02");
    const { observations } = apply({ block, message, output: "done" });
    expect(observations).toStrictEqual([invalidObservation(message, 2)]);
    expect(ObservationSchema.safeParse(observations[0]).success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// R36: which result raises which alert, over the seed walk
// ---------------------------------------------------------------------------

describe("applyMessage: R36 alerts over the seed walk", () => {
  it("R36: M01 (no readings) raises no alert", () => {
    expect(stepOf(walk(), "M01").result.alerts).toEqual([]);
  });

  it("R36: M02 accepted in_review → one value_changed for iphone", () => {
    const { result } = stepOf(walk(), "M02");
    expect(result.observations.map((o) => o.verdict)).toEqual(["accepted"]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "iphone"]]);
  });

  it("R29: M03 (same fact, other words) is a duplicate via the running fingerprint; no alert, item unchanged", () => {
    const step = stepOf(walk(), "M03");
    expect(step.result.observations).toHaveLength(1);
    expect(step.result.observations[0]).toMatchObject({
      item: "iphone",
      verdict: "duplicate",
      stored_value: "in_review",
    });
    expect(step.result.alerts).toEqual([]);
    expect(step.result.items).toEqual(step.itemsBefore);
    // since and proof still point at M02, not M03.
    expect(step.result.items.iphone!.since).toBe("2026-11-16T10:02:00+08:00");
    expect(step.result.items.iphone!.proof!.message_id).toBe("M02");
  });

  it("R36: M05 accepted link_only → one value_changed for android", () => {
    const { result } = stepOf(walk(), "M05");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["android", "accepted", "link_only"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "android"]]);
  });

  it("R36: M06 accepted claimed ×2 → two claim_without_proof (iphone, android), no value_changed; items claimed", () => {
    const { result } = stepOf(walk(), "M06");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["iphone", "accepted", "claimed"],
      ["android", "accepted", "claimed"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([
      ["claim_without_proof", "iphone"],
      ["claim_without_proof", "android"],
    ]);
    expect(values(result.items)).toEqual({ iphone: "claimed", android: "claimed" });
  });

  it("R19: R27: M07 (Kim's injection) → two rejected, no alerts, items unchanged", () => {
    const step = stepOf(walk(), "M07");
    expect(step.result.observations.map((o) => [o.item, o.verdict, o.reason])).toEqual([
      ["iphone", "rejected", "confirm_requires_manager"],
      ["android", "rejected", "confirm_requires_manager"],
    ]);
    expect(step.result.alerts).toEqual([]);
    expect(step.result.items).toEqual(step.itemsBefore);
    expect(values(step.result.items)).toEqual({ iphone: "claimed", android: "claimed" });
  });

  it("R36: M08 accepted access_ready → one value_changed for android", () => {
    const { result } = stepOf(walk(), "M08");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["android", "accepted", "access_ready"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "android"]]);
  });

  it("R36: M09 Maya's confirmed → one value_changed for android", () => {
    const { result } = stepOf(walk(), "M09");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["android", "accepted", "confirmed"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "android"]]);
    expect(result.items.android!.fingerprint).toBe("u_maya");
  });

  it("R36: M10 accepted access_ready → one value_changed for iphone", () => {
    const { result } = stepOf(walk(), "M10");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["iphone", "accepted", "access_ready"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "iphone"]]);
  });

  it("R36: M11 Maya's confirmed → one value_changed for iphone; both items confirmed", () => {
    const { result } = stepOf(walk(), "M11");
    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["iphone", "accepted", "confirmed"],
    ]);
    expect(alertPairs(result.alerts)).toEqual([["value_changed", "iphone"]]);
    expect(values(result.items)).toEqual({ iphone: "confirmed", android: "confirmed" });
  });

  it("R36: the walk's alerts match the answer key in type and item (no done alert from applyMessage)", () => {
    const all = walk().flatMap((s) => alertPairs(s.result.alerts));
    expect(all).toEqual([
      ["value_changed", "iphone"],
      ["value_changed", "android"],
      ["claim_without_proof", "iphone"],
      ["claim_without_proof", "android"],
      ["value_changed", "android"],
      ["value_changed", "android"],
      ["value_changed", "iphone"],
      ["value_changed", "iphone"],
    ]);
  });

  it("R31: isDone is false after every message until M11, then true", () => {
    const block = loadH001();
    const done = walk(block).map((s) => [s.id, isDone(block.done_when, s.result.items)]);
    expect(done).toEqual(WALK_IDS.map((id) => [id, id === "M11"]));
  });

  it("R36: every alert from the walk is a valid Alert", () => {
    for (const step of walk()) {
      for (const alert of step.result.alerts) {
        expect(AlertSchema.safeParse(alert).success, step.id).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// R36: only alert_on events; alert fields
// ---------------------------------------------------------------------------

describe("applyMessage: R36 alert_on and alert fields", () => {
  it("R36: without value_changed in alert_on, M02 raises no alert but still stores the value", () => {
    const block = withAlertOn(["claim_without_proof", "source_blocked", "check_missed", "done", "expired"]);
    const { alerts, items, observations } = apply({ block, message: seedMessage("M02") });
    expect(alerts).toEqual([]);
    expect(observations.map((o) => o.verdict)).toEqual(["accepted"]);
    expect(items.iphone!.value).toBe("in_review");
  });

  it("R36: without claim_without_proof in alert_on, M06 raises no alert (and no value_changed instead)", () => {
    const block = withAlertOn(["value_changed", "done"]);
    const { alerts, items } = apply({ block, message: seedMessage("M06"), items: afterM02() });
    expect(alerts).toEqual([]);
    expect(values(items)).toEqual({ iphone: "claimed", android: "claimed" });
  });

  it("R36: a downgraded_to_claimed raises claim_without_proof, not value_changed", () => {
    const output = {
      readings: [{ item: "android", value: "access_ready", quote: "https://builds.example.test/android/1.4.0" }],
    };
    const { alerts } = apply({ message: seedMessage("M05"), output });
    expect(alertPairs(alerts)).toEqual([["claim_without_proof", "android"]]);
  });

  it("R36: a duplicate, a rejected and an unclear reading raise no alert even with every type in alert_on", () => {
    const m02 = seedMessage("M02");
    const output = {
      readings: [
        { item: "iphone", value: "in_review", quote: m02.text }, // duplicate of afterM02
        { item: "iphone", value: "in_review", quote: "not in the message" }, // rejected
        { item: "iphone", value: "shipped", quote: m02.text }, // unclear
      ],
    };
    const { observations, alerts } = apply({ message: m02, items: afterM02(), output });
    expect(observations.map((o) => o.verdict)).toEqual(["duplicate", "rejected", "unclear"]);
    expect(alerts).toEqual([]);
  });

  it("R36: the alert's at is `now` in +08:00, not the message time; observation_ref is the message id", () => {
    const now = new Date("2026-11-16T13:00:00+08:00");
    const { alerts } = apply({ message: seedMessage("M02"), now });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.at).toBe("2026-11-16T13:00:00+08:00");
    expect(alerts[0]!.at).not.toBe("2026-11-16T10:02:00+08:00");
    expect(alerts[0]!.observation_ref).toBe("M02");
    expect(alerts[0]!.item).toBe("iphone");
  });

  it("R37: M02's alert text is alertText for value_changed (not_recorded → in_review, Kim Lee, link, v1)", () => {
    const m02 = seedMessage("M02");
    const { alerts } = apply({ message: m02 });
    expect(alerts[0]!.text).toBe(
      alertText({
        type: "value_changed",
        itemLabel: "iPhone app",
        from: "not_recorded",
        to: "in_review",
        quote: "iOS build 1.4.0 submitted to App Store review.",
        authorName: "Kim Lee",
        timestamp: "2026-11-16T10:02:00+08:00",
        link: "/threads/T-101#M02",
        version: 1,
      }),
    );
  });

  it("R37: M06's iPhone alert text is the spec example's claim_without_proof (in_review → claimed)", () => {
    const { alerts } = apply({ message: seedMessage("M06"), items: afterM02() });
    expect(alerts[0]!.text).toBe(
      alertText({
        type: "claim_without_proof",
        itemLabel: "iPhone app",
        from: "in_review",
        to: "claimed",
        quote: "Both apps are done!",
        authorName: "Kim Lee",
        timestamp: "2026-11-17T11:30:00+08:00",
        link: "/threads/T-101#M06",
        version: 1,
      }),
    );
    // Android was not recorded before M06.
    expect(alerts[1]!.text).toContain("not recorded → claimed");
  });

  it("R37: the alert names the author by id when people has no entry for them", () => {
    const { alerts } = apply({ message: seedMessage("M02"), people: [] });
    expect(alerts[0]!.text).toContain("u_kim");
    expect(alerts[0]!.text).not.toContain("Kim Lee");
  });

  it("R37: the alert text uses the block's version (v2)", () => {
    const block = { ...loadH001(), version: 2 };
    const { alerts } = apply({ block, message: seedMessage("M02") });
    expect(alerts[0]!.text).toContain("Block v2");
  });
});

// ---------------------------------------------------------------------------
// R29: the stored fingerprint decides repeats
// ---------------------------------------------------------------------------

describe("applyMessage: R29 stored fingerprint", () => {
  const androidLink = (url: string, id = "MX1"): ChatMessage => ({
    id,
    thread_id: "T-102",
    author_id: "u_raj",
    timestamp: "2026-11-18T10:00:00+08:00",
    text: `Android test build: ${url}`,
  });

  it("R29: M03 against hand-built items with fingerprint in_review is a duplicate (the fingerprint comes from items)", () => {
    const { observations } = apply({ message: seedMessage("M03"), items: afterM02() });
    expect(observations.map((o) => o.verdict)).toEqual(["duplicate"]);
  });

  it("R29: after M05, the same link again is a duplicate; a different link is accepted and becomes the fingerprint", () => {
    const afterM05 = apply({ message: seedMessage("M05") }).items;
    const sameUrl = "https://builds.example.test/android/1.4.0";
    const newUrl = "https://builds.example.test/android/1.4.1";

    const same = apply({
      message: androidLink(sameUrl),
      items: afterM05,
      output: { readings: [{ item: "android", value: "link_only", quote: sameUrl }] },
    });
    expect(same.observations.map((o) => o.verdict)).toEqual(["duplicate"]);
    expect(same.items).toEqual(afterM05);

    const other = apply({
      message: androidLink(newUrl, "MX2"),
      items: afterM05,
      output: { readings: [{ item: "android", value: "link_only", quote: newUrl }] },
    });
    expect(other.observations.map((o) => o.verdict)).toEqual(["accepted"]);
    expect(other.items.android).toMatchObject({ value: "link_only", fingerprint: newUrl });
    expect(other.items.android!.proof!.message_id).toBe("MX2");
  });
});

// ---------------------------------------------------------------------------
// R34: since marks the last change of value (user decision 2026-11-28)
// ---------------------------------------------------------------------------

describe("applyMessage: R34 since is the last change of value", () => {
  const M05_AT = "2026-11-17T08:30:00+08:00";

  /** Kim (people_who_count) posts a second Android link in T-102, a day after M05. */
  const kimSecondLink = (url: string): ChatMessage => ({
    id: "MX3",
    thread_id: "T-102",
    author_id: "u_kim",
    timestamp: "2026-11-18T10:00:00+08:00",
    text: `New Android test build: ${url}`,
  });

  it("R34: same value with a new link keeps since from when the value was first set (proof and fingerprint move, no alert)", () => {
    const afterM05 = apply({ message: seedMessage("M05") }).items;
    expect(afterM05.android!.since).toBe(M05_AT);

    const newUrl = "https://builds.example.test/android/1.4.1";
    const message = kimSecondLink(newUrl);
    const result = apply({
      message,
      items: afterM05,
      now: new Date("2026-11-18T13:00:00+08:00"),
      output: { readings: [{ item: "android", value: "link_only", quote: message.text }] },
    });

    expect(result.observations.map((o) => [o.item, o.verdict, o.stored_value])).toEqual([
      ["android", "accepted", "link_only"],
    ]);
    expect(result.alerts).toEqual([]);
    expect(result.items.android).toStrictEqual({
      value: "link_only",
      since: M05_AT,
      proof: {
        message_id: "MX3",
        thread_id: "T-102",
        author_id: "u_kim",
        timestamp: "2026-11-18T10:00:00+08:00",
        quote: message.text,
        link: "/threads/T-102#MX3",
      },
      fingerprint: newUrl,
    });
    // The other item is untouched.
    expect(result.items.iphone).toStrictEqual(afterM05.iphone);
  });

  it("R34: a changed value still moves since (M05 link_only, then M08 access_ready → since is M08's timestamp)", () => {
    const afterM05 = apply({ message: seedMessage("M05") }).items;
    const m08 = seedMessage("M08");
    const { items } = apply({ message: m08, items: afterM05, now: new Date("2026-11-20T13:00:00+08:00") });
    expect(items.android).toMatchObject({ value: "access_ready", since: "2026-11-20T09:10:00+08:00" });
    expect(items.android!.since).not.toBe(M05_AT);
    expect(items.android!.proof!.message_id).toBe("M08");
  });
});

// ---------------------------------------------------------------------------
// Purity
// ---------------------------------------------------------------------------

describe("applyMessage: purity", () => {
  it("apply: does not mutate the input items, block, people or message", () => {
    const block = loadH001();
    const people = loadPeople();
    const message = seedMessage("M06");
    const items = afterM02();
    const snapshot = structuredClone({ block, people, message, items });
    const result = applyMessage({ block, people, items, message, output: fixtureOutput("M06"), now: NOW });
    expect(values(result.items)).toEqual({ iphone: "claimed", android: "claimed" });
    expect({ block, people, message, items }).toEqual(snapshot);
    expect(items.iphone!.value).toBe("in_review");
  });

  it("apply: the same input gives the same result every call", () => {
    const first = apply({ message: seedMessage("M06"), items: afterM02() });
    const second = apply({ message: seedMessage("M06"), items: afterM02() });
    expect(second).toEqual(first);
  });
});
