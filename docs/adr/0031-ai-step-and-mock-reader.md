# 0031. AI step interface and mock reader

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (History, Folder layout), §8 R18, R20, §9, §16

## Context

Milestone 5 builds the AI step against a mock, so the code checks are right before the real LLM arrives in M7. Spec §9 said `read({ message, block }): Promise<Reading[]>`. That type promises valid readings, but R20 says code must validate the AI's output and store bad output as `unclear`. If the reader already returns `Reading[]`, code would be trusting it. R18 also says the AI gets one message and the block's items, allowed values, `not_counted` and goal, and nothing else; passing the whole `ChatMessage` and `Block` sends more than that. Spec §16 asked what `Observation.ai_value` holds when the output is invalid, since the schema required a non-empty string. Rule 1 applies: the AI only reads; code decides.

## Decision

1. **Interface.** `MessageReader.read(input: AiInput): Promise<unknown>`. The reader returns **raw** output. Code validates it with `ReadingsSchema` (`{ readings: Reading[] }`, `Reading = { item, value, quote }`), so R20 never trusts the reader. This refines the signature in [ADR 0008](0008-ai-switch-real-mock.md); the switch itself is unchanged.
2. **What the AI sees (R18).** `buildAiInput` returns exactly:
   ```ts
   type AiInput = {
     message: { id: string; text: string };
     goal: string;
     items: { [name: string]: { label: string; allowed: string[] } };  // allowed = keys of items.<name>.values
     not_counted: string[];
   };
   ```
   No author, timestamp, people, other messages or keys.
3. **Selector.** `selectReader(env)`: `HAWK_AI=real` throws "real reader arrives in M7" until M7; anything else returns `MockReader`.
   - *Amended in Milestone 7 (2026-11-29): `HAWK_AI=real` now returns `LlmReader`, or throws if `ANTHROPIC_API_KEY` is missing or empty ([ADR 0039](0039-real-reader-settings.md)).*
4. **Fixtures.** `fixtures/readings.json` maps a message ID to raw AI output, e.g. `"M02": { "readings": [{ "item": "iphone", "value": "in_review", "quote": "iOS build 1.4.0 submitted to App Store review." }] }`. A missing ID gives `{ "readings": [] }` (M01 has no status). `fixtures/adversarial.json` holds named cases, each with its expected verdict: bad quote, value not allowed, Kim's `confirmed`, `access_ready` without a login, invalid output, and a thrown error.
5. **Invalid output (R20).** Output that fails `ReadingsSchema` gives **one** observation for that message: `verdict: "unclear"`, `reason: "invalid_ai_output"`, and `item`, `ai_value` and `quote` all `null`. A schema refine allows those nulls only with that reason.

Modules: `lib/schemas/reading.ts` (`ReadingSchema`, `ReadingsSchema`); `lib/ai/` (`types.ts`, `input.ts`, `mock.ts`, `index.ts`). No verdict logic lives in `lib/ai/`.

## Alternatives considered

- **Interface returns `Reading[]`:** code would trust the reader to have validated its own output. A bad reader could then skip R20.
- **Pass the author to the AI:** the AI could "decide" who counts. R23 and R27 are code checks on `author_id`; the AI does not need it, and leaving it out keeps R18 strict.
- **Store invalid output as `ai_value: ""`:** an empty string looks like a value and breaks the non-empty rule. `null` with a fixed reason says plainly that there was no reading.

## Consequences

- The real `LlmReader` (M7) returns the parsed response as `unknown` and keeps the same contract; its SDK retries stay inside it (R21, [ADR 0033](0033-history-alerts-and-worker.md)).
- The history schema relaxes `item`, `ai_value` and `quote` to nullable, guarded by the refine.
- Closes the §16 item on `Observation.ai_value`.
- Tests: `tests/ai.input.test.ts` (R18), `tests/ai.mock.test.ts` (R20), `tests/apply.test.ts` (R20 observation).
