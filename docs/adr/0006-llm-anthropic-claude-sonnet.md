# 0006. LLM: Anthropic Claude Sonnet 5.5 with structured output

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (LLM, environment variables), §9, R18–R21; resolves §16 "LLM provider and model"

## Context

The AI step reads one short chat message and returns `{ readings: [{ item, value, quote }] }`. It must have no tools and no keys, return schema-valid JSON, and handle the trap messages (lookalikes, a claim without proof, prompt injection) well enough that Milestone 7 matches the answer key. A full replay is about 11 calls, so cost is cents for any current model.

## Decision

- **Provider:** Anthropic, through the official TypeScript SDK `@anthropic-ai/sdk` (1.14 at time of writing), **added in Milestone 7**, not before (added as 1.14.0, pinned exactly; [ADR 0039](0039-real-reader-settings.md)).
- **Model:** **Claude Sonnet 5.5** (`claude-sonnet-5-5`), set by `HAWK_LLM_MODEL` so it can be changed without code changes.
- **Call shape:** `client.messages.parse()` with `output_config.format = zodOutputFormat(ReadingsSchema)` (ADR 0003). **No `tools` parameter** is sent. The message text is wrapped in delimiters and marked as data (R19).
  - *Refined in Milestone 7 (2026-11-29) by [ADR 0039](0039-real-reader-settings.md): the reader uses `messages.create` with the same JSON schema, not `parse`, because `parse` throws on bad output (the R21 path) where R20 needs `unclear`. ADR 0039 also settles the effort (`low`) and the refusal handling below.*
- **Timeouts and retries (R21):** client option `timeout: 20_000` (ms) and `maxRetries: 2`.
- **Key:** `ANTHROPIC_API_KEY`, server-side only, read from `.env` (git-ignored). It never uses a `NEXT_PUBLIC_` prefix. This replaces the spec's placeholder `LLM_API_KEY`.
- **Usage logging:** `response.usage.input_tokens` / `output_tokens` per check.
- **To settle in Milestone 7:** Sonnet 5.5 can't fully turn its reasoning step off, so we use a low effort setting; and a `refusal` stop reason or a parse failure becomes an `unclear` reading (R20).

## Alternatives considered

- **Claude Opus 5.5:** the most reliable on traps, at twice the price; still an option through `HAWK_LLM_MODEL`.
- **Claude Haiku 5.5:** cheapest and fastest, but the highest risk of missing the answer key on trap messages.
- **Other providers:** not evaluated; we would need to re-check their structured-output and timeout APIs.

## Consequences

- A reviewer without a key still runs everything with `HAWK_AI=mock` (ADR 0008).
- Code checks (R22–R30) are the real safety net, so a weaker model can only make readings `rejected` or `unclear`; it can never cause a false "done".
