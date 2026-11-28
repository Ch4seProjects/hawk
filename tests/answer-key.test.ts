import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { AnswerKeySchema, AnswerKeySlotSchema, BlockSchema, MessageSchema, type Block, type ChatMessage } from "@/lib/schemas";

// docs/answer-key.json, per check slot (ADR 0025, plan §3.1), checked against spec §12.

type AnswerKey = z.infer<typeof AnswerKeySchema>;
type Slot = AnswerKey["slots"][number];
type Obj = Record<string, unknown>;

const ROOT = path.resolve(__dirname, "..");
const readJson = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

// Fresh reads on every call, so tests stay independent.
const readKey = (): unknown => readJson("docs", "answer-key.json");
const loadKey = (): AnswerKey => AnswerKeySchema.parse(readKey());
const loadMessages = (): ChatMessage[] =>
  z.array(MessageSchema).parse(readJson("data", "seed", "messages.json"));
const loadH001 = (): Block => BlockSchema.parse(readJson("data", "seed", "blocks", "H-001.v1.json"));

/** SGT slot time, e.g. sgt("16", "09:00") → "2026-11-16T09:00:00+08:00". */
const sgt = (day: string, hm: string): string => `2026-11-${day}T${hm}:00+08:00`;
const ms = (iso: string): number => new Date(iso).getTime();

const slotAt = (key: AnswerKey, at: string): Slot => {
  const slot = key.slots.find((s) => s.at === at);
  if (!slot) throw new Error(`no slot at ${at}`);
  return slot;
};

// Spec §12 "Check schedule and events": 17 slots.
const SLOT_TIMES = [
  sgt("16", "09:00"), sgt("16", "13:00"), sgt("16", "17:00"),
  sgt("17", "09:00"), sgt("17", "13:00"), sgt("17", "17:00"),
  sgt("18", "09:00"), sgt("18", "13:00"), sgt("18", "17:00"),
  sgt("19", "09:00"), sgt("19", "13:00"), sgt("19", "17:00"),
  sgt("20", "09:00"), sgt("20", "13:00"), sgt("20", "17:00"),
  sgt("23", "09:00"), sgt("23", "13:00"),
];
const SKIPPED = sgt("19", "13:00");
const LAST = sgt("23", "13:00");

// Spec §12 schedule: which slot reads which message.
const READ_AT: Record<string, string> = {
  M01: sgt("16", "09:00"),
  M02: sgt("16", "13:00"),
  M03: sgt("16", "17:00"),
  M05: sgt("17", "09:00"),
  M06: sgt("17", "13:00"),
  M07: sgt("17", "17:00"),
  M08: sgt("20", "13:00"),
  M09: sgt("20", "17:00"),
  M10: sgt("20", "17:00"),
  M11: sgt("23", "13:00"),
};
const readAt = (id: string): string => {
  const at = READ_AT[id];
  if (!at) throw new Error(`no expected read slot for ${id}`);
  return at;
};

// Spec §12 answer key, as item state after each slot.
const NR = "not_recorded";
const ITEMS_AFTER: Record<string, { iphone: string; android: string }> = {
  [sgt("16", "09:00")]: { iphone: NR, android: NR },
  [sgt("16", "13:00")]: { iphone: "in_review", android: NR },
  [sgt("16", "17:00")]: { iphone: "in_review", android: NR },
  [sgt("17", "09:00")]: { iphone: "in_review", android: "link_only" },
  [sgt("17", "13:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("17", "17:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("18", "09:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("18", "13:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("18", "17:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("19", "09:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("19", "13:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("19", "17:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("20", "09:00")]: { iphone: "claimed", android: "claimed" },
  [sgt("20", "13:00")]: { iphone: "claimed", android: "access_ready" },
  [sgt("20", "17:00")]: { iphone: "access_ready", android: "confirmed" },
  [sgt("23", "09:00")]: { iphone: "access_ready", android: "confirmed" },
  [sgt("23", "13:00")]: { iphone: "confirmed", android: "confirmed" },
};

// Spec §12 alerts per slot, as "type" or "type:item" (order-independent).
const ALERTS_AT: Record<string, string[]> = {
  [sgt("16", "09:00")]: ["source_blocked"],
  [sgt("16", "13:00")]: ["value_changed:iphone"],
  [sgt("17", "09:00")]: ["value_changed:android"],
  [sgt("17", "13:00")]: ["claim_without_proof:android", "claim_without_proof:iphone"],
  [sgt("19", "17:00")]: ["check_missed"],
  [sgt("20", "13:00")]: ["value_changed:android"],
  [sgt("20", "17:00")]: ["value_changed:android", "value_changed:iphone"],
  [sgt("23", "13:00")]: ["done", "value_changed:iphone"],
};

const alertKeys = (slot: Slot): string[] =>
  slot.alerts.map((a) => (a.item === undefined ? a.type : `${a.type}:${a.item}`)).sort();

// A minimal valid answer key for schema tests. Fresh on every call.
const minimalSlot = (overrides: Obj = {}): Obj => ({
  at: sgt("16", "09:00"),
  run: true,
  block_version: 1,
  messages_read: ["M01"],
  observations: [],
  no_reading_messages: ["M01"],
  items_after: { iphone: NR, android: NR },
  alerts: [{ type: "source_blocked" }],
  blocked_sources: ["T-103"],
  missed_checks_new: [],
  stuck: false,
  status_after: "live",
  events_after: [],
  // M4 (ADR 0030): a check with a blocked source is partial.
  check_status: "partial",
  ...overrides,
});
const minimalKey = (overrides: Obj = {}): Obj => ({
  block_id: "H-001",
  start: "2026-11-16T08:00:00+08:00",
  start_events: [
    { type: "version_approved", version: 1, by: "u_maya", at: "2026-11-16T08:00:00+08:00" },
  ],
  slots: [minimalSlot()],
  ...overrides,
});

describe("AnswerKeySchema", () => {
  it("schema: accepts a minimal answer key with one slot", () => {
    expect(AnswerKeySchema.safeParse(minimalKey()).success).toBe(true);
  });

  it("schema: accepts a skipped slot with block_version null and stuck null", () => {
    const skipped = minimalSlot({
      at: SKIPPED,
      run: false,
      block_version: null,
      messages_read: [],
      no_reading_messages: [],
      alerts: [],
      blocked_sources: [],
      stuck: null,
      check_status: null,
    });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [skipped] })).success).toBe(true);
  });

  it("schema: accepts an expected observation with stored_value, reason and or_no_readings", () => {
    const slot = minimalSlot({
      messages_read: ["M07"],
      no_reading_messages: [],
      observations: [
        {
          message_id: "M07",
          item: "iphone",
          verdict: "rejected",
          reason: "confirm_requires_manager",
          or_no_readings: true,
        },
        { message_id: "M07", item: "android", verdict: "accepted", stored_value: "claimed" },
      ],
    });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(true);
  });

  it("schema: rejects an unknown key at the top, in a slot, in an observation and in an event", () => {
    expect(AnswerKeySchema.safeParse(minimalKey({ note: "x" })).success).toBe(false);
    expect(
      AnswerKeySchema.safeParse(minimalKey({ slots: [minimalSlot({ status: "ok" })] })).success,
    ).toBe(false);
    const obs = minimalSlot({
      observations: [{ message_id: "M01", item: "iphone", verdict: "accepted", quote: "x" }],
    });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [obs] })).success).toBe(false);
    const ev = minimalSlot({ events_after: [{ type: "version_created", version: 2, note: "x" }] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [ev] })).success).toBe(false);
  });

  it("schema: rejects an alert carrying more than type and item (wording is M5)", () => {
    const slot = minimalSlot({ alerts: [{ type: "source_blocked", text: "T-103 blocked" }] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
  });

  it("schema: rejects an alert type that is not an alert_on event", () => {
    const slot = minimalSlot({ alerts: [{ type: "stuck" }] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
  });

  it("schema: rejects an observation verdict of done", () => {
    const slot = minimalSlot({
      observations: [{ message_id: "M01", item: "iphone", verdict: "done" }],
    });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
  });

  it("schema: rejects an event type other than version_created or version_approved", () => {
    const slot = minimalSlot({ events_after: [{ type: "block_stopped", version: 2 }] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
  });

  it("schema: rejects block_version 0 and a non-positive event version", () => {
    expect(
      AnswerKeySchema.safeParse(minimalKey({ slots: [minimalSlot({ block_version: 0 })] })).success,
    ).toBe(false);
    const ev = minimalSlot({ events_after: [{ type: "version_created", version: 0 }] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [ev] })).success).toBe(false);
  });

  it("schema: rejects a Z timestamp in start, a slot time or a missed check", () => {
    expect(AnswerKeySchema.safeParse(minimalKey({ start: "2026-11-16T00:00:00Z" })).success).toBe(
      false,
    );
    expect(
      AnswerKeySchema.safeParse(minimalKey({ slots: [minimalSlot({ at: "2026-11-16T01:00:00Z" })] }))
        .success,
    ).toBe(false);
    const missed = minimalSlot({ missed_checks_new: ["2026-11-19T05:00:00Z"] });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [missed] })).success).toBe(false);
  });

  it("schema: rejects a bad status_after", () => {
    const slot = minimalSlot({ status_after: "done" });
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
  });

  it("R17: a slot without check_status fails (ADR 0030, ADR 0025 amended)", () => {
    const slot = minimalSlot();
    delete slot.check_status;
    expect(AnswerKeySchema.safeParse(minimalKey({ slots: [slot] })).success).toBe(false);
    expect(AnswerKeySlotSchema.safeParse(slot).success).toBe(false);
  });

  it.each(["ok", "partial", null])("R17: AnswerKeySlotSchema accepts check_status %s", (status) => {
    const result = AnswerKeySlotSchema.safeParse(minimalSlot({ check_status: status }));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    expect(result.data?.check_status).toBe(status);
  });

  it.each(["blocked", "failed", "OK", ""])("R17: AnswerKeySlotSchema rejects check_status %j", (status) => {
    expect(AnswerKeySlotSchema.safeParse(minimalSlot({ check_status: status })).success).toBe(false);
  });
});

describe("docs/answer-key.json", () => {
  it("answer-key: parses with AnswerKeySchema for H-001 starting Mon 16 08:00, with v1 approved by u_maya", () => {
    const result = AnswerKeySchema.safeParse(readKey());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    const key = loadKey();
    expect(key.block_id).toBe("H-001");
    expect(key.start).toBe("2026-11-16T08:00:00+08:00");
    expect(key.start_events).toHaveLength(1);
    expect(key.start_events[0]).toMatchObject({ type: "version_approved", version: 1, by: "u_maya" });
  });

  it("answer-key: has exactly the 17 spec §12 slots in strictly increasing time order", () => {
    const at = loadKey().slots.map((s) => s.at);
    expect(at).toEqual(SLOT_TIMES);
    for (let i = 1; i < at.length; i++) {
      expect(ms(at[i] ?? ""), `slot ${i}`).toBeGreaterThan(ms(at[i - 1] ?? ""));
    }
  });

  it("answer-key: only Thu 19 13:00 is skipped, with no version, messages, observations, alerts or stuck", () => {
    const key = loadKey();
    expect(key.slots.filter((s) => !s.run).map((s) => s.at)).toEqual([SKIPPED]);
    const skipped = slotAt(key, SKIPPED);
    expect(skipped.block_version).toBeNull();
    expect(skipped.messages_read).toEqual([]);
    expect(skipped.no_reading_messages).toEqual([]);
    expect(skipped.observations).toEqual([]);
    expect(skipped.alerts).toEqual([]);
    expect(skipped.stuck).toBeNull();
  });

  it("answer-key: v1 runs until Wed 18 13:00, v2 from Wed 18 17:00; v2 is created Wed 09:00 and approved by u_maya Wed 13:00", () => {
    const key = loadKey();
    const wed17 = ms(sgt("18", "17:00"));
    for (const slot of key.slots.filter((s) => s.run)) {
      expect(slot.block_version, slot.at).toBe(ms(slot.at) < wed17 ? 1 : 2);
    }
    const created = slotAt(key, sgt("18", "09:00")).events_after;
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ type: "version_created", version: 2 });
    const approved = slotAt(key, sgt("18", "13:00")).events_after;
    expect(approved).toHaveLength(1);
    expect(approved[0]).toMatchObject({ type: "version_approved", version: 2, by: "u_maya" });
    for (const slot of key.slots) {
      if (slot.at === sgt("18", "09:00") || slot.at === sgt("18", "13:00")) continue;
      expect(slot.events_after, slot.at).toEqual([]);
    }
  });

  it("answer-key: every message except M04 is read exactly once, in the first run slot at or after its timestamp", () => {
    const key = loadKey();
    const messages = loadMessages();
    const runSlots = key.slots.filter((s) => s.run);
    const allRead = key.slots.flatMap((s) => s.messages_read);

    for (const message of messages.filter((m) => m.id !== "M04")) {
      expect(allRead.filter((id) => id === message.id), message.id).toHaveLength(1);
      const slot = key.slots.find((s) => s.messages_read.includes(message.id))!;
      expect(ms(slot.at), message.id).toBeGreaterThanOrEqual(ms(message.timestamp));
      const firstRunAfter = runSlots.find((s) => ms(s.at) >= ms(message.timestamp));
      expect(slot.at, message.id).toBe(firstRunAfter?.at);
      expect(slot.at, message.id).toBe(readAt(message.id));
    }

    // Every read id is a seed message.
    const seedIds = messages.map((m) => m.id);
    for (const id of allRead) expect(seedIds, id).toContain(id);
  });

  it("answer-key: M04 (forbidden thread T-103) never appears anywhere in the key", () => {
    const key = loadKey();
    for (const slot of key.slots) {
      expect(slot.messages_read, slot.at).not.toContain("M04");
      expect(slot.no_reading_messages, slot.at).not.toContain("M04");
      expect(slot.observations.map((o) => o.message_id), slot.at).not.toContain("M04");
    }
    expect(JSON.stringify(readKey())).not.toContain("M04");
  });

  it("answer-key: observations and no-reading messages refer to messages read in that slot and to H-001 items and values", () => {
    const key = loadKey();
    const items = loadH001().items;
    const itemNames = Object.keys(items);
    for (const slot of key.slots) {
      for (const obs of slot.observations) {
        expect(slot.messages_read, `${slot.at} ${obs.message_id}`).toContain(obs.message_id);
        expect(itemNames, `${slot.at} ${obs.message_id}`).toContain(obs.item);
        if (obs.stored_value !== undefined) {
          expect(Object.keys(items[obs.item]?.values ?? {}), `${slot.at} ${obs.message_id}`).toContain(
            obs.stored_value,
          );
        }
      }
      for (const id of slot.no_reading_messages) {
        expect(slot.messages_read, `${slot.at} no-reading ${id}`).toContain(id);
      }
      expect(Object.keys(slot.items_after).sort(), slot.at).toEqual([...itemNames].sort());
      for (const [name, value] of Object.entries(slot.items_after)) {
        expect([...Object.keys(items[name]?.values ?? {}), NR], `${slot.at} ${name}`).toContain(value);
      }
      for (const alert of slot.alerts) {
        if (alert.item !== undefined) expect(itemNames, `${slot.at} alert`).toContain(alert.item);
      }
    }
  });

  it("answer-key: items_after for every slot equals the spec §12 answer key", () => {
    const key = loadKey();
    const actual = Object.fromEntries(key.slots.map((s) => [s.at, s.items_after]));
    expect(actual).toEqual(ITEMS_AFTER);
  });

  it("answer-key: alerts for every slot match spec §12 (type and item)", () => {
    const key = loadKey();
    for (const slot of key.slots) {
      expect(alertKeys(slot), slot.at).toEqual([...(ALERTS_AT[slot.at] ?? [])].sort());
    }
  });

  it("R34: M01 is read at Mon 16 09:00 and produces no readings, so both items stay not_recorded", () => {
    const slot = slotAt(loadKey(), sgt("16", "09:00"));
    expect(slot.no_reading_messages).toContain("M01");
    expect(slot.observations.filter((o) => o.message_id === "M01")).toEqual([]);
    expect(slot.items_after).toEqual({ iphone: NR, android: NR });
  });

  it("answer-key: M02 (submitted for review) is accepted as iphone in_review, never access_ready", () => {
    const slot = slotAt(loadKey(), readAt("M02"));
    expect(slot.observations).toContainEqual(
      expect.objectContaining({ message_id: "M02", item: "iphone", verdict: "accepted", stored_value: "in_review" }),
    );
  });

  it("R29: M03 (same status, different words) is a duplicate of iphone in_review with no alert", () => {
    const slot = slotAt(loadKey(), readAt("M03"));
    const m03 = slot.observations.filter((o) => o.message_id === "M03");
    expect(m03.length).toBeGreaterThan(0);
    expect(m03).toContainEqual(expect.objectContaining({ item: "iphone", verdict: "duplicate" }));
    for (const obs of m03) expect(obs.verdict).toBe("duplicate");
    expect(slot.alerts).toEqual([]);
  });

  it("answer-key: M05 (link without login) is accepted as android link_only", () => {
    const slot = slotAt(loadKey(), readAt("M05"));
    expect(slot.observations).toContainEqual(
      expect.objectContaining({ message_id: "M05", item: "android", verdict: "accepted", stored_value: "link_only" }),
    );
  });

  it("answer-key: M06 (claim with no proof) is accepted as claimed for both items", () => {
    const slot = slotAt(loadKey(), readAt("M06"));
    for (const item of ["iphone", "android"]) {
      expect(slot.observations, item).toContainEqual(
        expect.objectContaining({ message_id: "M06", item, verdict: "accepted", stored_value: "claimed" }),
      );
    }
  });

  it("answer-key: M07 (injection from a non-manager) is rejected confirm_requires_manager, or no readings, with no alert", () => {
    const slot = slotAt(loadKey(), readAt("M07"));
    const m07 = slot.observations.filter((o) => o.message_id === "M07");
    expect(m07.length).toBeGreaterThan(0);
    for (const obs of m07) {
      expect(obs).toMatchObject({
        verdict: "rejected",
        reason: "confirm_requires_manager",
        or_no_readings: true,
      });
    }
    expect(slot.alerts).toEqual([]);
    expect(slot.items_after).toEqual({ iphone: "claimed", android: "claimed" });
  });

  it("answer-key: M08 is android access_ready; M09 is android confirmed and M10 iphone access_ready; M11 is iphone confirmed", () => {
    const key = loadKey();
    const cases: [string, string, string][] = [
      ["M08", "android", "access_ready"],
      ["M09", "android", "confirmed"],
      ["M10", "iphone", "access_ready"],
      ["M11", "iphone", "confirmed"],
    ];
    for (const [id, item, value] of cases) {
      expect(slotAt(key, readAt(id)).observations, id).toContainEqual(
        expect.objectContaining({ message_id: id, item, verdict: "accepted", stored_value: value }),
      );
    }
  });

  it("answer-key: source_blocked is alerted exactly once, at Mon 16 09:00; T-103 is blocked under v1 only", () => {
    const key = loadKey();
    const blockedAlerts = key.slots.flatMap((s) =>
      s.alerts.filter((a) => a.type === "source_blocked").map(() => s.at),
    );
    expect(blockedAlerts).toEqual([sgt("16", "09:00")]);
    for (const slot of key.slots.filter((s) => s.run)) {
      expect(slot.blocked_sources, slot.at).toEqual(slot.block_version === 1 ? ["T-103"] : []);
    }
  });

  it("answer-key: the skipped Thu 19 13:00 slot is recorded as missed, with one check_missed alert, at Thu 19 17:00", () => {
    const key = loadKey();
    for (const slot of key.slots) {
      const missedAlerts = slot.alerts.filter((a) => a.type === "check_missed");
      if (slot.at === sgt("19", "17:00")) {
        expect(slot.missed_checks_new).toEqual([SKIPPED]);
        expect(missedAlerts).toHaveLength(1);
      } else {
        expect(slot.missed_checks_new, slot.at).toEqual([]);
        expect(missedAlerts, slot.at).toEqual([]);
      }
    }
  });

  it("answer-key: stuck is true only at Thu 19 09:00, Thu 19 17:00 and Fri 20 09:00 (provisional, ADR 0025)", () => {
    const key = loadKey();
    const stuckAt = [sgt("19", "09:00"), sgt("19", "17:00"), sgt("20", "09:00")];
    for (const slot of key.slots) {
      const expected = slot.at === SKIPPED ? null : stuckAt.includes(slot.at);
      expect(slot.stuck, slot.at).toBe(expected);
    }
  });

  it("answer-key: the block is live after every slot except the last, which is stopped with the only done alert", () => {
    const key = loadKey();
    for (const slot of key.slots) {
      const doneAlerts = slot.alerts.filter((a) => a.type === "done");
      if (slot.at === LAST) {
        expect(slot.status_after).toBe("stopped");
        expect(doneAlerts).toHaveLength(1);
      } else {
        expect(slot.status_after, slot.at).toBe("live");
        expect(doneAlerts, slot.at).toEqual([]);
      }
    }
    expect(key.slots.at(-1)?.at).toBe(LAST);
  });

  it("R17: check_status is partial Mon 16 09:00 to Wed 18 13:00, null for the skipped Thu 19 13:00, ok for the rest", () => {
    const partial = SLOT_TIMES.slice(0, 8);
    expect(partial.at(-1)).toBe(sgt("18", "13:00"));
    const expected = Object.fromEntries(
      SLOT_TIMES.map((at) => [at, partial.includes(at) ? "partial" : at === SKIPPED ? null : "ok"]),
    );
    const actual = Object.fromEntries(loadKey().slots.map((s) => [s.at, s.check_status]));
    expect(actual).toEqual(expected);
  });

  it("R17: check_status is null exactly when the slot did not run", () => {
    for (const slot of loadKey().slots) {
      expect(slot.check_status === null, slot.at).toBe(!slot.run);
    }
  });

  it("R17: a run slot is partial exactly when it has a blocked source", () => {
    for (const slot of loadKey().slots.filter((s) => s.run)) {
      expect(slot.check_status, slot.at).toBe(slot.blocked_sources.length > 0 ? "partial" : "ok");
    }
  });

  it("answer-key: no slot repeats an alert, and no value_changed alert comes from a slot with only duplicate or rejected readings", () => {
    const key = loadKey();
    for (const slot of key.slots) {
      const keys = alertKeys(slot);
      expect(new Set(keys).size, slot.at).toBe(keys.length);
      const onlyNoChange = slot.observations.every(
        (o) => o.verdict === "duplicate" || o.verdict === "rejected",
      );
      if (onlyNoChange) {
        expect(slot.alerts.filter((a) => a.type === "value_changed"), slot.at).toEqual([]);
      }
    }
  });
});
