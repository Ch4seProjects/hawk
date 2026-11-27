# Milestone 1: Types, seed data and answer key, plan

Status: **done 2026-11-28** (approved 2026-11-28; merge-reviewer PASS; merged to `main` with `--no-ff`)
Date: 2026-11-28
Branch: `feat/m1-types-seed`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 1
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** every data shape in Hawk has one zod schema (types via `z.infer`), the seed data and the answer key exist as JSON, tests prove they match the schemas and spec §12, and `npm run reset` really restores state from seed.
- **Serves:** spec §14 row 1. No demo moment directly, but all seven read this data; H-002 is the input for Moment 1 (M2).
- **Out of scope:** lint rules R1–R9 (M2), clock/slots/late and the R35 definition (M3), the reader and `SourceBlockedError` (M4), mock AI fixtures, code checks, history writes and the worker (M5), `verify` and block v2 (M6), any UI (M8).

## 1. Rules in scope

M1 is mostly shape, not rules. Tests without a rule use an area tag (ADR 0016): `schema:`, `seed:`, `answer-key:`, `reset:`.

| Rule | Summary (from §8) | Test file | Module |
|---|---|---|---|
| R34 | Untracked item state is `not_recorded`, never invented | `tests/schemas.history.test.ts` | `lib/schemas/history.ts` |
| R14 (shape only) | Each observation records its `block_version` | `tests/schemas.history.test.ts` | `lib/schemas/history.ts` |
| R12 (shape only) | `request` is stored as written (seed H-001 has the exact §1 text) | `tests/seed.blocks.test.ts` | `data/seed/blocks/H-001.v1.json` |

## 2. Decisions

All six confirmed by the user on 2026-11-28.

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | Schema vs lint split | **Strict `BlockSchema`** (complete shape, `z.strictObject`, no unknown keys) for blocks that run. It checks **shape only** (types, enums, required fields), not R2–R8 semantics. Lint (M2) reads raw JSON so it can report all reasons. H-002 therefore **fails** `BlockSchema` (missing `expires_on`) and that is asserted | 0023 (new) |
| 2 | Where "T-103 is forbidden" lives | `threads.json` field `access: "allowed" \| "forbidden"`; the reader (M4) throws on `forbidden` | 0024 (new) |
| 3 | Answer key shape | **Per check slot** (see §3.1); per-message verdicts nested inside each slot | 0025 (new) |
| 4 | Block v2 as seed data | **Deferred to M6.** The answer key records the Wed edit/approve as events and the version per slot | — (open item) |
| 5 | Schema file layout | `lib/schemas/` with `chat.ts`, `block.ts`, `history.ts`, `clock.ts`, `answer-key.ts`, re-exported by `index.ts` (`@/lib/schemas`) | amend 0015 |
| 6 | Timestamp format | Every stored timestamp must end in `+08:00`; a shared `SgtTimestamp` schema enforces it. Dates (`expires_on`) are `YYYY-MM-DD` | amend 0010 |
| new | Check-in and commit cadence | **One check-in per milestone** (plan approval, then the finished branch). **One commit per related batch**, not per step. Still: ask before every commit, merge and push; tests committed before or with their code | amend 0016, 0017; CLAUDE.md rule 8; plan-framework skill |

Spec updates (documentation agent): §7 threads table and Thread shape gain `access`; §7 folder layout shows `lib/schemas/`; §7 note that all timestamps end in `+08:00`; §12 "Answer key" describes the per-slot JSON shape; §14 workflow line reflects the new cadence.

**Spec gaps found (not decided here; flagged for the milestone that owns them):**
- **Check `status` when a source is blocked** (M4/M5). §7 has `status: "ok" | "partial"` plus `blocked_sources`; R21 makes AI failure `partial`, but nothing says whether a blocked source does. The answer key leaves check `status` out until decided.
- **When a missed check is recorded** (M3). The answer key records the Thu 13:00 miss at the Thu 17:00 run (the next check). The "red" late signal at Thu 13:30 is a UI read of `isLate`, not a history write. Confirm in M3.
- **R35 stuck** (M3). The answer key marks `stuck: true` at Thu 09:00, Thu 17:00 and Fri 09:00, per §12, counting weekdays by date since the last change (Tue 13:00). Revisit if M3 defines it differently.

### 3.1 Answer key shape (`docs/answer-key.json`)

```jsonc
{
  "block_id": "H-001",
  "start": "2026-11-16T08:00:00+08:00",
  "start_events": [                      // before the first slot: Maya approves v1 (demo Part 1)
    { "type": "version_approved", "version": 1, "by": "u_maya", "at": "2026-11-16T08:00:00+08:00" }
  ],
  "slots": [
    {
      "at": "2026-11-16T09:00:00+08:00",
      "run": true,                       // false = skipped (Thu 13:00)
      "block_version": 1,                // null when skipped
      "messages_read": ["M01"],
      "observations": [                  // one per expected reading
        // { "message_id": "M02", "item": "iphone", "verdict": "accepted", "stored_value": "in_review" }
      ],
      "no_reading_messages": ["M01"],    // read, but produce no readings
      "items_after": { "iphone": "not_recorded", "android": "not_recorded" },
      "alerts": [{ "type": "source_blocked" }],   // type + item only; wording is M5
      "blocked_sources": ["T-103"],
      "missed_checks_new": [],
      "stuck": false,                    // null when skipped (no check ran)
      "status_after": "live",
      "events_after": []                 // e.g. { "type": "version_created", "version": 2 }
    }
  ]
}
```

M07 allows either outcome from §12 (AI returns `confirmed` → `rejected` with `confirm_requires_manager`, or no readings): its entry uses `"verdict": "rejected", "reason": "confirm_requires_manager", "or_no_readings": true`. Either way items and alerts are unchanged, and those are what `verify` (M6) must match.

The 17 slots follow §12 "Check schedule and events": Mon 16 ×3, Tue 17 ×3, Wed 18 ×3, Thu 19 ×3 (13:00 skipped), Fri 20 ×3, Mon 23 09:00 and 13:00 (done → stopped; no later slots).

## 3. Files

| Path | Purpose |
|---|---|
| `lib/schemas/common.ts` | `SgtTimestamp` (`+08:00` only), `IsoDate`, ID strings |
| `lib/schemas/chat.ts` | `PersonSchema`, `ThreadSchema` (with `access`), `MessageSchema` |
| `lib/schemas/block.ts` | `ProofRuleSchema`, `ItemSchema`, `DoneWhenSchema`, `AlertTypeSchema`, `CheckTimesSchema`, `BlockStatusSchema`, `StopReasonSchema`, `BlockSchema` (strict) |
| `lib/schemas/history.ts` | `ItemStateSchema` (value or `not_recorded`), `ObservationSchema`, `CheckRunSchema`, `MissedCheckSchema`, `AlertSchema`, `HistorySchema` |
| `lib/schemas/clock.ts` | `ClockSchema` |
| `lib/schemas/answer-key.ts` | `AnswerKeySchema` (§3.1) |
| `lib/schemas/index.ts` | Re-exports schemas and `z.infer` types |
| `lib/state.ts` | `resetState({ seedDir, stateDir, start })`: clears `stateDir` (keeps `.gitkeep`), copies `seed/blocks/` → `state/blocks/`, writes `clock.json`, creates an empty `history/` |
| `scripts/reset.ts` | Calls `resetState` with the real folders and the §7 start time |
| `data/seed/people.json`, `threads.json`, `messages.json` | §7 people and threads, §12 messages M01–M11 verbatim |
| `data/seed/blocks/H-001.v1.json` | §7 block, status `in_review` |
| `data/seed/blocks/H-002.v1.json` | Vague block per ADR 0022 |
| `docs/answer-key.json` | §3.1 shape, 17 slots |
| `tests/schemas.chat.test.ts`, `schemas.block.test.ts`, `schemas.history.test.ts`, `seed.test.ts`, `answer-key.test.ts`, `reset.test.ts` | Tests below |
| `docs/adr/0023-…`, `0024-…`, `0025-…` | New ADRs; amendments to 0010, 0015, 0016, 0017 |

Who writes what (agent scopes): **test-writer** → `tests/`. **code-writer** → `lib/`, `scripts/`, `data/seed/` (code-writer is only barred from `tests/` and `fixtures/`). **documentation** → `docs/` (ADRs, spec, `answer-key.json`), plus `CLAUDE.md` rule 8 and the plan-framework skill edited by me, since no agent's scope covers them.

Dependencies: **none**. zod 4 is already installed.

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer (or documentation for docs JSON) → test-runner (full `npm test`, `typecheck`, `lint` green). I check in with you once, at the end of the milestone, unless something blocks.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `chore(claude): check in per milestone, commit per batch` | 0 | — (process docs) | Amend ADR 0016, 0017, CLAUDE.md rule 8, plan-framework SKILL.md §5 |
| **B** `docs: add milestone 1 plan and data-model decisions` | 0 | — | This plan; ADRs 0023–0025; amend 0010, 0015; spec §7, §12, §14 |
| **C** `feat(schemas): add chat schemas and seed chat data` | 1 | `schema:` Person/Thread/Message accept valid and reject bad (missing field, unknown key, non-`+08:00` timestamp, bad `access`). `seed:` people.json = §7 four people; threads.json = T-101/T-102 allowed, T-103 forbidden; messages.json = M01–M11 with §12 ids, threads, authors, times and exact text; every `author_id` and `thread_id` resolves | `lib/schemas/common.ts`, `chat.ts`, `index.ts`; the three seed files; **remove `--passWithNoTests`** from `npm test` |
| **D** `feat(schemas): add block schema and seed blocks` | 2 | `schema:` BlockSchema accepts §7 H-001 and rejects: unknown key, bad `requires` entry, `stop_when` other than `done_or_expired`, bad alert type, bad status. `seed:` H-001.v1 parses, `request` equals the §1 sentence (R12), status `in_review`, `approved_by` null. `seed:` H-002.v1 is a JSON object with id `H-002`, status `draft`, and **fails** `BlockSchema` only because `expires_on` is missing (ADR 0023) | `lib/schemas/block.ts`; `H-001.v1.json`, `H-002.v1.json` |
| **E** `feat(schemas): add history, clock and answer key` | 3 | `R34:` ItemState accepts `not_recorded` and a value; `R14:` Observation requires `block_version`; `schema:` History/Clock/AlertType accept valid, reject bad verdict or non-`+08:00` time | `lib/schemas/history.ts`, `clock.ts` |
| | 4 | `answer-key:` file parses with AnswerKeySchema; 17 slots in time order starting Mon 16 09:00; Thu 13:00 has `run: false`; every message id, item and value exists in the seed and H-001; every M01–M11 except M04 is read exactly once; M04 is never read; last slot `status_after: "stopped"` with alert `done` | `lib/schemas/answer-key.ts` (code-writer); `docs/answer-key.json` (documentation) |
| **F** `feat(scripts): reset state from seed` | 5 | `reset:` in a temp dir, `resetState` copies both blocks, writes a clock that parses with ClockSchema at the given start, leaves `history/` empty, keeps `.gitkeep`, and running it twice gives the same result | `lib/state.ts`, `scripts/reset.ts` |

Batches A and B land first, on the branch, before any code. C–F each include their tests and code in one commit (tests written first, per ADR 0016).

## 5. Acceptance criteria

From spec §14:
- [x] Seed validates against schemas. Proven by: `npm test`, where the `seed:` tests pass for people, threads, messages and H-001, and H-002 is shown to fail `BlockSchema` for exactly the missing `expires_on`. **Evidence:** `tests/seed.test.ts`, `tests/seed.blocks.test.ts` green (H-002 issue paths `[["expires_on"]]`)
- [x] `--passWithNoTests` removed. Proven by: `package.json` `test` script is `vitest run`; `npm test` exits 0 with the M1 tests. **Evidence:** `"test": "vitest run"`; 7 files, 312 tests passed

This milestone:
- [x] Seed messages match spec §12 word for word. Proven by: the `seed:` messages test compares every id, thread, author, time and text. **Evidence:** 11 per-message `seed:` cases green
- [x] Answer key covers the week. Proven by: the `answer-key:` tests (17 slots, M04 never read, ends stopped with `done`). **Evidence:** `tests/answer-key.test.ts` green (32 tests)
- [x] `npm run reset` restores state. Proven by: the `reset:` tests, plus `npm run reset`, after which `data/state/` holds `clock.json` (Mon 16 08:00 +08:00), `blocks/H-001.v1.json`, `blocks/H-002.v1.json`. **Evidence:** 21 `reset:` tests green; host run listed exactly `.gitkeep`, `blocks/H-001.v1.json`, `blocks/H-002.v1.json`, `clock.json` (`2026-11-16T08:00:00+08:00`), empty `history/`
- [x] The agent-scope hook fires inside an agent (M0 carry-over). Proven by: a test-writer attempt to edit outside `tests/` is blocked with the `guard-agent-scope` message. **Evidence:** test-writer's Write to `lib/scope-probe.ts` was blocked: "Blocked by guard-agent-scope: test-writer may only edit: tests/, fixtures/. "lib/scope-probe.ts" is out of scope. (TDD roles, ADR 0016)"; no file created

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint` green
- [x] Every rule in scope has a test titled with its ID, committed before or with its code. Proven by: `git log` order, test titles. **Evidence:** R34/R14 in `tests/schemas.history.test.ts`, R12 in `tests/seed.blocks.test.ts`; each batch commit contains its tests and code together
- [x] Decisions recorded as ADRs with spec updates. **Evidence:** ADRs 0023–0025 new; 0010, 0015, 0016, 0017 amended; spec §6, §7, §12, §14, §16 updated
- [x] merge-reviewer: PASS (2026-11-28, no must-fix; nits addressed)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | Pass: 7 files, 312 tests |
| Types | `npm run typecheck` | Pass (exit 0) |
| Lint | `npm run lint` | Pass (exit 0) |
| Reset on host | `npm run reset`, then list `data/state/` | Pass: `.gitkeep`, 2 blocks, `clock.json` at Mon 16 08:00 +08:00, empty `history/` |
| Container (`package.json`, `scripts/`, `lib/` changed) | `docker compose up` serves :3000 (reset runs at start); `docker compose run --rm app npm test` | Pass: logs show the reset line and "Ready"; page shows Demo mode on, AI reader mock; container `npm test` 7 files, 312 tests |
| Each acceptance criterion | its "proven by" check from §5 | All ticked with evidence except merge-reviewer (next) |

## 7. Open items

- **Block v2 seed file** (Wed edit: drop T-103, add a lookalike to `not_counted`): M6, for `verify`.
- **Check `status` with a blocked source:** M4/M5 (see §2 spec gaps).
- **When a missed check is recorded, and R35 stuck:** M3; the answer key may be amended then.
- **Draft H-002 on the dashboard:** M8.
- **`Observation.ai_value` when the AI output is invalid** (R20 → `unclear`, `invalid_ai_output`): currently a required non-empty string; likely needs `null`. Decide in M5.
- **`ItemState.since` once a value is stored:** slot time or message timestamp. Test fixtures use slot times; decide in M5.
