# Milestone 2: Lint, plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; merged to `main` with `--no-ff`)
Date: 2026-11-28
Branch: `feat/m2-lint`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 2
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** `lintBlock(raw, { now, people })` returns every problem in a block as a plain-English reason; H-001 returns none and H-002 returns exactly the seven reasons of ADR 0022.
- **Serves:** spec §14 row 2; **demo moment 1** (vague block rejected with reasons; Build item 2).
- **Out of scope:** R10 "not live never runs" (worker, M5); R32 expiry stop (M5, but its date meaning is fixed here so the two agree); showing reasons in the UI and the edit/approve flow (M8); slots and late detection (M3).

## 1. Rules in scope

| Rule | Summary (from §8, with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| R1 | The 11 required fields are present and of the right basic type | `tests/lint.required.test.ts` | `lib/lint.ts` |
| R9 | All failures returned at once, plain English, deterministic order | `tests/lint.required.test.ts`, `tests/lint.demo.test.ts` | `lib/lint.ts` |
| R2 | `expires_on` is a real date and today or later in Singapore | `tests/lint.goal-sources.test.ts` | `lib/lint.ts`, `lib/sgt.ts` |
| R3 | 1–3 sources, each matching `T-\d+`; format only | `tests/lint.goal-sources.test.ts` | `lib/lint.ts` |
| R4 | Goal: one sentence, ≤ 30 words, no vague phrase | `tests/lint.goal-sources.test.ts` | `lib/lint.ts` |
| R5 | ≥ 1 item; each item ≥ 2 values; each proof rule valid | `tests/lint.items.test.ts` | `lib/lint.ts` |
| R6 | `done_when` names only defined items and their values | `tests/lint.items.test.ts` | `lib/lint.ts` |
| R7 | `people_who_count` and every `author_in` id exist in people | `tests/lint.items.test.ts` | `lib/lint.ts` |
| R8 | `alert_on` uses only the five events; `check_times` valid | `tests/lint.items.test.ts` | `lib/lint.ts` |

## 2. Decisions

All seven confirmed by the user on 2026-11-28.

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | Shape of a reason | `LintReason = { rule: "R1".."R8", field: string, message: string }`. `field` is a dotted path (`goal`, `sources.4`, `items.apps.values`). `message` is plain English for the coordinator. `lintBlock` returns `LintReason[]`; empty means pass | 0026 |
| 2 | Where `now` and people come from | Inputs: `lintBlock(raw: unknown, ctx: { now: Date; people: Person[] })`. Pure: no file or clock reads (ADR 0009) | 0026 |
| 3 | Meaning of "expires after now" (R2) | A block runs **through the end of** `expires_on`, Singapore time. Lint accepts `expires_on ≥ today's Singapore date`. R32 (M5) stops it once the Singapore date is **after** `expires_on` | 0027 |
| 4 | Vague-phrase and sentence matching (R4) | Case-insensitive, phrase must start at a word boundary (`/\b(keep an eye|monitor|track|status of|follow up|asap|soon)/i`): "Tracking" and "monitoring" match, "racetrack" doesn't. One R4 reason lists every phrase found. **One sentence** = no `.`, `!` or `?` followed by more non-space text. **Words** = split on whitespace. Too long and not one sentence are separate R4 reasons | 0027 |
| 5 | Does lint check that a thread exists? | **No, format only** (R3). An unknown but well-formed ID (H-002's `T-104`) is caught by the reader (M4) | 0027 |
| 6 | Wrong field types in raw JSON | Reported as **R1** ("`items` is missing or not an object"), and rules that depend on that field are skipped. Lint never throws on any JSON value | 0026 |
| 7 | Valid `check_times` (R8) | At least one day and one time; days are integers 1–7 (ISO, Monday = 1); times are `HH:MM`, 00:00–23:59; no duplicates. `alert_on` is a non-empty list of the five event names | 0027 |

Also decided in planning (follows from the above; called out for your review):
- **Basic types checked under R1** (Q6): `id`, `request`, `goal`, `expires_on` strings; `version` positive integer; `sources`, `people_who_count`, `alert_on` arrays; `items`, `check_times` objects; `done_when` an object with a non-empty `all` array of `{ item, is }` string pairs. Malformed `done_when` is therefore R1; R6 only checks references.
- **R5 detail:** an `items` object with zero items is an R5 reason; a proof rule with an unknown key, a `requires` entry other than `url`/`login`, or an empty `author_in` is an R5 reason.
- **Reason order (R9):** by rule (R1 → R8), then by field order in the block. Deterministic, so tests and the UI are stable.
- **Clarified while writing the ADRs** (follow from decisions 6 and the R5 detail; to confirm at the milestone check-in):
  - R2 also fires when `expires_on` is **missing** (R1 + R2, as ADR 0022 expects); when it is present but the wrong type, only R1 fires.
  - Item-level shape (an item that isn't an object, `values` missing or not an object, `label` missing or empty) is **R5**, not R1; R1 covers top-level fields only.
  - `id`, `request` and `goal` must be **non-empty** strings (R1). Duplicate entries in `sources` or `alert_on` are **not** checked (the spec doesn't ask for it).
  - R3 pattern is `/^T-\d+$/`, case-sensitive. A goal with "e.g." or "1.2" counts as more than one sentence (accepted consequence of decision 4).
- **New helper module `lib/sgt.ts`:** `sgtDate(now: Date): string` returns the `YYYY-MM-DD` date in Asia/Singapore via `Intl.DateTimeFormat` with `timeZone: "Asia/Singapore"` (ADR 0010). M3 and M5 reuse it.

Spec updates (documentation agent): §8 R2 (date meaning), R3 (format only, existence at read time), R4 (matching rules), R8 (valid days/times, non-empty `alert_on`), R9 (reason shape and order); R32 note that "past `expires_on`" means the Singapore date is after it; §7 folder layout adds `lib/sgt.ts`.

Spec gaps found: none blocking. R1 lists fields but not types; resolved by decision 6 above.

## 3. Files

| Path | Purpose |
|---|---|
| `lib/lint.ts` | `lintBlock`, `LintReason`, the vague-phrase list, message templates |
| `lib/sgt.ts` | `sgtDate(now)` |
| `tests/sgt.test.ts` | `sgtDate` across the Singapore midnight boundary, independent of process TZ |
| `tests/lint.required.test.ts` | R1, R9 |
| `tests/lint.goal-sources.test.ts` | R2, R3, R4 |
| `tests/lint.items.test.ts` | R5, R6, R7, R8 |
| `tests/lint.demo.test.ts` | H-001 passes; H-002 returns exactly seven reasons (R9, moment 1) |
| `docs/adr/0026-lint-contract.md`, `0027-lint-rule-details.md` | New ADRs |

Who writes what: test-writer → `tests/`; code-writer → `lib/`; documentation → `docs/`.

Dependencies: **none**.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`) → documentation if needed. One commit per batch; one check-in at the end of the milestone.

Tests assert `rule` and `field` exactly, and that `message` names the offending value (e.g. contains `"mobile release"`), not exact wording.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 2 plan and lint decisions` | 0 | — | This plan; ADRs 0026, 0027; spec §7, §8 |
| **B** `feat(lint): add lint result and required fields` | 1 | `R1:` each of the 11 fields missing → one R1 reason with that `field`; each wrong basic type → R1; `lintBlock` never throws for `null`, a string, an array, `{}`. `R9:` several missing fields → all reported, in field order; a valid block → `[]`. `schema:` `sgtDate` gives `2026-11-16` for `2026-11-15T16:00:00Z` and `2026-11-15` for `2026-11-15T15:59:59Z` | `lib/lint.ts` (R1 + aggregation), `lib/sgt.ts` |
| **C** `feat(lint): check expiry, sources and goal` | 2 | `R2:` `expires_on` yesterday (SGT) fails, today and tomorrow pass, an impossible date (`2026-02-30`) fails; missing expiry gives R1 **and** R2. `R3:` 0 and 4 sources fail with one count reason; `"mobile release"` and `"t-101"` fail per entry; `T-104` passes (format only). `R4:` each vague phrase caught, case-insensitive; "Tracking" caught, "racetrack" not; all phrases in one reason; 31 words fails, 30 passes; "Done. Then more." fails; a trailing period passes | `lib/lint.ts` |
| **D** `feat(lint): check items, done rule, people and alerts` | 3 | `R5:` zero items; an item with one value; `requires: ["phone"]`; empty `author_in`; unknown proof-rule key. `R6:` undefined item; undefined value for a defined item; skipped when `items` is invalid. `R7:` unknown id in `people_who_count`; unknown id in `author_in`. `R8:` unknown alert event; empty `alert_on`; day 0 and 8; time `"25:00"` and `"9:00"`; duplicate day or time; empty days or times | `lib/lint.ts` |
| **E** `test(lint): lint the demo blocks` | 4 | `R9:` seed H-001 with `now = SIM_START` and seed people → `[]`. Seed H-002 → exactly 7 reasons, rules `[R1, R2, R3, R3, R4, R5, R6]` in that order, fields `expires_on`, `expires_on`, `sources`, `sources.4`, `goal`, `items.apps.values`, `done_when.all.0.item`; the R4 message names "keep an eye", "follow up" and "soon"; no reason mentions `T-104` | none expected (fix in `lib/lint.ts` if red) |

## 5. Acceptance criteria

From spec §14:
- [x] R1–R9 tests pass. Proven by: `npm test`; every test in `tests/lint.*.test.ts` is titled with its rule ID and passes. **Evidence:** 4 lint test files green (required 55, goal-sources 54, items 54, demo 9); titles start R1–R9
- [x] Vague block returns all reasons. Proven by: `tests/lint.demo.test.ts`, where H-002 gives exactly the seven reasons in §4 batch E. **Evidence:** test passes; live output: R1/R2 `expires_on`, R3 `sources`, R3 `sources.4` ("mobile release"), R4 `goal` ("keep an eye", "follow up", "soon"), R5 `items.apps.values`, R6 `done_when.all.0.item` ("website")

This milestone:
- [x] Lint is pure and total. Proven by: tests pass `now` and `people` in; the never-throws tests pass; `lib/lint.ts` has no `fs` import and no argument-less `new Date()` (hook + review). **Evidence:** never-throws and purity tests green; grep of `lib/lint.ts`, `lib/sgt.ts` finds no `node:fs`, `new Date()` or `Date.now`
- [x] Date meaning is timezone-safe. Proven by: `tests/sgt.test.ts` passes with the boundary cases. **Evidence:** green, incl. process TZ switched to UTC, Los Angeles, Kiritimati
- [x] H-001 is clean. Proven by: `tests/lint.demo.test.ts` returns `[]` for seed H-001. **Evidence:** green

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint` green
- [x] Every rule in scope has a test titled with its ID, committed with or before its code. Proven by: `git log`, test titles. **Evidence:** batches B–D each commit tests with code; E is tests only
- [x] Decisions recorded as ADRs with spec updates. Proven by: ADRs 0026, 0027; spec §7, §8 diff. **Evidence:** commit 276bbd7
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; nits addressed)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | Pass: 12 files, 495 tests (after the R4 end-mark fix) |
| Types | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Container (`lib/` changed) | `docker compose up` serves :3000; `docker compose run --rm app npm test` | Pass: HTTP 200, reset line and "Ready" in logs; container 12 files, 488 tests (before the R4 fix) |
| Each acceptance criterion | its "proven by" check from §5 | All ticked with evidence except merge-reviewer (next) |

Also noted during the build (for the milestone check-in): a goal ending in "..." or "?!" was fixed at the check-in to count as one sentence; a non-text `author_in` entry is R7 (tested in `tests/lint.demo.test.ts`); unknown keys on an item (besides `label`, `values`) are not checked.

## 7. Open items

- **Showing lint reasons and blocking approval of a failing block:** M8 (edit/approve flow).
- **Unknown thread IDs** (well-formed but not in `threads.json`): handled by the reader in M4.
- **R32 expiry stop:** M5, using `sgtDate` and the date meaning fixed here.
- **Approval gate (M8):** a version may be approved only if it lints clean **and** parses with the strict `BlockSchema` (ADR 0023). Lint checks rules, not every field (e.g. `status`, `visible_to`, unknown keys), so both are needed for nothing unrunnable to go live.
- **Duplicate sources (M4):** lint doesn't check them; the reader reads each listed thread once.
