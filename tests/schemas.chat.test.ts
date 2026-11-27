import { describe, it, expect } from "vitest";
import {
  SgtTimestamp,
  IsoDate,
  PersonSchema,
  ThreadSchema,
  MessageSchema,
  type Person,
  type Thread,
  type ChatMessage,
} from "@/lib/schemas";

// Small local factories: each test builds its own fresh object.
const person = (overrides: Record<string, unknown> = {}) => ({
  id: "u_maya",
  name: "Maya Tan",
  role: "manager",
  in_chat: true,
  uses_hawk: true,
  ...overrides,
});

const thread = (overrides: Record<string, unknown> = {}) => ({
  id: "T-101",
  name: "#mobile-releases",
  access: "allowed",
  ...overrides,
});

const message = (overrides: Record<string, unknown> = {}) => ({
  id: "M01",
  thread_id: "T-101",
  author_id: "u_raj",
  timestamp: "2026-11-16T08:40:00+08:00",
  text: "Kicking off release prep for both apps today.",
  ...overrides,
});

const omit = (obj: Record<string, unknown>, key: string) => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

describe("SgtTimestamp", () => {
  it("schema: accepts an ISO timestamp with a +08:00 offset", () => {
    expect(SgtTimestamp.safeParse("2026-11-16T08:40:00+08:00").success).toBe(true);
  });

  it.each([
    ["a Z (UTC) timestamp", "2026-11-16T00:40:00Z"],
    ["a +00:00 offset", "2026-11-16T08:40:00+00:00"],
    ["no offset at all", "2026-11-16T08:40:00"],
    ["text that is not a date", "not a date"],
    ["an impossible month and day", "2026-13-40T08:40:00+08:00"],
  ])("schema: rejects %s", (_label, value) => {
    expect(SgtTimestamp.safeParse(value).success).toBe(false);
  });
});

describe("IsoDate", () => {
  it("schema: accepts a YYYY-MM-DD date", () => {
    expect(IsoDate.safeParse("2026-12-18").success).toBe(true);
  });

  it.each([
    ["a full timestamp", "2026-12-18T00:00:00+08:00"],
    ["a DD/MM/YYYY date", "18/12/2026"],
    ["an impossible calendar date", "2026-02-30"],
  ])("schema: rejects %s", (_label, value) => {
    expect(IsoDate.safeParse(value).success).toBe(false);
  });
});

describe("PersonSchema", () => {
  it("schema: accepts a valid person", () => {
    const parsed = PersonSchema.parse(person());
    const typed: Person = parsed;
    expect(typed).toEqual(person());
  });

  it.each(["manager", "coordinator", "dev_lead", "developer"])(
    "schema: accepts role %s",
    (role) => {
      expect(PersonSchema.safeParse(person({ role })).success).toBe(true);
    },
  );

  it("schema: rejects a person with an unknown key", () => {
    expect(PersonSchema.safeParse(person({ email: "maya@example.test" })).success).toBe(false);
  });

  it.each(["id", "name", "role", "in_chat", "uses_hawk"])(
    "schema: rejects a person missing %s",
    (key) => {
      expect(PersonSchema.safeParse(omit(person(), key)).success).toBe(false);
    },
  );

  it("schema: rejects a role outside the four allowed roles", () => {
    expect(PersonSchema.safeParse(person({ role: "dev lead" })).success).toBe(false);
    expect(PersonSchema.safeParse(person({ role: "admin" })).success).toBe(false);
  });

  it("schema: rejects in_chat or uses_hawk given as a string", () => {
    expect(PersonSchema.safeParse(person({ in_chat: "yes" })).success).toBe(false);
    expect(PersonSchema.safeParse(person({ uses_hawk: "no" })).success).toBe(false);
  });
});

describe("ThreadSchema", () => {
  it("schema: accepts an allowed thread and a forbidden thread", () => {
    const allowed: Thread = ThreadSchema.parse(thread());
    const forbidden: Thread = ThreadSchema.parse(
      thread({ id: "T-103", name: "#leads-private", access: "forbidden" }),
    );
    expect(allowed.access).toBe("allowed");
    expect(forbidden.access).toBe("forbidden");
  });

  it("schema: rejects an access value other than allowed or forbidden", () => {
    expect(ThreadSchema.safeParse(thread({ access: "blocked" })).success).toBe(false);
    expect(ThreadSchema.safeParse(thread({ access: true })).success).toBe(false);
  });

  it("schema: rejects a thread missing access", () => {
    expect(ThreadSchema.safeParse(omit(thread(), "access")).success).toBe(false);
  });

  it("schema: rejects a thread with an unknown key", () => {
    expect(ThreadSchema.safeParse(thread({ members: ["u_maya"] })).success).toBe(false);
  });
});

describe("MessageSchema", () => {
  it("schema: accepts a valid message", () => {
    const parsed: ChatMessage = MessageSchema.parse(message());
    expect(parsed).toEqual(message());
  });

  it("schema: rejects a message with a Z timestamp", () => {
    expect(
      MessageSchema.safeParse(message({ timestamp: "2026-11-16T00:40:00Z" })).success,
    ).toBe(false);
  });

  it("schema: rejects a message with empty text", () => {
    expect(MessageSchema.safeParse(message({ text: "" })).success).toBe(false);
  });

  it("schema: rejects a message with an unknown key", () => {
    expect(MessageSchema.safeParse(message({ reactions: [] })).success).toBe(false);
  });

  it.each(["id", "thread_id", "author_id", "timestamp", "text"])(
    "schema: rejects a message missing %s",
    (key) => {
      expect(MessageSchema.safeParse(omit(message(), key)).success).toBe(false);
    },
  );
});
