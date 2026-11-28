# 0034. Versions, approval and verify

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (Block, Block status, Folder layout), §8 R10–R14, §10 (CLI), §12 (Answer key), §16

## Context

Milestone 6 makes `npm run verify` replay all 17 answer-key slots, including Wednesday's edit (v2 drops T-103 and adds a lookalike) and Maya's approval. That needs code for versions and approval, which the spec left to the M8 UI. The spec also left gaps. §16 put the approval gate in M8, but verify needs it now. There was no v2 file ([ADR 0025](0025-answer-key-per-check-slot.md) deferred it). R10 checks `approved_by` but not `approved_at`, which R33 counts from. Nothing stopped two `live` versions of one block. The answer key's v2 events have no `at`. All nine decisions below were confirmed by the user on 2026-11-28.

## Decision

1. **v2 file:** `data/seed/versions/H-001.v2.json`. `resetState` copies only `data/seed/blocks/`, so v2 does not exist in state before the Wednesday edit.
2. **v2 content:** v1 with `version: 2`, status `in_review`, `approved_by`/`approved_at` null, sources `["T-101", "T-102"]`, and `not_counted` plus "a developer saying it works on their own device". `request`, items, `done_when`, `alert_on`, `check_times`, `stuck_after_days` and `expires_on` are unchanged.
3. **Version API** (`lib/versions.ts`):
   - `proposeVersion(stateDir: string, draft: unknown, now: Date): Block` parses `draft` with `BlockSchema` and requires: `id` of an existing block, `version` = highest existing + 1, `request` equal to the latest version's, status `in_review`, `approved_by`/`approved_at` null. It writes `blocks/<id>.v<version>.json` and never changes another version. Otherwise it throws a plain `Error` naming the reason (wrong id, wrong version, request changed, not `in_review`, approval set) and writes nothing. Lint is **not** required to propose: the coordinator may save a draft that still fails; the gate is at approval.
   - `approveVersion(stateDir: string, input: { blockId: string; version: number; by: string; people: Person[]; now: Date }): Block`. `by` must be a person with role `manager` (R11). The version must exist and be `in_review`. **Gate** (moved from M8): `lintBlock(raw, { now, people })` returns `[]` and `BlockSchema` parses ([ADR 0023](0023-strict-block-schema-lint-reads-raw.md)). It then sets `live`, `approved_by = by`, `approved_at = toSgtIso(now)`. Errors are plain `Error`s whose message names the reason: `not a manager`, `not in review`, `lint failed: <rules>`; an unknown version and a `BlockSchema` failure also throw plain `Error`s.
   - Maya's v1 approval at Mon 08:00 (the key's `start_events`) uses the same `approveVersion`.
4. **Approval fields:** a `BlockSchema` refine requires `approved_by` and `approved_at` to be both null or both set.
5. **Two live versions:** `approveVersion` makes every other `live` version of the same ID `stopped` with `stop_reason: "superseded"` (R13). As a guard, the worker runs only the **highest live version** per block ID.
6. **Where verify runs:** a temporary folder. `data/state` and its clock are never touched.
7. **What verify compares**, per slot: every answer-key field (`observations`, `messages_read`, `no_reading_messages`, `items_after`, `alerts`, `blocked_sources`, `check_status`, `missed_checks_new`, `block_version`, `status_after`) plus `stuck`, computed with `isStuck` where `lastChangeAt` is the latest item `since`, or the live version's `approved_at`. On the skipped slot the key's `stuck` is `null` and is not compared. An M07 entry with `or_no_readings` passes with the rejected readings or with none (as in M5). The reader comes from `selectReader(env)`, so M7 can run verify with the real AI.
8. **Event times:** an event's `at`, or the slot time when the key has none. v2 is created at Wed 18 09:00 and approved at Wed 18 13:00, each applied after that slot's check.
9. **Verify can fail:** a test replays with one wrong mock reading and expects a mismatch and a non-zero result.

Layout: `lib/verify.ts` exports `replayAnswerKey({ seedDir, key, reader }): Promise<SlotReport[]>`, one `{ at, pass, mismatches: string[] }` per slot, and `formatReport`. `scripts/verify.ts` is a thin entry: it prints the 17-row PASS/FAIL table and exits 1 on any mismatch.

### Decided during batches B+C (for review at the milestone check-in)

- **No `stop_reason` check on propose:** `proposeVersion` checks only the schema, `id`, `version`, `request`, status `in_review` and approval null. It does not look at a draft's `stop_reason`. It accepts `now` but does not read it yet; `now` is reserved for an audit record.
- **Supersede scope:** approval stops **every** other `live` version of the same ID, not just the one before it. A superseded version keeps its `approved_by` and `approved_at`.
- **Counting versions:** existing versions come from the `blocks/<id>.v<N>.json` file names (`blockVersions` in `lib/blocks.ts`). A file that fails the schema still counts toward "highest existing + 1". The latest version's `request` is read from its raw JSON (`readRawBlock`), so the request check works even if that file fails the schema.
- **Known limit (recorded, not fixed in M6):** if two versions wait at once (say v2 and v3), approving v3 and then v2 stops v3, because approval supersedes every other live version. The newer approved version ends up `stopped`. The demo never does this. The worker guard still runs only the highest live version. The user chose to record this rather than fix it.

## Alternatives considered

- **v2 in `data/seed/blocks/`:** reset would copy it, so v2 would sit in state from Monday and spoil demo moment 5.
- **Lint required to propose:** the coordinator could not save a draft that still has problems. The gate at approval already stops a bad version from running.
- **Gate left in the M8 UI:** verify needs approval in M6, and a gate in the UI only would let any other caller approve a version that fails lint.
- **Verify running in `data/state`:** it would overwrite the user's state and clock mid-demo.
- **Approval without `approved_at`:** R33 counts missed slots from `approved_at` before the first check, so a live block without it has no start time.

## Consequences

- Closes the §16 items "Approval gate" and "Block v2 seed file for verify". ADR 0025 is amended for the v2 file and event times.
- M8's edit form and Approve button call `proposeVersion` and `approveVersion`; Leo's edit can load the v2 file.
- M7 reruns `HAWK_AI=real npm run verify` and explains any differences.
- Approving an older waiting version after a newer one stops the newer one (known limit above). Fixing it needs a new ADR.
- Tests: `tests/versions.test.ts`, `tests/seed.versions.test.ts`, `tests/verify.test.ts`, plus additions to `tests/schemas.block.test.ts` and `tests/worker.test.ts`.
