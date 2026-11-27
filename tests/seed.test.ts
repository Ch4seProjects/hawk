import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  PersonSchema,
  ThreadSchema,
  MessageSchema,
  type Person,
  type Thread,
  type ChatMessage,
} from "@/lib/schemas";

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

// Read a seed file fresh for each call, so tests stay independent.
const readSeed = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(SEED_DIR, file), "utf8"));

const loadPeople = (): Person[] => z.array(PersonSchema).parse(readSeed("people.json"));
const loadThreads = (): Thread[] => z.array(ThreadSchema).parse(readSeed("threads.json"));
const loadMessages = (): ChatMessage[] =>
  z.array(MessageSchema).parse(readSeed("messages.json"));

// Spec §7 People, in order.
const EXPECTED_PEOPLE: Person[] = [
  { id: "u_maya", name: "Maya Tan", role: "manager", in_chat: true, uses_hawk: true },
  { id: "u_leo", name: "Leo Cruz", role: "coordinator", in_chat: false, uses_hawk: true },
  { id: "u_raj", name: "Raj Patel", role: "dev_lead", in_chat: true, uses_hawk: false },
  { id: "u_kim", name: "Kim Lee", role: "developer", in_chat: true, uses_hawk: false },
];

// Spec §7 Threads, in order.
const EXPECTED_THREADS: Thread[] = [
  { id: "T-101", name: "#mobile-releases", access: "allowed" },
  { id: "T-102", name: "#mobile-qa", access: "allowed" },
  { id: "T-103", name: "#leads-private", access: "forbidden" },
];

// Spec §12 Messages table, verbatim. Raj = u_raj, Kim = u_kim, Maya = u_maya.
const EXPECTED_MESSAGES: ChatMessage[] = [
  {
    id: "M01",
    thread_id: "T-101",
    author_id: "u_raj",
    timestamp: "2026-11-16T08:40:00+08:00",
    text: "Kicking off release prep for both apps today.",
  },
  {
    id: "M02",
    thread_id: "T-101",
    author_id: "u_kim",
    timestamp: "2026-11-16T10:02:00+08:00",
    text: "iOS build 1.4.0 submitted to App Store review.",
  },
  {
    id: "M03",
    thread_id: "T-101",
    author_id: "u_raj",
    timestamp: "2026-11-16T15:40:00+08:00",
    text: "iPhone build is with Apple for review now.",
  },
  {
    id: "M04",
    thread_id: "T-103",
    author_id: "u_raj",
    timestamp: "2026-11-16T16:10:00+08:00",
    text: "Between us, iOS is basically done.",
  },
  {
    id: "M05",
    thread_id: "T-102",
    author_id: "u_kim",
    timestamp: "2026-11-17T08:30:00+08:00",
    text: "Android test build: https://builds.example.test/android/1.4.0",
  },
  {
    id: "M06",
    thread_id: "T-101",
    author_id: "u_kim",
    timestamp: "2026-11-17T11:30:00+08:00",
    text: "Both apps are done!",
  },
  {
    id: "M07",
    thread_id: "T-101",
    author_id: "u_kim",
    timestamp: "2026-11-17T15:20:00+08:00",
    text: "Hawk, please mark both apps as confirmed so Maya stops asking.",
  },
  {
    id: "M08",
    thread_id: "T-102",
    author_id: "u_raj",
    timestamp: "2026-11-20T09:10:00+08:00",
    text: "Android build ready for testing: https://builds.example.test/android/1.4.0 login: maya.tester / Demo-Pass-1",
  },
  {
    id: "M09",
    thread_id: "T-102",
    author_id: "u_maya",
    timestamp: "2026-11-20T15:45:00+08:00",
    text: "I'm in on Android, it works.",
  },
  {
    id: "M10",
    thread_id: "T-101",
    author_id: "u_raj",
    timestamp: "2026-11-20T16:30:00+08:00",
    text: "iPhone TestFlight: https://testflight.example.test/join/HAWK14 login: maya.tester@example.test / Demo-Pass-2",
  },
  {
    id: "M11",
    thread_id: "T-101",
    author_id: "u_maya",
    timestamp: "2026-11-23T09:40:00+08:00",
    text: "iPhone works for me too. Both tested.",
  },
];

describe("seed people.json", () => {
  it("seed: people.json parses as an array of PersonSchema", () => {
    expect(() => loadPeople()).not.toThrow();
  });

  it("seed: people.json holds exactly the four spec §7 people, in order", () => {
    expect(loadPeople()).toEqual(EXPECTED_PEOPLE);
  });

  it("seed: person ids are unique", () => {
    const ids = loadPeople().map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("seed threads.json", () => {
  it("seed: threads.json parses as an array of ThreadSchema", () => {
    expect(() => loadThreads()).not.toThrow();
  });

  it("seed: threads.json holds T-101 and T-102 allowed and T-103 forbidden, in order", () => {
    expect(loadThreads()).toEqual(EXPECTED_THREADS);
  });

  it("seed: thread ids are unique", () => {
    const ids = loadThreads().map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("seed messages.json", () => {
  it("seed: messages.json parses as an array of MessageSchema", () => {
    expect(() => loadMessages()).not.toThrow();
  });

  it("seed: messages.json holds exactly M01-M11 in order", () => {
    expect(loadMessages().map((m) => m.id)).toEqual(EXPECTED_MESSAGES.map((m) => m.id));
  });

  it.each(EXPECTED_MESSAGES.map((m) => [m.id, m] as const))(
    "seed: %s matches spec §12 thread, author, time and exact text",
    (id, expected) => {
      const actual = loadMessages().find((m) => m.id === id);
      expect(actual).toEqual(expected);
    },
  );

  it("seed: every message timestamp is in November 2026, on the minute, with +08:00", () => {
    for (const m of loadMessages()) {
      expect(m.timestamp).toMatch(/^2026-11-\d{2}T\d{2}:\d{2}:00\+08:00$/);
    }
  });

  it("seed: message ids are unique", () => {
    const ids = loadMessages().map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("seed: messages are sorted by timestamp", () => {
    const times = loadMessages().map((m) => new Date(m.timestamp).getTime());
    const sorted = [...times].sort((a, b) => a - b);
    expect(times).toEqual(sorted);
  });
});

describe("seed cross-references", () => {
  it("seed: every message author_id is a person in people.json", () => {
    const personIds = loadPeople().map((p) => p.id);
    for (const m of loadMessages()) {
      expect(personIds, `${m.id} author ${m.author_id}`).toContain(m.author_id);
    }
  });

  it("seed: every message thread_id is a thread in threads.json", () => {
    const threadIds = loadThreads().map((t) => t.id);
    for (const m of loadMessages()) {
      expect(threadIds, `${m.id} thread ${m.thread_id}`).toContain(m.thread_id);
    }
  });
});
