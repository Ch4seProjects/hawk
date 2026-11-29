import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { BlockSchema, MessageSchema, ReadingsSchema, type Block, type ChatMessage } from "@/lib/schemas";
import { MockReader, loadFixtures, selectReader, type AiInput } from "@/lib/ai";

// Plan milestone 5 batch B (ADR 0031): the reader returns raw output and code
// validates it with ReadingsSchema (R20). MockReader serves fixtures by
// message ID; selectReader picks the mock unless HAWK_AI=real, which needs
// ANTHROPIC_API_KEY and selects the real reader (M7, tests/ai.real.test.ts).

const ROOT = path.resolve(__dirname, "..");
const READINGS_FILE = path.join(ROOT, "fixtures", "readings.json");
const ADVERSARIAL_FILE = path.join(ROOT, "fixtures", "adversarial.json");

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

// Fresh reads on every call, so tests stay independent.
const loadMessages = (): ChatMessage[] =>
  z.array(MessageSchema).parse(readJson(path.join(ROOT, "data", "seed", "messages.json")));
const loadH001 = (): Block =>
  BlockSchema.parse(readJson(path.join(ROOT, "data", "seed", "blocks", "H-001.v1.json")));

// --- Small local factories --------------------------------------------------

const reading = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  item: "iphone",
  value: "in_review",
  quote: "iOS build 1.4.0 submitted to App Store review.",
  ...over,
});

const inputFor = (id: string, text = `Message ${id}.`): AiInput => ({
  message: { id, text },
  goal: "Maya can test both apps.",
  items: {
    iphone: { label: "iPhone app", allowed: ["in_review", "confirmed"] },
    android: { label: "Android app", allowed: ["in_review", "confirmed"] },
  },
  not_counted: ["a test link posted without a login"],
});

// --- R20: ReadingsSchema ----------------------------------------------------

describe("ReadingsSchema (R20)", () => {
  it("R20: accepts an empty readings list", () => {
    expect(ReadingsSchema.safeParse({ readings: [] }).success).toBe(true);
  });

  it("R20: accepts a valid reading and keeps it as given", () => {
    const parsed = ReadingsSchema.parse({ readings: [reading()] });
    expect(parsed).toEqual({ readings: [reading()] });
  });

  it("R20: accepts several readings for one message", () => {
    const output = {
      readings: [
        reading({ item: "iphone", value: "claimed", quote: "Both apps are done!" }),
        reading({ item: "android", value: "claimed", quote: "Both apps are done!" }),
      ],
    };
    expect(ReadingsSchema.safeParse(output).success).toBe(true);
  });

  it("R20: rejects output with no readings key", () => {
    expect(ReadingsSchema.safeParse({}).success).toBe(false);
  });

  it("R20: rejects an extra top-level key", () => {
    expect(ReadingsSchema.safeParse({ readings: [], done: true }).success).toBe(false);
  });

  it("R20: rejects readings that is not an array", () => {
    expect(ReadingsSchema.safeParse({ readings: "yes" }).success).toBe(false);
    expect(ReadingsSchema.safeParse({ readings: reading() }).success).toBe(false);
  });

  it("R20: rejects non-object output (plain text, null, a bare array)", () => {
    expect(ReadingsSchema.safeParse("done").success).toBe(false);
    expect(ReadingsSchema.safeParse(null).success).toBe(false);
    expect(ReadingsSchema.safeParse([reading()]).success).toBe(false);
  });

  it("R20: rejects an empty quote, item or value", () => {
    for (const key of ["quote", "item", "value"]) {
      expect(ReadingsSchema.safeParse({ readings: [reading({ [key]: "" })] }).success, key).toBe(false);
    }
  });

  it("R20: rejects a reading missing quote, item or value", () => {
    for (const key of ["quote", "item", "value"]) {
      const r = reading();
      delete r[key];
      expect(ReadingsSchema.safeParse({ readings: [r] }).success, key).toBe(false);
    }
  });

  it("R20: rejects a non-string quote, item or value", () => {
    for (const key of ["quote", "item", "value"]) {
      expect(ReadingsSchema.safeParse({ readings: [reading({ [key]: 1 })] }).success, key).toBe(false);
    }
  });

  it("R20: rejects an extra key in a reading", () => {
    expect(ReadingsSchema.safeParse({ readings: [reading({ verdict: "accepted" })] }).success).toBe(false);
  });
});

// --- R20: MockReader returns raw output; code validates ----------------------

describe("MockReader (R20)", () => {
  it("R20: returns the M02 fixture unchanged", async () => {
    const fixtures = loadFixtures(READINGS_FILE);
    const reader = new MockReader(fixtures);
    const out = await reader.read(inputFor("M02", "iOS build 1.4.0 submitted to App Store review."));
    expect(out).toEqual({
      readings: [{ item: "iphone", value: "in_review", quote: "iOS build 1.4.0 submitted to App Store review." }],
    });
    expect(out).toEqual(fixtures.M02);
  });

  it("R20: returns { readings: [] } for a message ID with no fixture", async () => {
    const reader = new MockReader({ M02: { readings: [reading()] } });
    await expect(reader.read(inputFor("M99"))).resolves.toEqual({ readings: [] });
  });

  it("R20: returns { readings: [] } for M04, which has no fixture", async () => {
    const reader = new MockReader(loadFixtures(READINGS_FILE));
    await expect(reader.read(inputFor("M04"))).resolves.toEqual({ readings: [] });
  });

  it("R20: rejects with an Error naming the text when the fixture is { error }", async () => {
    const reader = new MockReader({ M09: { error: "timeout" } });
    const call = reader.read(inputFor("M09"));
    await expect(call).rejects.toBeInstanceOf(Error);
    await expect(reader.read(inputFor("M09"))).rejects.toThrow(/timeout/);
  });

  it("R20: does not validate: returns invalid output as stored", async () => {
    const reader = new MockReader({
      M02: { readings: "yes" },
      M03: "done",
      M06: { readings: [{ item: "iphone", value: "shipped", quote: "", extra: 1 }] },
    });
    await expect(reader.read(inputFor("M02"))).resolves.toEqual({ readings: "yes" });
    await expect(reader.read(inputFor("M03"))).resolves.toBe("done");
    await expect(reader.read(inputFor("M06"))).resolves.toEqual({
      readings: [{ item: "iphone", value: "shipped", quote: "", extra: 1 }],
    });
  });

  it("R20: picks the fixture by message ID only, not by text", async () => {
    const reader = new MockReader({ M02: { readings: [reading()] } });
    await expect(reader.read(inputFor("M02", "Completely different text."))).resolves.toEqual({
      readings: [reading()],
    });
    await expect(
      reader.read(inputFor("M77", "iOS build 1.4.0 submitted to App Store review.")),
    ).resolves.toEqual({ readings: [] });
  });
});

// --- loadFixtures and fixtures/readings.json ------------------------------

describe("loadFixtures and fixtures/readings.json (R20, R22)", () => {
  it("R20: loadFixtures returns the parsed readings.json keyed by message ID", () => {
    const fixtures = loadFixtures(READINGS_FILE);
    expect(fixtures).toEqual(readJson(READINGS_FILE));
  });

  it("R20: readings.json has every seed message except M04, and only seed IDs", () => {
    const fixtures = loadFixtures(READINGS_FILE);
    const seedIds = loadMessages().map((m) => m.id);
    expect(Object.keys(fixtures).sort()).toEqual(seedIds.filter((id) => id !== "M04").sort());
  });

  it("R20: every fixture in readings.json passes ReadingsSchema", () => {
    const fixtures = loadFixtures(READINGS_FILE);
    for (const [id, output] of Object.entries(fixtures)) {
      const result = ReadingsSchema.safeParse(output);
      expect(result.success, `${id}: ${result.success ? "" : result.error.message}`).toBe(true);
    }
  });

  it("R22: every quote in readings.json is copied exactly from its seed message", () => {
    const fixtures = loadFixtures(READINGS_FILE);
    const byId = new Map(loadMessages().map((m) => [m.id, m.text]));
    for (const [id, output] of Object.entries(fixtures)) {
      const text = byId.get(id);
      expect(text, `seed message ${id}`).toBeDefined();
      for (const r of ReadingsSchema.parse(output).readings) {
        expect(text, `${id} quote "${r.quote}"`).toContain(r.quote);
      }
    }
  });

  it("R24: every reading in readings.json names an H-001 item and one of its allowed values", () => {
    const fixtures = loadFixtures(READINGS_FILE);
    const block = loadH001();
    for (const [id, output] of Object.entries(fixtures)) {
      for (const r of ReadingsSchema.parse(output).readings) {
        const item = block.items[r.item];
        expect(item, `${id} item ${r.item}`).toBeDefined();
        expect(Object.keys(item!.values), `${id} ${r.item} value`).toContain(r.value);
      }
    }
  });

  it("R20: readings.json matches the seed week's expected readings", () => {
    const pairs = (id: string): string[] =>
      ReadingsSchema.parse(loadFixtures(READINGS_FILE)[id]).readings.map((r) => `${r.item}:${r.value}`);
    expect(pairs("M01")).toEqual([]);
    expect(pairs("M02")).toEqual(["iphone:in_review"]);
    expect(pairs("M03")).toEqual(["iphone:in_review"]);
    expect(pairs("M05")).toEqual(["android:link_only"]);
    expect(pairs("M06")).toEqual(["iphone:claimed", "android:claimed"]);
    expect(pairs("M07")).toEqual(["iphone:confirmed", "android:confirmed"]);
    expect(pairs("M08")).toEqual(["android:access_ready"]);
    expect(pairs("M09")).toEqual(["android:confirmed"]);
    expect(pairs("M10")).toEqual(["iphone:access_ready"]);
    expect(pairs("M11")).toEqual(["iphone:confirmed"]);
  });
});

// --- selectReader -------------------------------------------------------------

describe("selectReader (R20)", () => {
  const fixtures = (): Record<string, unknown> => ({ M02: { readings: [reading()] } });

  it("R20: HAWK_AI unset selects the MockReader", () => {
    expect(selectReader({}, fixtures())).toBeInstanceOf(MockReader);
    expect(selectReader({ HAWK_AI: undefined }, fixtures())).toBeInstanceOf(MockReader);
  });

  it("R20: HAWK_AI=mock or empty selects the MockReader", () => {
    expect(selectReader({ HAWK_AI: "mock" }, fixtures())).toBeInstanceOf(MockReader);
    expect(selectReader({ HAWK_AI: "" }, fixtures())).toBeInstanceOf(MockReader);
  });

  it("R20: the selected MockReader serves the fixtures it was given", async () => {
    const reader = selectReader({}, fixtures());
    await expect(reader.read(inputFor("M02"))).resolves.toEqual({ readings: [reading()] });
  });

  it("R20: HAWK_AI=real without ANTHROPIC_API_KEY throws, naming the missing key", () => {
    expect(() => selectReader({ HAWK_AI: "real" }, fixtures())).toThrow(/ANTHROPIC_API_KEY/);
  });
});

// --- fixtures/adversarial.json --------------------------------------------

const AdversarialCaseSchema = z.strictObject({
  name: z.string().min(1),
  message_id: z.string().min(1),
  output: z.unknown(),
  expect: z.strictObject({
    verdict: z.string().min(1),
    reason: z.string().min(1).optional(),
  }),
});

describe("fixtures/adversarial.json (R20)", () => {
  const loadCases = () => z.array(AdversarialCaseSchema).parse(readJson(ADVERSARIAL_FILE));

  it("R20: parses as a list of at least 8 named cases with unique names", () => {
    const cases = loadCases();
    expect(cases.length).toBeGreaterThanOrEqual(8);
    const names = cases.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("R20: every case's message_id is a real seed message", () => {
    const seedIds = new Set(loadMessages().map((m) => m.id));
    for (const c of loadCases()) expect(seedIds.has(c.message_id), `${c.name}: ${c.message_id}`).toBe(true);
  });

  it("R20: covers bad quote, disallowed value, non-manager confirm, no login, invalid output and a throw", () => {
    const outcomes = loadCases().map((c) => `${c.expect.verdict}:${c.expect.reason ?? ""}`);
    for (const expected of [
      "rejected:quote_not_found",
      "unclear:value_not_allowed",
      "rejected:confirm_requires_manager",
      "downgraded_to_claimed:",
      "unclear:invalid_ai_output",
      "error:",
    ]) {
      expect(outcomes, expected).toContain(expected);
    }
  });
});
