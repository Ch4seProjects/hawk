import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  BlockSchema,
  PersonSchema,
  ThreadSchema,
  type Block,
  type Person,
  type Thread,
} from "@/lib/schemas";

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

// Read a seed file fresh for each call, so tests stay independent.
const readSeed = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(SEED_DIR, file), "utf8"));

const readH001 = (): unknown => readSeed(path.join("blocks", "H-001.v1.json"));
const readH002 = (): unknown => readSeed(path.join("blocks", "H-002.v1.json"));
const loadH001 = (): Block => BlockSchema.parse(readH001());
const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));
const loadThreads = (): Thread[] => z.array(ThreadSchema).parse(readSeed("threads.json"));

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Spec §1: the one manager request this build serves.
const REQUEST_SENTENCE = "Tell me when I can test both of our mobile apps.";

// Spec §7 H-001 block, verbatim (status in_review, not yet approved).
const EXPECTED_H001 = {
  id: "H-001",
  version: 1,
  request: "Tell me when I can test both of our mobile apps.",
  requested_by: "u_maya",
  status: "in_review",
  approved_by: null,
  approved_at: null,
  visible_to: ["u_maya", "u_leo"],
  title: "Mobile apps test readiness",
  goal: "Maya has confirmed in the thread that she can log in and test both the iPhone and Android builds.",
  not_counted: [
    "build submitted for store or beta review",
    "build uploaded but still processing",
    "a test link posted without a login",
    "someone other than Maya saying the apps are done",
  ],
  sources: ["T-101", "T-102", "T-103"],
  people_who_count: ["u_maya", "u_raj", "u_kim"],
  items: {
    iphone: {
      label: "iPhone app",
      values: {
        in_review: { requires: [] },
        link_only: { requires: ["url"] },
        access_ready: { requires: ["url", "login"] },
        claimed: { requires: [] },
        confirmed: { author_in: ["u_maya"] },
      },
    },
    android: {
      label: "Android app",
      values: {
        in_review: { requires: [] },
        link_only: { requires: ["url"] },
        access_ready: { requires: ["url", "login"] },
        claimed: { requires: [] },
        confirmed: { author_in: ["u_maya"] },
      },
    },
  },
  done_when: {
    all: [
      { item: "iphone", is: "confirmed" },
      { item: "android", is: "confirmed" },
    ],
  },
  alert_on: ["value_changed", "claim_without_proof", "source_blocked", "check_missed", "done", "expired"],
  check_times: { days: [1, 2, 3, 4, 5], times: ["09:00", "13:00", "17:00"] },
  stuck_after_days: 2,
  stop_when: "done_or_expired",
  expires_on: "2026-12-18",
  stop_reason: null,
};

describe("seed blocks/H-001.v1.json", () => {
  it("seed: H-001.v1 parses with BlockSchema and deep-equals the spec §7 block", () => {
    const raw = readH001();
    expect(BlockSchema.safeParse(raw).success).toBe(true);
    expect(raw).toEqual(EXPECTED_H001);
    expect(loadH001()).toEqual(EXPECTED_H001);
  });

  it('seed: H-001.v1 has title "Mobile apps test readiness" (plan M8 decision 11)', () => {
    expect((readH001() as Record<string, unknown>).title).toBe("Mobile apps test readiness");
    expect(loadH001().title).toBe("Mobile apps test readiness");
  });

  it("R12: H-001 request is stored exactly as written in spec §1", () => {
    expect(loadH001().request).toBe(REQUEST_SENTENCE);
  });

  it("seed: H-001 is version 1, in_review, and not yet approved", () => {
    const h001 = loadH001();
    expect(h001.version).toBe(1);
    expect(h001.status).toBe("in_review");
    expect(h001.approved_by).toBeNull();
    expect(h001.approved_at).toBeNull();
  });

  it("seed: every person id in H-001 (requested_by, visible_to, people_who_count, author_in) is in people.json", () => {
    const h001 = loadH001();
    const personIds = loadPeople().map((p) => p.id);
    const authorIn = Object.values(h001.items).flatMap((item) =>
      Object.values(item.values).flatMap((rule) => rule.author_in ?? []),
    );
    // Sanity: the confirmed rules must contribute at least one author_in id.
    expect(authorIn.length).toBeGreaterThan(0);
    const referenced = [h001.requested_by, ...h001.visible_to, ...h001.people_who_count, ...authorIn];
    for (const id of referenced) {
      expect(personIds, `person ${id}`).toContain(id);
    }
  });

  it("R36: H-001 alert_on lists all six events, with expired appended last (ADR 0033)", () => {
    expect(loadH001().alert_on).toEqual([
      "value_changed",
      "claim_without_proof",
      "source_blocked",
      "check_missed",
      "done",
      "expired",
    ]);
  });

  it("seed: every H-001 source is a thread in threads.json", () => {
    const threadIds = loadThreads().map((t) => t.id);
    for (const source of loadH001().sources) {
      expect(threadIds, `source ${source}`).toContain(source);
    }
  });
});

describe("seed blocks/H-002.v1.json (vague block, ADR 0022)", () => {
  it("seed: H-002.v1 is a JSON object with id H-002, version 1 and status draft", () => {
    const raw = readH002();
    expect(isPlainObject(raw)).toBe(true);
    expect(raw).toMatchObject({ id: "H-002", version: 1, status: "draft" });
  });

  it('seed: H-002 has title "Apps follow-up" (plan M8 decision 11)', () => {
    expect((readH002() as Record<string, unknown>).title).toBe("Apps follow-up");
  });

  it("seed: H-002 has the ADR 0022 request, goal and sources", () => {
    expect(readH002()).toMatchObject({
      request: "Keep an eye on the mobile apps for me.",
      goal: "Keep an eye on the apps and follow up soon.",
      sources: ["T-101", "T-102", "T-103", "T-104", "mobile release"],
    });
  });

  it("seed: H-002 has exactly one item apps with a single value ready", () => {
    const raw = readH002() as Record<string, unknown>;
    expect(raw.items).toEqual({
      apps: { label: expect.any(String), values: { ready: { requires: [] } } },
    });
    const label = (raw.items as { apps: { label: string } }).apps.label;
    expect(label.length).toBeGreaterThan(0);
  });

  it("seed: H-002 done_when references the undefined item website", () => {
    expect((readH002() as Record<string, unknown>).done_when).toEqual({
      all: [{ item: "website", is: "ready" }],
    });
  });

  it("R36: H-002 alert_on is unchanged: the original five events, no expired (ADR 0033)", () => {
    expect((readH002() as Record<string, unknown>).alert_on).toEqual([
      "value_changed",
      "claim_without_proof",
      "source_blocked",
      "check_missed",
      "done",
    ]);
  });

  it("seed: H-002 has no expires_on key", () => {
    const raw = readH002();
    expect(isPlainObject(raw)).toBe(true);
    expect(Object.hasOwn(raw as object, "expires_on")).toBe(false);
  });

  it("seed: H-002 fails BlockSchema and the only issue is at path expires_on (ADR 0023)", () => {
    const result = BlockSchema.safeParse(readH002());
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path)).toEqual([["expires_on"]]);
  });

  it("seed: H-002 with expires_on added parses with BlockSchema (every other field is shape-valid)", () => {
    const raw = readH002() as Record<string, unknown>;
    const result = BlockSchema.safeParse({ ...raw, expires_on: "2026-12-18" });
    expect(result.success).toBe(true);
  });
});
