# Milestone 5: Code checks, history and worker (mock AI), plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; merged to `main` with `--no-ff`)
Date: 2026-11-28
Branch: `feat/m5-worker`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 5
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** one call, `runCheck({ seedDir, stateDir, now, reader })`, runs a check for every live block: reads new messages (M4), gets mock AI readings, gives each reading a code verdict, updates item states, decides done or expired, records missed checks, and appends observations, the check record and alerts to history. `npm run check -- --at <ISO>` runs it from the command line.
- **Serves:** spec §14 row 5 ("R22–R33 tests pass, incl. adversarial fixtures"); **demo moments 3** (duplicate, no alert), **4** ("done" without proof → claimed), **6** (missed check recorded and alerted), **7** (done → stopped), and the code side of 2 (blocked source alerted once). Brief: build items 4 (AI step, mocked), 5 (code checks) and 6 (saved history).
- **Out of scope:** approval and versions, R11–R14 (M6 for verify, M8 for the UI); the full 17-slot replay and `npm run verify` (M6); the real LLM reader and `prompts/reader.v1.md` (M7); any UI (M8).

## 1. Rules in scope

| Rule | Summary (with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| R18 | The AI gets one message (id and text) plus goal, items with allowed values, `not_counted`. Nothing else | `tests/ai.input.test.ts` | `lib/ai/input.ts` |
| R19 | Message text is passed as data; an instruction inside a message changes no outcome (proved by R22–R27 tests on M07 and adversarial cases) | `tests/checks.test.ts` | `lib/checks.ts` |
| R20 | AI output is validated by code with zod; invalid → one `unclear` observation, reason `invalid_ai_output`, item/ai_value/quote null | `tests/ai.mock.test.ts`, `tests/apply.test.ts` | `lib/ai/`, `lib/apply.ts`, `lib/schemas/history.ts` |
| R21 | Reader throws → that message and later ones in its thread are not marked seen; check `partial`; other threads carry on | `tests/worker.test.ts` | `lib/worker.ts` |
| R22–R30 | Verdict per reading, in order: quote, author, allowed value, proof rule (downgrade), confirm by `author_in`, no backsliding, repeats; lookalikes caught by proof rules | `tests/checks.test.ts`, `tests/checks.adversarial.test.ts` | `lib/checks.ts` |
| R31 | `done_when` evaluated by code after the check's readings → alert `done`, block `stopped` / `done`; later checks skip it | `tests/apply.test.ts`, `tests/worker.test.ts` | `lib/apply.ts`, `lib/worker.ts` |
| R32 | `sgtDate(now) > expires_on` → block `stopped` / `expired`, alert `expired`, nothing read | `tests/worker.test.ts` | `lib/worker.ts` |
| R33 | At each run, `missedSlots(since = last check of any status, or approved_at)` → append to `missed_checks`, one `check_missed` alert per slot | `tests/worker.test.ts` | `lib/worker.ts` |
| R10 | Only blocks with status `live` and `approved_by` set run | `tests/worker.test.ts` | `lib/worker.ts` |
| R34 | `since` null while `not_recorded`; once stored, the message timestamp of the reading that last changed the value (same value with new proof keeps `since`) | `tests/apply.test.ts` | `lib/apply.ts` |
| R36 | Alerts only for events in `alert_on`, created by code; six events (adds `expired`) | `tests/apply.test.ts`, `tests/schemas.block.test.ts`, `tests/lint.items.test.ts` | `lib/apply.ts`, `lib/schemas/block.ts` |
| R37 | Fixed template text: what changed, item, old → new, quote, author, time, proof link, block version | `tests/alerts.test.ts` | `lib/alerts.ts` |

## 2. Decisions

All confirmed by the user on 2026-11-28 ("go with the leans, add expired as sixth type").

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | R32 says "with an alert" but R36 has only five types (spec conflict) | Add **`expired`** as a sixth alert type: `AlertTypeSchema`, R8 lint (via the schema), R36, and H-001's `alert_on`. H-002 unchanged (still 7 lint reasons) | 0033 |
| 2 | Invalid AI output (R20) | One observation per message with `verdict: "unclear"`, `reason: "invalid_ai_output"`, and `item`, `ai_value`, `quote` **null**; a schema refine allows null only for that reason | 0031 |
| 3 | `ItemState.since` | The **message timestamp of the reading that last changed the value**; a same-value reading with new proof keeps `since` (closes §16 item) | 0033 |
| 4 | Verdicts R28 doesn't name | `rejected` with reason `would_downgrade` (`claimed` over `access_ready`/`confirmed`) or `confirmed_is_final` (any other value over `confirmed`). No state change, no alert | 0032 |
| 5 | Which result raises which alert | Accepted new value → `value_changed`; accepted `claimed` or `downgraded_to_claimed` → `claim_without_proof`; `duplicate`/`rejected`/`unclear` → none; each `newlyBlocked` → `source_blocked`; each newly missed slot → `check_missed`; done → `done`; expiry → `expired`. Each only if in `alert_on` | 0033 |
| 6 | AI failure (R21) | Retries belong to the real reader (SDK, M7). The worker treats a throw as failed after retries: it stops that thread at the failed message (bookmark stays before it), other threads carry on, check `partial` (`checkStatus` `aiFailed`) | 0033 |
| 7 | Processing order | All new messages across threads in one timestamp-then-id order; readings within a message in the AI's order | 0033 |
| 8 | Module shape | `lib/ai/` (types, input, mock, selector), `lib/checks.ts` (pure verdict), `lib/apply.ts` (pure: verdicts → items, observations, done, alerts), `lib/alerts.ts` (pure template), `lib/history.ts` + `lib/blocks.ts` (file I/O), `lib/worker.ts` (`runCheck`), `scripts/check.ts` | 0031–0033 |
| 9 | Mock fixtures | `fixtures/readings.json`: message ID → raw AI output `{ "readings": [...] }`; a missing ID gives `{ "readings": [] }`. `fixtures/adversarial.json`: named cases (bad quote, value not allowed, Kim's `confirmed`, `access_ready` without login, invalid output, thrown error) with the expected verdict | 0031 |
| 10 | `npm run check -- --at <ISO>` | Writes the clock to `--at`, then runs one check; without `--at`, uses the current clock. Prints one line per block | 0033 |
| 11 | Answer-key walk in M5 | Replay Mon 09:00 → Wed 13:00 (8 slots, all v1) end to end with the mock; full week is M6 | 0033 |
| 12 | Nothing is live after reset | Tests approve H-001 in a temp state dir with a test helper (not the R11 flow, which is M6/M8) | — |

Confirmed by the user on 2026-11-28 (after batch A review): (1) a downgrade is not final; R28 and R29 run on the downgraded value `claimed` (order R22 → R23 → R24 → R27 → R25/R26 → R28, where `would_downgrade` wins over `duplicate` → R29 → accepted/downgraded), and anything over `confirmed` other than an exact duplicate (same value and fingerprint) is `confirmed_is_final`; (2) an expiry run only stops the block and raises `expired`: no check record and no missed-slot recording; (3) invalid AI output marks the message seen; only a thrown error leaves it unseen (R21). ADR 0032, 0033.

Also decided in planning (follow from the above; for review at the check-in):
- **AI interface:** `MessageReader.read(input: AiInput): Promise<unknown>`. The reader returns **raw** output and code validates it with `ReadingsSchema` (`{ readings: Reading[] }`), so R20 never trusts the reader (spec §9 currently says `Promise<Reading[]>`; updated). `AiInput = { message: { id, text }, goal, items: { [name]: { label, allowed: string[] } }, not_counted }`; no author, timestamp, other messages, people or keys. `selectReader(env)`: `HAWK_AI=real` → throws "real reader arrives in M7" for now; anything else → `MockReader`.
- **Check order and reasons (R22–R29), first failure decides:** quote not found → `rejected` `quote_not_found`; author not in `people_who_count` → `rejected` `author_not_counted`; item unknown or value not allowed → `unclear` `value_not_allowed`; `author_in` fails → `rejected` `confirm_requires_manager`; `requires` fails → `downgraded_to_claimed` if the item allows `claimed`, else `unclear` `proof_missing`; then R28 (`would_downgrade`, `confirmed_is_final`); then R29 (`duplicate`); else `accepted`.
- **Fingerprint (R29), from the proof rule:** a rule with `requires: ["url", …]` → the first URL in the message; `author_in` → the author; no rule → the value alone. Stored on the item as `fingerprint`; compared with the current item's value and fingerprint.
- **Stored fingerprint:** `ItemState` gains an optional `fingerprint: string`, set whenever a value is stored (the R29 proof fingerprint). `checkReading` takes `currentFingerprint` alongside `current`, so R29 compares value + fingerprint without re-reading the old message.
- **Repeats of `confirmed`:** a reading equal to the current value with the same fingerprint is `duplicate`, even when the current value is `confirmed`; anything else over `confirmed` is `confirmed_is_final`, including a `confirmed` with a different fingerprint (refined by the user's confirmation under §2).
- **Links:** observation and proof `link` = `/threads/<thread_id>#<message_id>`.
- **History:** `readHistory(stateDir, block)` returns a fresh history (items `not_recorded`, `since` null, empty lists, `last_seen` `{}`) if the file is missing, and never writes; it adds items the block has but the history lacks as `not_recorded` (R14 carry-over). `writeHistory` validates and refuses (throws, writes nothing) a write where any existing `observations`, `checks`, `missed_checks` or `alerts` entry is changed or removed by position (append-only); `last_seen` and `items` may change. One history per block ID, across versions (R14).
- **Block files:** `readBlocks(stateDir)` → `[{ file, block | null }]` sorted by base name, null for bad JSON or a `BlockSchema` failure (H-002 draft). `writeBlock` validates and overwrites `blocks/<id>.v<version>.json` (status changes in place), touching nothing else.
- **History and block file edge cases:** a stored `block_id` different from `block.id` throws; items a new version drops are kept in history (continuity) but not shown; a missing `blocks/` gives `[]` from `readBlocks`, and `writeBlock` needs `blocks/` to exist (`resetState` creates it). Decided during batch E; confirmed by the user on 2026-11-28. ADR 0033.
- **Run order for one block:** R10 skip → R32 expiry → R33 missed slots → read (M4) → AI → checks → apply → R31 done → write check `{ at, block_version, status, blocked_sources }` → write block file if stopped.
- **Alert text (R37):** e.g. `iPhone app: in_review → claimed. "Both apps are done!" (Kim Lee, Tue 17 Nov 11:30). Proof: /threads/T-101#M06. Block v1.` Times formatted with `timeZone: "Asia/Singapore"`; `not_recorded` shown as "not recorded" (R34).
- **Same value, new proof (R36):** an accepted reading with the same value but a new fingerprint (e.g. a new link for `link_only`) updates the item's `proof` and `fingerprint` but raises no alert, and keeps `since` (it marks the last change of value, for R35 stuck; it moves only when the value changes); `value_changed` only when the value differs. Decided during batch D; confirmed by the user on 2026-11-28. ADR 0033.
- **Worker run details:** `runCheck` returns one summary per block that ran (`{ block_id, version, outcome, status?, read, blocked, alerts }`, `[]` if none); alert order in a run is `check_missed`, `source_blocked`, message alerts, `done`; non-message alerts have no `item` or `observation_ref`; on a stop, history is written before the block file (a failed history write leaves the block `live` for retry); a message whose AI call threw is not counted as read; invalid output keeps the check `ok` (only a throw makes it `partial`); if done is reached partway through a check, the remaining messages are still processed and done is evaluated after them. Decided during batch F; confirmed by the user on 2026-11-28. ADR 0033, spec §8.
- **CLI details:** arguments and reader choice are validated before the clock is written; one line per block, e.g. `H-001 v1: checked (partial), read M01, blocked T-103; alerts source_blocked`; `check at <iso>: no live blocks, nothing ran` when none ran; exit 1 on any error. Decided during batch F; confirmed by the user on 2026-11-28. ADR 0033, spec §10.

Spec updates (documentation agent): §7 history (`since`, nullable observation fields, links), §8 R20, R21, R22–R29 reasons, R28 verdicts, R31–R33 order, R34, R36 (six events), R37 example; §9 interface returns `unknown` + `AiInput`; §10 `npm run check`; §16 mark `ai_value` and `since` resolved.

Spec gaps found: R32 vs R36 (resolved by decision 1); §9 `Promise<Reading[]>` vs R20 validation by code (resolved above); R28's verdict unnamed (decision 4); R25 failure for a value other than `access_ready` (generalised above).

## 3. Files

| Path | Purpose |
|---|---|
| `lib/schemas/reading.ts` (+ index) | `ReadingSchema`, `ReadingsSchema` |
| `lib/schemas/block.ts`, `history.ts` | `expired` alert type; nullable observation fields with refine |
| `lib/ai/types.ts`, `input.ts`, `mock.ts`, `index.ts` | `MessageReader`, `AiInput`, `buildAiInput`, `MockReader`, `selectReader` |
| `lib/checks.ts` | `checkReading`, `fingerprint`, `findUrl`, `hasLogin` |
| `lib/apply.ts` | `applyMessage` / `applyCheck`: verdicts → items, observations, alerts; `isDone` |
| `lib/alerts.ts` | `alertText` templates |
| `lib/history.ts`, `lib/blocks.ts` | History and block file I/O |
| `lib/worker.ts` | `runCheck` |
| `scripts/check.ts` | CLI |
| `fixtures/readings.json`, `fixtures/adversarial.json` | Mock AI output |
| `data/seed/blocks/H-001.v1.json` | `alert_on` + `expired` |
| `tests/…` | Below |
| `docs/adr/0031-ai-step-and-mock-reader.md`, `0032-code-checks-and-verdicts.md`, `0033-history-alerts-and-worker.md` | New ADRs |

Who writes what: test-writer → `tests/`, `fixtures/`; code-writer → `lib/`, `scripts/`, `data/seed/`; documentation → `docs/`.

Dependencies: **none**.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`) → documentation if needed. One commit per batch; one check-in at the end.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 5 plan and worker decisions` | 0 | — | This plan; ADRs 0031–0033; spec §7–§10, §16 |
| **B** `feat(ai): mock reader and fixtures` | 1 | `R18:` `buildAiInput` keys exactly `message {id,text}`, `goal`, `items {label, allowed}`, `not_counted`; no author/timestamp. `R20:` `ReadingsSchema` accepts `{readings: []}`, rejects missing/extra keys, empty quote. `MockReader` returns the fixture for M02, `{readings: []}` for an unknown ID, throws for an `error` fixture; `selectReader` picks mock unless `HAWK_AI=real` | `lib/schemas/reading.ts`, `lib/ai/*`; fixtures by test-writer |
| **C** `feat(checks): verdict for each reading` | 2 | `R22`–`R30:` one test per rule and reason in order (first failure wins); whitespace-normalised quote; URL/login regex on message text not quote; M02 in_review, M03 duplicate, M05 link_only, M06 claimed, M07 Kim `confirmed` rejected, M08/M10 access_ready, M09/M11 confirmed; `access_ready` without login → downgraded; R28 `would_downgrade`, `confirmed_is_final`; R29 fingerprints. `checks.adversarial.test.ts` runs every adversarial case | `lib/checks.ts` |
| **D** `feat(apply): item states, done and alerts` | 3 | `R34:` `since` = message timestamp, proof ref and link. `R36:` alert mapping per decision 5, only for `alert_on`; `expired` in `AlertTypeSchema`, lint accepts it, H-001 `alert_on` has six. `R20:` invalid output → one unclear observation with nulls; schema refine rejects nulls otherwise. `R31:` `isDone` on `done_when.all`. `R37:` `alertText` for each type includes item, old → new, quote, author name, SGT time, link, version | `lib/apply.ts`, `lib/alerts.ts`, schemas, H-001 seed |
| **E** `feat(history): append-only history and block files` | 4 | `R14`/`R34:` missing history → fresh one; round trip; `writeHistory` refuses a changed or removed entry; `readBlocks` lists and validates state blocks; `writeBlock` writes one file | `lib/history.ts`, `lib/blocks.ts` |
| **F** `feat(worker): run one check` | 5 | `R10:` draft/in_review/stopped blocks skipped. `R32:` Dec 19 → stopped expired, alert `expired`, nothing read; Dec 18 still runs. `R33:` Thu 17:00 after Thu 09:00 → one missed slot + one alert; partial checks count. `R21:` reader throws on M09 → M09 and later T-102 not seen, M10 (T-101) processed, check partial; next check retries M09. `R31:` done → block file stopped/done; next run skips. `R17:` one `source_blocked` alert. `check:` CLI `--at` writes clock and runs | `lib/worker.ts`, `scripts/check.ts` |
| **G** `test(worker): replay Mon–Wed against the answer key` | 6 | `R22`–`R33:` temp state from seed, H-001 approved at Mon 08:00, run the 8 slots Mon 09:00 → Wed 13:00; each slot's observations, items_after, alerts (type, item), blocked_sources, check_status, missed_checks_new, status_after match | none expected |

## 5. Acceptance criteria

From spec §14:
- [x] R22–R33 tests pass, incl. adversarial fixtures. Proven by: `npm test`; `tests/checks.test.ts`, `checks.adversarial.test.ts`, `apply.test.ts`, `worker.test.ts` green. **Evidence:** checks 80 (all 5 runnable adversarial cases; invalid-output cases in `apply.test.ts`, the thrown-error case in `worker.test.ts`), apply + alerts 81, worker 32
- [x] Mon–Wed matches the answer key. Proven by: `tests/worker.answer-key.test.ts` green for 8 slots. **Evidence:** 78 checks green: observations, items, alerts, check records, missed checks and block status per slot; one `source_blocked`; M03 duplicate with no alert; two `claim_without_proof` at Tue 13:00; M07 no state change
- [x] The CLI works. Proven by: test for `scripts/check.ts` argument handling plus a worker integration test in a temp state dir with H-001 approved: `--at 2026-11-16T13:00:00+08:00` records M02 → `in_review` and one `value_changed` alert. **Evidence:** `tests/check-cli.test.ts` 14 green; smoke run after `npm run reset` prints "no live blocks, nothing ran" (exit 0) and rejects a `Z` time (exit 1)
- [x] Code decides. Proven by: M07 and adversarial readings never change state; grep shows no verdict logic in `lib/ai/`. **Evidence:** R19/R27 tests green; grep for `verdict`/`checkReading` in `lib/ai/` empty
- [x] Open items resolved. Proven by: spec §16 marks `ai_value` and `since` resolved; R32/R36 agree. **Evidence:** §16 both ticked; `expired` is the sixth alert type in R8, R32, R36, the schema and H-001

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint` green
- [x] Every rule in scope has a test titled with its ID, committed with or before its code. Proven by: `git log`, test titles. **Evidence:** batches B–F each commit tests with their code; G is tests only
- [x] Decisions recorded as ADRs with spec updates. Proven by: ADRs 0031–0033, spec diff. **Evidence:** ADRs 0031–0033 plus 0008 and 0027 amended (d4167c7); the D–F doc updates are in f903f25, because all three passes edited the same files
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; nits raised at check-in)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | Pass: 33 files, 1176 tests (after the `since` fix, 850af09) |
| Types | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Container (`lib/`, `scripts/` changed) | rebuild; `docker compose up` serves :3000; `docker compose run --rm app npm test` | Pass: image rebuilt; HTTP 200, reset line and "Ready" in logs; container 33 files, 1176 tests (rerun after the fix) |
| Each acceptance criterion | its "proven by" check from §5 | All ticked with evidence |

## 7. Open items

- **Approval and versions (M6):** `approve(block, person, now)` with R11–R13, the v2 seed file, and the full 17-slot `npm run verify`.
- **R33 baseline gap (M6 approval):** a block with `approved_by` set but `approved_at` null and no checks records no misses, because there is no `since`. Consider requiring `approved_at` whenever `approved_by` is set.
- **Several live versions (M6, R13):** if more than one version of one block ID is `live`, all of them run and share one history. M6 must supersede v1 when v2 is approved.
- **Real reader (M7):** `LlmReader` implements `MessageReader`, returns raw parsed output; SDK `timeout: 20_000`, `maxRetries: 2`.
- **Dashboard (M8):** reads history; dev panel "Run next check" calls `runCheck`.
