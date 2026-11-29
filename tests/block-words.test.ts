import { describe, expect, it } from "vitest";
import {
  andList,
  dateWords,
  daysWords,
  doneWhenWords,
  fieldWords,
  personName,
  scheduleWords,
  sourceWords,
  stageNeeds,
  valueWords,
} from "@/app/components/block-words";
import type { Block, Person, ProofRule, Thread } from "@/lib/schemas";

// Review page redesign (2026-11-29, ADR 0035 "Review page redesign"): a block
// version in plain words for a non-technical manager. Pure helpers in
// `app/components/block-words.ts`.

const people: Person[] = [
  { id: "u_maya", name: "Maya Tan", role: "manager", in_chat: true, uses_hawk: true },
  { id: "u_leo", name: "Leo Cruz", role: "coordinator", in_chat: true, uses_hawk: true },
  { id: "u_raj", name: "Raj Patel", role: "dev_lead", in_chat: true, uses_hawk: false },
];

const threads: Thread[] = [
  { id: "T-101", name: "#mobile-releases", access: "allowed" },
  { id: "T-103", name: "#leads-private", access: "forbidden" },
];

const items: Block["items"] = {
  iphone: { label: "iPhone app", values: { confirmed: { author_in: ["u_maya"] } } },
  android: { label: "Android app", values: { confirmed: { author_in: ["u_maya"] } } },
};

describe("block words: names and lists", () => {
  it("review: a person id reads as their name; an unknown id stays as it is", () => {
    expect(personName(people, "u_maya")).toBe("Maya Tan");
    expect(personName(people, "u_nobody")).toBe("u_nobody");
  });

  it.each([
    [[], ""],
    [["A"], "A"],
    [["A", "B"], "A and B"],
    [["A", "B", "C"], "A, B and C"],
  ])("review: andList(%j) is %j", (parts, expected) => {
    expect(andList(parts)).toBe(expected);
  });
});

describe("block words: sources (R16, R17)", () => {
  it("review: a readable thread reads as its channel name", () => {
    expect(sourceWords(threads, "T-101")).toEqual({ id: "T-101", label: "#mobile-releases", problem: null });
  });

  it("review: a forbidden thread is flagged forbidden", () => {
    expect(sourceWords(threads, "T-103")).toEqual({ id: "T-103", label: "#leads-private", problem: "forbidden" });
  });

  it("review: a thread not in the chat keeps its id and is flagged not found", () => {
    expect(sourceWords(threads, "T-104")).toEqual({ id: "T-104", label: "T-104", problem: "not_found" });
  });
});

describe("block words: stages (R25–R27)", () => {
  const cases: [string, ProofRule, string][] = [
    ["in_review", {}, "a message saying so"],
    ["in_review", { requires: [] }, "a message saying so"],
    ["link_only", { requires: ["url"] }, "needs a link"],
    ["access_ready", { requires: ["url", "login"] }, "needs a link and a login"],
    ["other", { requires: ["login"] }, "needs a login"],
    ["confirmed", { author_in: ["u_maya"] }, "only Maya Tan can confirm"],
    ["signed_off", { author_in: ["u_maya", "u_leo"] }, "only Maya Tan and Leo Cruz can set it"],
    ["access_ready", { requires: ["url"], author_in: ["u_maya"] }, "needs a link; only Maya Tan can set it"],
    ["claimed", {}, "“done” with no proof (flagged to you)"],
  ];
  it.each(cases)("review: stage %s with %j reads %j", (key, rule, expected) => {
    expect(stageNeeds(key, rule, people)).toBe(expected);
  });
});

describe("block words: schedule and dates (ADR 0010)", () => {
  it.each([
    [[1, 2, 3, 4, 5], "Mon–Fri"],
    [[5, 1, 3, 2, 4, 1], "Mon–Fri"],
    [[1, 3], "Mon and Wed"],
    [[1, 2], "Mon and Tue"],
    [[1, 2, 3, 5], "Mon–Wed and Fri"],
    [[6, 7], "Sat and Sun"],
    [[], ""],
  ])("review: days %j read %j", (days, expected) => {
    expect(daysWords(days)).toBe(expected);
  });

  it("review: H-001's check times read as one sentence", () => {
    expect(scheduleWords({ days: [1, 2, 3, 4, 5], times: ["09:00", "13:00", "17:00"] })).toBe(
      "Checks Mon–Fri at 09:00, 13:00 and 17:00 (Singapore)",
    );
  });

  it("review: an expiry date reads as a Singapore calendar date; a bad one stays as it is", () => {
    expect(dateWords("2026-12-18")).toBe("Fri 18 Dec 2026");
    expect(dateWords("not-a-date")).toBe("not-a-date");
  });
});

describe("block words: done when and changed fields", () => {
  it("review: done_when reads as each item and its stage", () => {
    const block = {
      items,
      done_when: { all: [{ item: "iphone", is: "confirmed" }, { item: "android", is: "confirmed" }] },
    };
    expect(doneWhenWords(block)).toBe("iPhone app is confirmed and Android app is confirmed");
  });

  it("review: changed fields read as the sheet names them", () => {
    expect(fieldWords("request", items)).toBe("The request");
    expect(fieldWords("sources", items)).toBe("Where Hawk looks");
    expect(fieldWords("not_counted", items)).toBe("Doesn't count");
    expect(fieldWords("items.iphone", items)).toBe("What Hawk tracks: iPhone app");
    expect(fieldWords("items.watch", items)).toBe("What Hawk tracks: watch");
    expect(fieldWords("unknown_field", items)).toBe("unknown_field");
  });

  it("review: changed values read in words (the Wednesday edit removes #leads-private)", () => {
    const ctx = { people, threads, items };
    expect(valueWords("sources", "T-103", ctx)).toBe("#leads-private (Hawk can't read it)");
    expect(valueWords("sources", "T-104", ctx)).toBe("T-104 (not found in the chat)");
    expect(valueWords("sources", "T-101", ctx)).toBe("#mobile-releases");
    expect(valueWords("visible_to", "u_leo", ctx)).toBe("Leo Cruz");
    expect(valueWords("alert_on", "claim_without_proof", ctx)).toBe("claims without proof");
    expect(valueWords("expires_on", "2026-12-18", ctx)).toBe("Fri 18 Dec 2026");
    expect(valueWords("stuck_after_days", 1, ctx)).toBe("1 day with no change");
    expect(valueWords("stuck_after_days", 2, ctx)).toBe("2 days with no change");
    expect(valueWords("check_times", { days: [1, 3], times: ["09:00"] }, ctx)).toBe("Checks Mon and Wed at 09:00 (Singapore)");
    expect(valueWords("not_counted", "a developer saying it works on their own device", ctx)).toBe(
      "a developer saying it works on their own device",
    );
    expect(valueWords("goal", null, ctx)).toBe("none");
  });
});
