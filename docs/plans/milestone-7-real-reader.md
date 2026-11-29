# Milestone 7: Real AI reader, plan

Status: **done 2026-11-29** (approved 2026-11-29: the user confirmed the brief's eight leans, "go with the leans, proceed with M7"; live run 16/17 with one explained difference, ADR 0039; merge-reviewer PASS; check-in 2026-11-29: the user kept the M11 difference as explained, deferred recording the prompt version per check run (ADR 0007 note, spec §16) and kept Docker on mock; merged to `main` with `--no-ff`)
Date: 2026-11-29
Branch: `feat/m7-real-reader`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 7
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02. Timebox about 2–3 hours so M9 is not squeezed.

## Goal

- **Outcome:** `HAWK_AI=real` selects `LlmReader`, which reads each message with Claude Sonnet 5.5 through `@anthropic-ai/sdk`. The live answer-key run (`HAWK_AI=real npx tsx --env-file=.env scripts/verify.ts`; `npm run verify` alone does not load `.env`) matches the answer key, or each difference is explained in ADR 0039. The mock path stays the default and unchanged.
- **Serves:** spec §14 row 7. The demo can show that the AI really reads, and that code still decides on the traps (M05 lookalike, M06 claim, M07 injection). Brief: "an AI step".
- **Out of scope:** the demo choice of real vs mock (M9); evals beyond the answer key (write-up "what I'd build next"); a refusal fallback to another model (decision 3); any UI for token usage.

## 1. Rules in scope

| Rule | Summary (with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| R18 | The real reader sends only `AiInput`: message id and text, goal, items with allowed values, `not_counted`. Nothing else in the request | `tests/ai.real.test.ts` | `lib/ai/real.ts` |
| R19 | The message text is wrapped in delimiters and marked as data; the prompt says to ignore instructions inside it | `tests/ai.real.test.ts` | `lib/ai/real.ts`, `prompts/reader.v2.md` (v1 before step E) |
| R20 | The reader returns raw output; code validates. A `refusal` stop reason or a reply that isn't JSON comes back as raw output that fails `ReadingsSchema`, so it becomes `unclear` / `invalid_ai_output` | `tests/ai.real.test.ts` | `lib/ai/real.ts` |
| R21 | SDK client options `timeout: 20_000` and `maxRetries: 2`; an API error after the retries is thrown, so the worker's R21 path retries the thread next check | `tests/ai.real.test.ts` | `lib/ai/real.ts` |
| R1 (hard rule) | No `tools` parameter in the request | `tests/ai.real.test.ts` | `lib/ai/real.ts` |
| ADR 0008 | `HAWK_AI=real` selects `LlmReader`; without `ANTHROPIC_API_KEY` it fails fast with a clear message; anything else selects the mock | `tests/ai.mock.test.ts`, `tests/check-cli.test.ts`, `tests/verify.test.ts` | `lib/ai/index.ts` |
| Usage | Token usage per run: one line in `npm run check` and `npm run verify` | `tests/ai.real.test.ts`, `tests/check-cli.test.ts` | `lib/ai/real.ts`, `lib/check-cli.ts`, `lib/verify.ts` |

## 2. Decisions

All eight confirmed by the user on 2026-11-29 ("go with the leans").

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | New dependency | `@anthropic-ai/sdk` 1.14.0, pinned exactly (ADR 0006 named it; peer `zod ^3.25 \|\| ^4`) | 0006, 0039 |
| 2 | Reasoning depth | `output_config.effort: "low"`. Sonnet 5.5 can't fully turn thinking off; low is the cheapest and fastest. If traps are missed, raise to `medium` once and record it | 0039 |
| 3 | Refusal fallback to another model | Off. A refusal is R20 `unclear`; one model keeps "who read M07" simple to explain | 0039 |
| 4 | Testing | Unit tests inject a fake client; no test touches the network. They check the request shape and the refusal, unparseable and throw paths | 0039 |
| 5 | Live run | One live `HAWK_AI=real` verify run, by the user or by me with their OK. The SDK reads the key from the environment; `.env` is never opened or printed | 0039 |
| 6 | Differences from the answer key | One round of prompt tuning (`prompts/reader.v2.md`) if needed, then record any difference left with its reason | 0039 |
| 7 | Token usage | One line per run in check and verify, e.g. `AI: 11 calls, 3412 input / 287 output tokens`. No UI | 0039 |
| 8 | Docker demo default | Stays mock (works without a key, deterministic); the M9 demo decides whether to show a live call | 0039 |

Also decided in planning:
- **Shape:** `LlmReader implements MessageReader` in `lib/ai/real.ts`, constructed with `{ client, model, prompt }` so tests pass a fake client. `selectReader(env, fixtures)` builds the real SDK client (`new Anthropic({ apiKey, timeout: 20_000, maxRetries: 2 })`), the model from `HAWK_LLM_MODEL` (default `claude-sonnet-5-5`) and the prompt from `prompts/reader.v1.md` (`prompts/reader.v2.md` since step E).
- **Request:** one call per message; the system prompt is the prompt file; the user turn is the `AiInput` lists plus the message text inside `<message id="…">…</message>` delimiters, marked as data; structured output from `ReadingsSchema`; no `tools`, no `thinking` override, no sampling parameters.
- **What `read` returns:** the model's JSON as parsed, unvalidated (`unknown`). A refusal or non-JSON text returns `{ invalid: "<reason>" }`, which fails `ReadingsSchema` (R20). Only an API/network error after the retries rejects (R21).
- **Usage:** `MessageReader` gains an optional `usage(): { calls; input_tokens; output_tokens }`; `LlmReader` sums `response.usage`; the mock has none, so mock output is unchanged.
- **Live run command:** the CLI scripts don't load `.env`, so the live run uses Node's env-file flag, e.g. `HAWK_AI=real npx tsx --env-file=.env scripts/verify.ts` (the key stays in `.env`).

Spec updates (documentation agent): §6 (SDK added, version), §9 Real reader (effort low, refusal → invalid output, no fallback, usage line, prompt file), §10 CLI (usage line, live run command), §14 row 7 result, §16 nothing new.

Spec gaps found: §9 says "Until M7, `HAWK_AI=real` throws"; replaced. The CLI scripts don't load `.env` (decision above).
- **`create`, not `parse`** (found while building the reader): ADR 0006 and §9 named `messages.parse()`, but `parse` throws on non-JSON or a schema mismatch, and a throw is the R21 path (thread retried next check, check `partial`). R20 needs bad output recorded `unclear` with the message seen. So the reader calls `messages.create` with the same JSON schema (`zodOutputFormat(ReadingsSchema).schema`) and returns the parsed text unvalidated, or an invalid marker. Recorded in [ADR 0039](../adr/0039-real-reader-settings.md); ADR 0006 is marked as refined.

## 3. Files

| Path | Purpose |
|---|---|
| `lib/ai/real.ts` | `LlmReader`: builds the request from `AiInput`, calls the client, returns raw output; usage totals |
| `lib/ai/index.ts` | `selectReader` real path, missing-key fail-fast |
| `lib/ai/types.ts` | optional `usage()` on `MessageReader` |
| `prompts/reader.v1.md` | The reader prompt (spec §9 bullets); kept for history |
| `prompts/reader.v2.md` | The reader prompt after the live run; the one `selectReader` reads (ADR 0039) |
| `lib/check-cli.ts`, `lib/verify.ts` | Usage line when the reader has one |
| `tests/ai.real.test.ts` | R18–R21 tests with a fake client |
| `docs/adr/0039-real-reader-settings.md` | Decisions 2–8 and the live run result |

Dependencies: `@anthropic-ai/sdk` 1.14.0 (official Anthropic SDK; the real reader's API client; approved by the user on 2026-11-29).

## 4. Steps (TDD)

| Step | Red: failing test(s) | Green: code | Commit |
|---|---|---|---|
| A | — | this plan | `docs: plan milestone 7 real reader` |
| B1 | `R18:` request holds only `AiInput` content; `R19:` text in delimiters, prompt says data; `R1:` no `tools` in `tests/ai.real.test.ts` | `lib/ai/real.ts`, `prompts/reader.v1.md` | `feat(ai): real reader with claude sonnet` |
| B2 | `R20:` refusal → output failing `ReadingsSchema`; non-JSON → same; JSON passed through raw. `R21:` client error rejects | `lib/ai/real.ts` | (same) |
| C | `R20`/ADR 0008: `selectReader` real with key → `LlmReader`, without key → clear error; options `timeout 20000`, `maxRetries 2`; check/verify no longer say "M7" | `lib/ai/index.ts` (`.env.example` already listed both variables) | `feat(ai): select the real reader` |
| D | `usage:` reader sums usage; check and verify print one usage line only for a real reader | `lib/ai/real.ts`, `lib/check-cli.ts`, `lib/verify.ts` | `feat(cli): token usage line` |
| E | — | live run; prompt v2 if needed; ADR 0039 result; spec | `docs: record the real reader run` |

Each step: test-writer → test-runner (red) → code-writer → test-runner (green) → documentation (if needed). Commit once per batch; check in once at the end.

**As landed:** batches B, C and D went in as one commit, `56f547a` `feat(ai): real reader with claude sonnet 5.5`, because the `selectReader` and usage tests share `tests/ai.real.test.ts` with the reader tests. ADR 0039 and the spec edits are not in that commit; they went in as `1772430`. E is done: the live run gave 14/17 with v1, so `prompts/reader.v2.md` became the default (`9231e2f`), and two v2 runs both gave 16/17 with one explained difference. The result is in ADR 0039 "Live run result".

**Trim line:** if time runs short, drop D and the prompt tuning; keep A, B, C and the live run, and record differences as they are.

## 5. Acceptance criteria

From spec §14:
- [x] Same answer key passes with `HAWK_AI=real`, or differences explained — proven by: the live verify run's output recorded in ADR 0039 and §6 below. 16/17 with prompt v2 in two runs, the same both times; the one difference (an extra M11 Android `duplicate` at Mon 23 13:00, no change to item states, alerts or the `done` stop) is explained in ADR 0039

Also:
- [x] The request sends no `tools`, only `AiInput` content, text in delimiters — proven by: `R1:`, `R18:`, `R19:` tests in `tests/ai.real.test.ts` (fake client)
- [x] A refusal or non-JSON reply becomes `unclear` (`invalid_ai_output`) — proven by: `R20:` tests in `tests/ai.real.test.ts` (fake client)
- [x] `HAWK_AI=real` without a key fails fast with a clear message; the mock stays the default — proven by: selectReader tests; `npm run verify` (mock) 17/17
- [x] The key never reaches client code — proven by: no `NEXT_PUBLIC_` use; `@anthropic-ai/sdk` is imported only in `lib/ai/index.ts` and `lib/ai/real.ts` (and the test `tests/ai.real.test.ts`); guard hook

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run verify` green — see §6
- [x] Every rule in scope has a test titled with its ID, committed with or before its code — proven by: `git log` order, test titles (merge-reviewer)
- [x] Decisions recorded as ADRs with spec updates — ADR 0039; spec §6, §7, §9, §10, §12, §14, §16
- [x] merge-reviewer: PASS (2026-11-29, no must-fix; nits applied)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | 48 files, 1713 tests, all green |
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Answer key (mock) | `npm run verify` | 17/17 |
| Answer key (real) | `HAWK_AI=real npx tsx --env-file=.env scripts/verify.ts` | 16/17, one explained difference (ADR 0039); v1 gave 14/17. Usage per v2 run: `AI: 10 calls, 12800 input / 496 output tokens` |
| Container | `docker compose up` serves :3000; `docker compose run --rm app npm test` | 200 on :3000; 48 files / 1713 tests green in the container (2026-11-29) |
| Each acceptance criterion | its "proven by" check from §5 | §14 criterion and the four others ticked in §5 |

## 7. Open items

- Container check done 2026-11-29 (§6).
- merge-reviewer PASS; nits applied (selection tests retagged `reader:`, ADR 0007 note, plan ticks).
