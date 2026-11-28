# Milestone 6: Versions, approval and verify, plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; check-in 2026-11-28; merged to `main` with `--no-ff`, merge commit ab7d8e3, 2026-11-28)
Date: 2026-11-28
Branch: `feat/m6-verify`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 6
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** blocks can be versioned and approved by code (`proposeVersion`, `approveVersion`), and `npm run verify` replays all 17 answer-key slots, including the Wednesday edit and approval, in a temporary state folder: it prints one PASS/FAIL row per slot and exits 1 on any mismatch.
- **Serves:** spec §14 row 6 ("`npm run verify` matches the answer key for M01–M11"); **demo moment 5** (edited block waiting for approval, old version still running) in code; demo Part 3 step 2 (`npm run verify`). Brief: "An edited block becomes a new version that waits for approval; the old one keeps running."
- **Out of scope:** the edit form, diff view and Approve button (M8); the real AI reader (M7, which reruns verify with `HAWK_AI=real`); dry run (M8 option).

## 1. Rules in scope

| Rule | Summary (with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| R11 | Only a person with role `manager` approves; never the AI or the coordinator | `tests/versions.test.ts` | `lib/versions.ts` |
| R12 | A change creates version latest + 1 with status `in_review`, no approval; `request` never changes | `tests/versions.test.ts` | `lib/versions.ts` |
| R13 | The old version keeps running while the new one waits; on approval the new one goes `live` and the old one `stopped` / `superseded`; the worker runs only the highest live version per block ID | `tests/versions.test.ts`, `tests/worker.test.ts` | `lib/versions.ts`, `lib/worker.ts` |
| R14 | History continues across versions (shown by the replay: v2 checks append to v1's history) | `tests/verify.test.ts` | `lib/verify.ts` |
| R10 / R33 (support) | `approved_by` and `approved_at` are both null or both set (`BlockSchema` refine) | `tests/schemas.block.test.ts` | `lib/schemas/block.ts` |
| Approval gate | Approve only a version that lints clean and parses with `BlockSchema` (ADR 0023; moved from M8) | `tests/versions.test.ts` | `lib/versions.ts` |
| §14 row 6 | `npm run verify` replays 17 slots and matches the answer key; a wrong reading makes it fail | `tests/verify.test.ts` | `lib/verify.ts`, `scripts/verify.ts` |

## 2. Decisions

All nine confirmed by the user on 2026-11-28 ("go with the leans").

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | Where the v2 file lives | `data/seed/versions/H-001.v2.json`; `resetState` copies only `blocks/`, so v2 never appears before the Wednesday edit | 0034 |
| 2 | v2 content | v1 with `version: 2`, status `in_review`, approval null, sources `["T-101", "T-102"]`, and `not_counted` + "a developer saying it works on their own device". Same `request`, items, `done_when`, `alert_on`, `check_times`, `stuck_after_days`, `expires_on` | 0034 |
| 3 | Version API | `lib/versions.ts`: `proposeVersion(stateDir, draft, now)` and `approveVersion(stateDir, { blockId, version, by, people, now })` (signatures below) | 0034 |
| 4 | `approved_at` with `approved_by` | `BlockSchema` refine: both null or both set (closes the M5 R33 baseline gap) | 0034 |
| 5 | Two live versions | `approveVersion` supersedes the old one; the worker also runs only the highest live version per block ID | 0034 |
| 6 | Where verify runs | A temporary folder; `data/state` and the clock are never touched | 0034 |
| 7 | What verify compares | Every answer-key field per slot (observations, `messages_read`, `no_reading_messages`, `items_after`, alerts, `blocked_sources`, `check_status`, `missed_checks_new`, `block_version`, `status_after`) plus `stuck` via `isStuck` with `lastChangeAt` = latest item `since`, or the live version's `approved_at` (refined in batch D: the highest approved version's; see ADR 0034). Prints 17 rows and exits 1 on any mismatch. Reader from `selectReader(env)` so M7 can run it real | 0034 |
| 8 | Event times | An event's `at`, or the slot time when the key has none (v2 created Wed 09:00, approved Wed 13:00), applied after that slot's check | 0034 |
| 9 | Proving verify can fail | A test replays with one wrong mock reading and expects a mismatch and a non-zero result | 0034 |

Also decided in planning (confirmed by the user on 2026-11-28):
- **Signatures:**
  - `proposeVersion(stateDir: string, draft: unknown, now: Date): Block`: parses `draft` with `BlockSchema`; requires `id` to match an existing block, `version` = highest existing + 1, `request` equal to the latest version's, status `in_review`, `approved_by`/`approved_at` null; writes `blocks/<id>.v<version>.json`; never changes another version. Lint is not required to propose (the coordinator may save a draft that still fails; the gate is at approval). (Changed at the check-in: a draft whose `stop_reason` is set is also refused; see ADR 0034.)
  - `approveVersion(stateDir: string, input: { blockId: string; version: number; by: string; people: Person[]; now: Date }): Block`: `by` must be a person with role `manager` (R11); the version must exist and be `in_review`; `lintBlock(raw, { now, people })` must return `[]` and `BlockSchema` must parse (gate). Sets `live`, `approved_by`, `approved_at = toSgtIso(now)`; any other `live` version of the same ID becomes `stopped` with `stop_reason: "superseded"` (R13). Errors are thrown as plain Errors whose message names the reason (`not a manager`, `not in review`, `lint failed: <rules>`).
  - Approving v1 at Mon 08:00 uses the same `approveVersion` (verify's `start_events`).
- **Verify layout:** `lib/verify.ts` exports `replayAnswerKey({ seedDir, key, reader }): Promise<SlotReport[]>` (`{ at, pass, mismatches: string[] }` per slot) and `formatReport`; `scripts/verify.ts` is a thin entry that prints the table and sets the exit code. (Updated in batch D: `SlotReport` gains `run`; `runVerifyCli` added; see ADR 0034 Layout.)
- **Stuck on the skipped slot:** the key's `stuck` is `null` there; verify skips that comparison.
- **M07:** an observation entry with `or_no_readings` passes with either the rejected readings or none (as in M5).

Spec updates (documentation agent): §7 (v2 file location; layout notes `lib/versions.ts`, `lib/verify.ts`), §8 R11–R13 (gate, supersede, highest live version), R10 (approval fields both set), §10 CLI (`npm run verify`), §12 (v2 file named; verify compares `stuck`), §16 mark "Approval gate" and "Block v2 seed file" resolved.

Spec gaps found: §16 "Approval gate (M8)" is needed by verify, so it moves to M6 (decision 3). The answer key's v2 events have no `at` (decision 8).

## 3. Files

| Path | Purpose |
|---|---|
| `lib/versions.ts` | `proposeVersion`, `approveVersion` |
| `lib/schemas/block.ts` | approval fields refine |
| `lib/worker.ts` | highest live version per block ID |
| `data/seed/versions/H-001.v2.json` | The Wednesday edit |
| `lib/verify.ts`, `scripts/verify.ts` | Replay and report |
| `tests/versions.test.ts`, `tests/seed.versions.test.ts`, `tests/verify.test.ts` (+ additions to `schemas.block`, `worker`) | Tests below |
| `docs/adr/0034-versions-approval-and-verify.md` | New ADR |

Who writes what: test-writer → `tests/`; code-writer → `lib/`, `scripts/`, `data/seed/`; documentation → `docs/`.

Dependencies: **none**.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`) → documentation if needed. One commit per batch, **with that batch's doc changes** (M5 reviewer nit); one check-in at the end.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 6 plan and version decisions` | 0 | — | This plan; ADR 0034; spec §7, §8, §10, §12, §16 |
| **B+C** `feat(versions): propose and approve versions` (one commit) | 1 | `R10:` refine (approved_by without approved_at rejected, and vice versa). `R11:` Leo, Kim, Raj, an unknown id → refused; Maya → live with `approved_by`, `approved_at`. `R12:` propose v2 → `in_review`, approval null, file written, v1 untouched; wrong version, changed `request`, wrong id, `live` status → refused. `R13:` approving v2 stops v1 `superseded`; while v2 waits, `runCheck` runs v1 only; two live versions in state → worker runs only the highest. Gate: lint failure (e.g. H-002-like draft) or schema failure → refused, nothing written; approving a `live` or `stopped` version → refused | `lib/versions.ts`, `lib/schemas/block.ts`, `lib/worker.ts` |
| (same commit as B) | 2 | `seed:` v2 parses with `BlockSchema`, lints clean at Wed 18 09:00, equals v1 except version, sources and the one added `not_counted` line; keeps `check_times`, `stuck_after_days`; `resetState` does not copy it | `data/seed/versions/H-001.v2.json` |
| **D** `feat(verify): replay the week against the answer key` | 3 | `R14:`/`R22`–`R36:` `replayAnswerKey` with the mock gives 17 passing slots; v2 observations carry `block_version: 2` and history is one file; the Wed 17:00 slot has no blocked sources; Thu 17:00 records the Thu 13:00 miss; Mon 23 13:00 ends `stopped`/`done`; data/state untouched. A wrong reading (M08 misread as `link_only` makes Fri 13:00 fail) gives a failing slot and a non-zero exit from the CLI helper | `lib/verify.ts`, `scripts/verify.ts` |
| **Fix** `fix(versions): refuse a draft with a stop reason` (from the check-in) | — | `R12: a draft with a stop_reason (…) is refused and nothing is written`, for `done`, `expired`, `superseded`, `manual` | `lib/versions.ts`; ADR 0034, spec §7, §8 R12/R13, §10, §12, this plan |

**B and C share one commit.** The plan had C as its own commit (`feat(seed): add H-001 v2 for the Wednesday edit`). B's tests propose the real v2 file, so the seed file had to land with B. Both now go in `feat(versions): propose and approve versions`, with the ADR 0034 and spec §8 R12/R13 notes on what was decided during B+C.

**Batch D example changed.** The plan's example was "M08 fixture without the login quote → still downgraded". That was wrong: proof is found in the message text ([ADR 0018](../adr/0018-url-and-login-detection.md)), and M08's text has the login, so a shortened quote changes nothing. The example is now "M08 misread as `link_only` makes Fri 13:00 fail". Decision 9 itself is unchanged.

## 5. Acceptance criteria

From spec §14:
- [x] `npm run verify` matches the answer key for M01–M11. Proven by: `npm run verify` prints 17 PASS rows and exits 0; `tests/verify.test.ts` green
- [x] Verify can fail. Proven by: the tampered-reading test reports a mismatch and a non-zero exit
- [x] Moment 5 works in code. Proven by: R12/R13 tests: v2 `in_review` while v1 runs; approval stops v1 `superseded`
- [x] Verify leaves the user's state alone. Proven by: test comparing `data/state` (or a stand-in) before and after; the replay uses a temp dir
- [x] Open items resolved. Proven by: spec §16 marks the approval gate and the v2 file resolved

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run verify` green
- [x] Every rule in scope has a test titled with its ID, committed with or before its code. Proven by: `git log`, test titles
- [x] Decisions recorded as ADRs with spec updates, each batch with its own docs. Proven by: ADR 0034, spec diff per commit
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; nits raised at check-in)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | 1254/1254 passed, 36 files |
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Answer key | `npm run verify` | 17 PASS rows (Thu 19 13:00 `PASS  (skipped)`), `17/17 slots match the answer key`, exit 0; `data/` unchanged |
| Container (`lib/`, `scripts/` changed) | rebuild; `docker compose up` serves :3000; `docker compose run --rm app npm test`; `docker compose run --rm app npm run verify` | image rebuilt; `docker compose up` served :3000 (HTTP 200); container `npm test` 1254/1254; container verify 17/17, exit 0 |
| Each acceptance criterion | its "proven by" check from §5 | all met (§5); tampered M02, M08 and M11-removed replays fail, CLI exits 1 |

## Check-in (2026-11-28)

- **merge-reviewer:** PASS, no must-fix.
- **Fixed before merge:** the reviewer found that a draft saved with `stop_reason: "done"` would go live still carrying it, because `approveVersion` copies the field. `proposeVersion` now refuses a draft whose `stop_reason` is set (commit `fix(versions): refuse a draft with a stop reason`; ADR 0034, spec R12).
- **Known limit kept:** approving v3 and then v2 stops v3, and the worker then runs v2's rules. Recorded in ADR 0034 and spec R13, not fixed.
- **Test titles:** the four `R14:` tests in `tests/verify.test.ts` are retitled `verify:`.
- **Nit left:** `compareObservations` pairs expected reasons with actual rows by position, so when the counts differ a FAIL message can show a reason on the wrong row. The pass/fail result is still correct (ADR 0034, batch D).
- **Confirmed:** the B+C and batch D decisions in ADR 0034 and the planning-time decisions in §2.

## 7. Open items

- **Edit form, diff and Approve button (M8):** call `proposeVersion` and `approveVersion`; Leo's edit can load `data/seed/versions/H-001.v2.json`.
- **Real reader (M7):** `HAWK_AI=real npm run verify`; explain any differences.
