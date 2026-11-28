# Milestone 4: Reader and blocked sources, plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; merged to `main` with `--no-ff`)
Date: 2026-11-28
Branch: `feat/m4-reader`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 4
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** a read-only reader returns, per listed source, only the new messages up to `now` (or a blocked result), and a small pure function decides when a blocked source is newly blocked (alert once), still blocked (no alert) or cleared, and whether a check is `ok` or `partial`.
- **Serves:** spec §14 row 4 ("R15–R17 tests pass; T-103 throws; M04 never returned"); **demo moment 2** (a blocked source, alerted once). Brief: "A reader that only fetches the thread IDs in the block", "An unreadable source is reported once as blocked. It is never reported as 'no change'."
- **Out of scope:** calling the reader from a worker, advancing `last_seen`, writing check records and the `source_blocked` alert to history (M5); the alert wording (M5, R37); the blocked badge on the card (M8); the v2 block file (M6).

## 1. Rules in scope

| Rule | Summary (from §8, with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| R15 | Read only thread IDs in `sources` (each once), only messages with `timestamp <= now` and after the `last_seen` message | `tests/reader.read.test.ts` | `lib/reader.ts` |
| R16 | The reader exposes no write, edit or send function; no file writes | `tests/reader.read.test.ts` | `lib/reader.ts` |
| R17 (reader) | A `forbidden` thread throws `SourceBlockedError` (`reason: "forbidden"`); an unknown thread throws it with `reason: "not_found"`; other sources still read; M04 never returned | `tests/reader.blocked.test.ts` | `lib/reader.ts` |
| R17 (code) | Compare with the last check's `blocked_sources`: newly blocked → alert, still blocked → no alert, gone → cleared; a check with any blocked source is `partial` | `tests/blocked.test.ts` | `lib/blocked.ts` |

## 2. Decisions

All eight confirmed by the user on 2026-11-28 ("go with the leans").

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | Module shape | `lib/reader.ts` exports exactly `SourceBlockedError`, `loadChat(seedDir)` (reads and zod-validates `threads.json` and `messages.json`; read-only) and `readSources(chat, { sources, lastSeen, now })` (pure) | 0030 |
| 2 | One blocked source | `readSources` reads each source separately and returns one result per source: `{ thread_id, status: "ok", messages }` or `{ thread_id, status: "blocked", reason }`. A blocked source never stops the others. `readThread` (internal) throws `SourceBlockedError` | 0030 |
| 3 | Unknown thread (H-002's `T-104`) | Same `SourceBlockedError` with `reason: "not_found"`; treated exactly like `forbidden` (blocked, alert once) | 0030 |
| 4 | "Newer than `last_seen`" | Thread messages sorted by `timestamp`, then `id`; return those after the `last_seen` message and with `timestamp <= now`. `last_seen` null or missing = from the start. A `last_seen` ID that is not in that thread throws a clear error (not a `SourceBlockedError`) rather than guessing (R34) | 0030 |
| 5 | Who advances `last_seen` | Not the reader (R16). The M5 worker advances it, so R21 can hold back a message whose AI call failed | 0030 |
| 6 | Duplicate sources | Read once, in first-listed order (closes spec §16 item) | 0030 |
| 7 | Check status with a blocked source | `partial`, with the thread in `blocked_sources`. `partial` still counts as a check that ran for R33 (`since` = last check of any status). Answer key gains per-slot `check_status` (`"partial"` Mon 09:00–Wed 13:00, `"ok"` from Wed 17:00, `null` for the skipped Thu 13:00) | 0030; amend 0025 |
| 8 | "Alert once" | Pure `blockedSourceChanges(previousBlocked, results)` in `lib/blocked.ts` returns `{ blocked, newlyBlocked, cleared }`; "previous" = the last check's `blocked_sources` (no new history field). Alert on each `newlyBlocked`. A source that recovers and fails again is a new episode and alerts again. `checkStatus({ blockedSources, aiFailed })` returns `partial` if either is set, else `ok` (M5 passes `aiFailed` for R21) | 0030 |

Also decided in planning (for review at the check-in):
- **Signatures:**
  - `class SourceBlockedError extends Error { thread_id: string; reason: "forbidden" | "not_found" }`
  - `loadChat(seedDir: string): { threads: Thread[]; messages: ChatMessage[] }`
  - `readSources(chat, { sources: string[]; lastSeen: Record<string, string | null>; now: Date }): SourceResult[]`
  - `blockedSourceChanges(previousBlocked: string[], results: SourceResult[]): { blocked: string[]; newlyBlocked: string[]; cleared: string[] }`: `cleared` = previously blocked and now either read ok or no longer listed (v2 removes T-103)
  - `checkStatus(input: { blockedSources: string[]; aiFailed: boolean }): "ok" | "partial"`
- **Results keep source order** (first-listed, deduplicated), so `blocked_sources` is deterministic.
- `lib/blocked.ts` is separate from the reader: the reader only fetches; deciding what a failure means is code (rule 1).

Spec updates (documentation agent): §8 R15 (sort order, dedupe, `last_seen` semantics), R17 (reasons, episodes, `partial`), R33 (a `partial` check counts as a check); §9 or a new reader subsection with the signatures; §7 layout notes `lib/reader.ts`, `lib/blocked.ts`; §12 answer key gains `check_status`; §16 mark "Duplicate sources" and "Check status when a source is blocked" resolved.

Spec gaps found: none new; the two §16 items above are resolved by decisions 6 and 7.

## 3. Files

| Path | Purpose |
|---|---|
| `lib/reader.ts` | `SourceBlockedError`, `loadChat`, `readSources` |
| `lib/blocked.ts` | `blockedSourceChanges`, `checkStatus` |
| `lib/schemas/answer-key.ts` | + `check_status: "ok" \| "partial" \| null` per slot |
| `docs/answer-key.json` | + `check_status` per slot |
| `tests/reader.read.test.ts`, `reader.blocked.test.ts`, `blocked.test.ts`, `reader.answer-key.test.ts` | Tests below |
| `docs/adr/0030-reader-and-blocked-sources.md` | New ADR; amend 0025 |

Who writes what: test-writer → `tests/`; code-writer → `lib/`; documentation → `docs/`.

Dependencies: **none**.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`) → documentation if needed. One commit per batch; one check-in at the end.

**Change during execution (user-approved 2026-11-28):** batches B and C were committed together as `feat(reader): read listed threads and report blocked sources`. `readSources`'s signature includes the blocked result, so step 1's code already handled `forbidden` and `not_found`; committing the C tests with that code keeps tests with or before their code.

Reader tests use small in-memory chats (plain objects), plus the real seed via `loadChat`. All instants are explicit `+08:00` strings.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 4 plan and reader decisions` | 0 | — | This plan; ADR 0030; amend 0025; spec §7, §8, §9, §12, §16 |
| **B** `feat(reader): read only listed threads` | 1 | `R15:` only listed threads returned (a thread not in `sources` never appears); `timestamp <= now` (a message exactly at `now` included, one second later excluded); after `last_seen` only; `last_seen` null/missing = from the start; same timestamp ordered by `id`; unsorted input still returns ascending; duplicate source read once and results in first-listed order; `last_seen` not in the thread → clear error. Seed at Mon 17:00 with `last_seen` T-101 → M02 returns `[M03]`. `R16:` module exports exactly `SourceBlockedError`, `loadChat`, `readSources`; source has no `fs` write calls; `loadChat` leaves the seed dir unchanged; `loadChat` rejects invalid seed (zod) | `lib/reader.ts` |
| **C** `feat(reader): report blocked sources` | 2 | `R17:` T-103 (`forbidden`) → blocked result, `reason: "forbidden"`, no messages; T-104 (unknown) → `reason: "not_found"`; T-101 still returns M01 at Mon 09:00 alongside blocked T-103; M04 never returned at any `now` up to Mon 23 13:00; `SourceBlockedError` is an `Error` with `thread_id` and `reason` | `lib/reader.ts` |
| **D** `feat(blocked): track blocked sources across checks` | 3 | `R17:` first failure → `newlyBlocked: [T-103]`; second check still blocked → `newlyBlocked: []`, `blocked: [T-103]`; source read ok again → `cleared: [T-103]`; source removed from results (v2) → `cleared: [T-103]`; recover then fail again → newly blocked again; order follows results. `checkStatus`: blocked → `partial`; `aiFailed` → `partial`; neither → `ok` | `lib/blocked.ts` |
| **E** `test(reader): cross-check the answer key` | 4 | `R15:`/`R17:` walk the 17 answer-key slots with the real seed: sources = H-001 v1 while `block_version` is 1, v1 minus T-103 when 2; `last_seen` advanced to the last returned message per thread; at each run slot, returned IDs = `messages_read`, blocked = `blocked_sources`, `newlyBlocked` non-empty exactly where the slot expects a `source_blocked` alert, `checkStatus` = `check_status`; skipped slot has `check_status: null`. `schema:` answer key requires `check_status` | `lib/schemas/answer-key.ts`; `docs/answer-key.json` (documentation) |

## 5. Acceptance criteria

From spec §14:
- [x] R15–R17 tests pass. Proven by: `npm test`; `tests/reader.read.test.ts`, `reader.blocked.test.ts`, `blocked.test.ts` green. **Evidence:** 30 + 17 + 19 tests green
- [x] T-103 throws; M04 never returned. Proven by: R17 tests in `tests/reader.blocked.test.ts` and the answer-key walk (no slot returns M04). **Evidence:** T-103 blocked `forbidden` at all 174 hourly instants Mon 16 08:00 → Mon 23 13:00 and in every v1 slot; M04 never returned
- [x] Answer key agrees. Proven by: `tests/reader.answer-key.test.ts` green for all 17 slots (messages read, blocked sources, one `source_blocked` alert at Mon 09:00, check status). **Evidence:** all 16 run slots match; the only `newlyBlocked` is T-103 at Mon 09:00; `cleared` T-103 at Wed 17:00; 8 × `partial` then `ok`; skipped slot `null`
- [x] Reader is read-only. Proven by: R16 export test, hook, and grep of `lib/reader.ts` for write calls (empty). **Evidence:** exports exactly `SourceBlockedError`, `loadChat`, `readSources`; grep empty; `loadChat` leaves the seed dir unchanged
- [x] Open items resolved. Proven by: spec §16 marks duplicate sources and blocked-check status resolved; ADR 0025 notes `check_status` added. **Evidence:** commit 36e6634; `check_status` in `docs/answer-key.json` and `AnswerKeySlotSchema` (6f44c39)

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint` green
- [x] Every rule in scope has a test titled with its ID, committed with or before its code. Proven by: `git log`, test titles. **Evidence:** B+C (fdee119) and D (4126771) commit tests with code; E (6f44c39) commits tests with the schema field; every title starts R15/R16/R17
- [x] Decisions recorded as ADRs with spec updates. Proven by: ADR 0030, spec diff. **Evidence:** ADR 0030, ADR 0025 amended, spec §7, §8, §9, §12, §16 (36e6634)
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; nits noted at check-in)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | Pass: 22 files, 765 tests |
| Types | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Container (`lib/` changed) | `docker compose up` serves :3000; `docker compose run --rm app npm test` | Pass (after rebuilding the image): HTTP 200, reset line and "Ready" in logs; container 22 files, 765 tests |
| Each acceptance criterion | its "proven by" check from §5 | All ticked with evidence |

## 7. Open items

- **Worker wiring (M5):** call `readSources` per check, advance `last_seen` only past messages whose AI step succeeded (R21), write `{ at, block_version, status: checkStatus(...), blocked_sources }`, and emit one `source_blocked` alert per `newlyBlocked` (wording per R37).
- **Missed checks (M5):** `since` = the last check of any status (`ok` or `partial`).
- **Blocked badge (M8):** from the latest check's `blocked_sources`.
- **v2 block file (M6):** keep v1's `check_times` and `stuck_after_days`; sources `["T-101", "T-102"]`.
