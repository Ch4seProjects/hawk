# 0008. AI switch `HAWK_AI=real|mock`, default mock

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (AI switch, environment variables), §9; part of §16 "Docker details"

## Context

Tests must be deterministic and free. The demo needs a fallback if the API fails. Reviewers who clone the repo won't have an API key.

## Decision

- One interface, `MessageReader.read({ message, block }) => Promise<Reading[]>`, with two implementations: `LlmReader` (real, ADR 0006) and `MockReader` (fixtures in `fixtures/readings.json`; adversarial cases in `fixtures/adversarial.json`).
- `HAWK_AI=real` selects the LLM; **anything else, including unset, selects mock.** Docker passes `HAWK_AI=${HAWK_AI:-mock}`.
- `HAWK_AI=real` without `ANTHROPIC_API_KEY` fails fast with a clear message; it never falls back to mock silently.
- Unit tests always use mock readings.
- **Amended in Milestone 5 (2026-11-28):** the interface is now `MessageReader.read(input: AiInput): Promise<unknown>`. The reader returns raw output and code validates it with `ReadingsSchema` ([ADR 0031](0031-ai-step-and-mock-reader.md)). The switch itself is unchanged.

## Alternatives considered

- **Default to real:** `docker compose up` would fail for anyone without a key.
- **Fall back to mock automatically on errors:** hides failures; R21 instead marks the check `partial` and retries next time.

## Consequences

- The one command always works. The demo can switch to real by setting `HAWK_AI=real` in `.env`.
- The placeholder page already shows which mode is active.
