import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INVALID_AI_OUTPUT } from "@/lib/schemas";
import { checkStatusText, codeParts, reasonText, titleCase } from "@/app/components/format";

// Milestone 8 ux-review fixes (spec §11 History; §8 R9; ADR 0035): plain words
// on the History page and in lint results. `app/components/format.ts` gains
// - `reasonText(code)`: an observation's reason code as one plain sentence;
//   an unknown code falls back to the code with underscores as spaces.
// - `checkStatusText(status)`: a check's `ok` / `partial` status in words.
// - `codeParts(text)`: a lint message split on paired backticks, so the page
//   can show field names as code; an unpaired backtick stays literal text.
// Pure string helpers; no time, no files (except the test's own read of
// lib/checks.ts to list every reason code it can return).

const ROOT = path.resolve(__dirname, "..");

/** Every reason code `lib/checks.ts` passes to `refuse(verdict, reason)`. */
const checkReasonCodes = (): string[] => {
  const source = fs.readFileSync(path.join(ROOT, "lib", "checks.ts"), "utf8");
  const codes = [...source.matchAll(/refuse\(\s*"[a-z_]+"\s*,\s*"([a-z_]+)"\s*\)/g)].map((m) => m[1]!);
  return [...new Set(codes)];
};

// --- reasonText --------------------------------------------------------------

describe("reasonText", () => {
  const cases: Array<[string, string]> = [
    ["quote_not_found", "The quote is not in the message word for word."],
    ["author_not_counted", "The author is not one of the people who count for this block."],
    ["value_not_allowed", "The value is not one this item allows."],
    ["confirm_requires_manager", "Only the manager can confirm this."],
    ["proof_missing", "The message lacks the proof this value needs, and the item can't be claimed."],
    ["would_downgrade", "A claim can't replace a value that was already proven."],
    ["confirmed_is_final", "The item is already confirmed; confirmed is final."],
    ["invalid_ai_output", "The AI output failed the schema, so nothing was read."],
  ];

  for (const [code, sentence] of cases) {
    it(`history: ${code} reads "${sentence}"`, () => {
      expect(reasonText(code)).toBe(sentence);
    });
  }

  it("history: an unknown code falls back to the code with underscores as spaces", () => {
    expect(reasonText("some_new_code")).toBe("some new code");
  });

  it("history: every reason code lib/checks.ts can return, and invalid_ai_output, has a real sentence", () => {
    const codes = [...checkReasonCodes(), INVALID_AI_OUTPUT];
    expect(codes.length).toBeGreaterThanOrEqual(8);
    for (const code of codes) {
      const text = reasonText(code);
      expect(text, code).not.toBe(code.replaceAll("_", " "));
      expect(text, code).not.toBe(code);
      expect(text.length, code).toBeGreaterThan(0);
    }
  });
});

// --- checkStatusText ---------------------------------------------------------

describe("checkStatusText", () => {
  it("history: ok reads as every source was read", () => {
    expect(checkStatusText("ok")).toBe("ok: every source was read");
  });

  it("history: partial reads as a blocked source or failed AI call, retried next check", () => {
    expect(checkStatusText("partial")).toBe(
      "partial: a source was blocked or an AI call failed; unread messages are tried again next check",
    );
  });
});

// --- codeParts ---------------------------------------------------------------

describe("codeParts", () => {
  it("R9: splits a lint message on paired backticks into text and code parts", () => {
    expect(codeParts("Set an expiry date (`expires_on`), as YYYY-MM-DD.")).toEqual([
      { code: false, text: "Set an expiry date (" },
      { code: true, text: "expires_on" },
      { code: false, text: "), as YYYY-MM-DD." },
    ]);
  });

  it("R9: text with no backticks is one non-code part", () => {
    expect(codeParts("Add at least one source thread.")).toEqual([
      { code: false, text: "Add at least one source thread." },
    ]);
  });

  it("R9: an unpaired trailing backtick stays as literal text in a non-code part", () => {
    const parts = codeParts("Fix `items` and then `");
    expect(parts).toEqual([
      { code: false, text: "Fix " },
      { code: true, text: "items" },
      { code: false, text: " and then `" },
    ]);
    expect(parts.filter((p) => p.code).map((p) => p.text)).toEqual(["items"]);
  });

  it("R9: never returns empty-text parts", () => {
    for (const text of ["`expires_on` is missing.", "Check `sources`", "`a``b`", "Plain."]) {
      const parts = codeParts(text);
      expect(parts.length, text).toBeGreaterThan(0);
      for (const part of parts) expect(part.text, text).not.toBe("");
      expect(parts.map((p) => p.text).join(""), text).toBe(text.replaceAll("`", ""));
    }
  });

  it("R9: a message that starts and ends with code has no empty parts around it", () => {
    expect(codeParts("`expires_on` must be `YYYY-MM-DD`")).toEqual([
      { code: true, text: "expires_on" },
      { code: false, text: " must be " },
      { code: true, text: "YYYY-MM-DD" },
    ]);
  });
});

// Card redesign (2026-11-29): card titles show in title case. Display only; the stored title is unchanged.
describe("titleCase", () => {
  it.each([
    ["Mobile apps test readiness", "Mobile Apps Test Readiness"],
    ["Apps follow-up", "Apps Follow-Up"],
    ["Untitled draft", "Untitled Draft"],
    ["state of the apps", "State of the Apps"],
    ["the apps to test for", "The Apps to Test For"],
  ])("dashboard: titleCase(%j) is %j", (input, expected) => {
    expect(titleCase(input)).toBe(expected);
  });

  it("dashboard: titleCase leaves words with inner capitals as written (iOS, QA, T-101)", () => {
    expect(titleCase("iOS and QA check on T-101")).toBe("iOS and QA Check on T-101");
  });

  it("dashboard: titleCase keeps the spacing as written", () => {
    expect(titleCase(" Apps  follow-up ")).toBe(" Apps  Follow-Up ");
  });
});
