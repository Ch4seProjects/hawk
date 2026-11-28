import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  BlockSchema,
  MessageSchema,
  ReadingsSchema,
  type Block,
  type ChatMessage,
  type ItemState,
} from "@/lib/schemas";
import { checkReading } from "@/lib/checks";

// Plan milestone 5 batch C (spec §9 adversarial readings, R19, R22–R30):
// every adversarial case whose raw AI output is a valid `{ readings: [...] }`
// with at least one reading goes through checkReading against its seed
// message and H-001, from a not-recorded item, and must give the expected
// verdict (and reason, when the case names one).
//
// Skipped here on purpose:
// - invalid output (expect.reason "invalid_ai_output", R20): handled when the
//   output is validated and applied, batch D (tests/apply.test.ts);
// - reader errors (expect.verdict "error", R21): handled by the worker,
//   batch F (tests/worker.test.ts).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const ADVERSARIAL_FILE = path.join(ROOT, "fixtures", "adversarial.json");

const AdversarialCaseSchema = z.object({
  name: z.string().min(1),
  message_id: z.string().min(1),
  output: z.unknown(),
  expect: z.object({ verdict: z.string().min(1), reason: z.string().min(1).optional() }),
});
type AdversarialCase = z.infer<typeof AdversarialCaseSchema>;

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

const loadCases = (): AdversarialCase[] =>
  existsSync(ADVERSARIAL_FILE) ? z.array(AdversarialCaseSchema).parse(readJson(ADVERSARIAL_FILE)) : [];

const loadH001 = (): Block =>
  BlockSchema.parse(readJson(path.join(SEED_DIR, "blocks", "H-001.v1.json")));

const seedMessage = (id: string): ChatMessage => {
  const all = z.array(MessageSchema).parse(readJson(path.join(SEED_DIR, "messages.json")));
  const found = all.find((m) => m.id === id);
  if (!found) throw new Error(`seed message ${id} not found`);
  return found;
};

const NOT_RECORDED = (): ItemState => ({ value: "not_recorded", since: null });

/** Cases that reach the code checks: valid output with at least one reading, not a reader error. */
const checkable = loadCases().filter((c) => {
  if (c.expect.verdict === "error") return false;
  const parsed = ReadingsSchema.safeParse(c.output);
  return parsed.success && parsed.data.readings.length > 0;
});

describe("checkReading: adversarial fixtures", () => {
  it("R19: fixtures/adversarial.json exists and has checkable cases", () => {
    expect(existsSync(ADVERSARIAL_FILE)).toBe(true);
    expect(checkable.length).toBeGreaterThan(0);
  });

  it.each(checkable.map((c) => [c.name, c] as const))(
    "R19: adversarial case '%s' gets the expected verdict",
    (_name, c) => {
      const first = ReadingsSchema.parse(c.output).readings[0]!;
      const result = checkReading({
        reading: first,
        message: seedMessage(c.message_id),
        block: loadH001(),
        current: NOT_RECORDED(),
      });
      expect(result.verdict).toBe(c.expect.verdict);
      if (c.expect.reason !== undefined) expect(result.reason).toBe(c.expect.reason);
      // R30: an adversarial reading never stores access_ready or confirmed.
      expect(["access_ready", "confirmed"]).not.toContain(result.stored_value);
    },
  );
});
