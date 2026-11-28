# 0033. History, alerts and the worker run

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §5 (Run flow), §7 (Block, History, Folder layout), §8 R8, R14, R20, R21, R31–R34, R36, R37, §10 (CLI), §16

## Context

Milestone 5 joins the reader (M4), the mock AI ([ADR 0031](0031-ai-step-and-mock-reader.md)) and the code checks ([ADR 0032](0032-code-checks-and-verdicts.md)) into one worker run that writes history. The spec left gaps. R32 says expiry stops the block "with an alert", but R36 listed only five alert types and none for expiry. R21 said "retry with backoff" without saying who retries or what happens to the rest of the thread. §16 asked whether `ItemState.since` is the slot time or the message timestamp. The spec named neither the order of a run nor which verdict raises which alert.

## Decision

1. **`expired` is a sixth alert type** (user decision, 2026-11-28). Added to `AlertTypeSchema`, so R8 lint accepts it, to R36, and to H-001's `alert_on`. H-002 is unchanged and still gets seven lint reasons.
2. **`since`** is the **message timestamp of the reading that last changed the value** (M02 → `2026-11-16T10:02:00+08:00`), not the slot time. It stays `null` while `not_recorded` (R34). It marks the last change of value, which R35 stuck counts from, so it moves only when the value changes: a same-value reading with new proof (a new fingerprint) keeps `since` (user decision, 2026-11-28).
3. **Alerts**, each only if its type is in `alert_on`: accepted new value → `value_changed`; accepted `claimed` or `downgraded_to_claimed` → `claim_without_proof`, not also `value_changed` (M06 gives two, one per item, as in the answer key); `duplicate`, `rejected`, `unclear` → none; each `newlyBlocked` source → `source_blocked`; each newly missed slot → `check_missed`; done → `done`; expiry → `expired`. An accepted reading with the **same value** but a new fingerprint (e.g. a new link for `link_only`) updates the item's `proof` and `fingerprint` but raises no alert, and `since` does not move (decision 2): `value_changed` needs a different value (decided during batch D; confirmed by the user on 2026-11-28). The `done` alert is raised by the worker after R31 (batch F); `applyMessage` only answers `isDone`.
4. **AI failure (R21).** Retries belong to the real reader (SDK `timeout: 20_000`, `maxRetries: 2`, M7). A throw reaching the worker means the call failed after retries. The worker stops **that thread** at the failed message: its `last_seen` stays before it, so it and later messages in that thread are retried next check. Other threads carry on. The check is `partial` (`checkStatus` with `aiFailed`). Only a throw leaves a message unseen: invalid output is a response, recorded as `unclear` (R20), and the message is marked seen (user decision, 2026-11-28). Invalid output keeps the check `ok`; only a throw makes it `partial`. A message whose call threw is not listed as read in the run summary (decided during batch F; confirmed by the user on 2026-11-28).
5. **Processing order.** All new messages across threads in one order: `timestamp`, then `id`. Readings within a message keep the AI's order.
6. **Run order for one block:** R10 skip (not `live` or no `approved_by`) → R32 expiry → R33 missed slots → read (M4) → AI → checks → apply → R31 done → write the check `{ at, block_version, status, blocked_sources }` → write the block file if stopped. An expiry run only stops the block (`stopped` / `expired`) and raises the `expired` alert: nothing is read, no check record is written and no missed slots are recorded (user decision, 2026-11-28).

   Decided during batch F; confirmed by the user on 2026-11-28:
   - **Done partway.** If the items reach `done_when` partway through a check, the rest of that check's messages are still read and applied. Done is evaluated once, after them.
   - **Alert order in one run:** `check_missed` (per slot), `source_blocked` (per newly blocked source), the message alerts (in processing order), then `done`. Alerts not tied to a message (`check_missed`, `source_blocked`, `done`, `expired`) have no `item` and no `observation_ref`.
   - **Write order on a stop** (done or expired): history first, then the block file. If the history write fails, the block stays `live` and the next run retries.
7. **History and block files.** One history per block ID, across versions, at `history/<block_id>.json` (R14).
   - `readHistory(stateDir, block)` never writes. A missing file gives a fresh history (items `not_recorded`, `since` null, empty lists, `last_seen` `{}`). A stored `block_id` that differs from `block.id` throws. Items the block has but the history lacks are added as `not_recorded` (R14 carry-over). Items a new version drops stay in the history for continuity but are not shown.
   - `writeHistory(stateDir, history)` validates with `HistorySchema`, then refuses (throws, writes nothing) if any existing `observations`, `checks`, `missed_checks` or `alerts` entry is removed or changed at its position. `last_seen` and `items` may change.
   - `readBlocks(stateDir)` returns `[{ file, block }]` sorted by file base name; `block` is null for a file that fails `BlockSchema` (e.g. the H-002 draft) or is not valid JSON; a missing `blocks/` gives `[]`. `writeBlock(stateDir, block)` validates, then writes `blocks/<id>.v<version>.json`, overwriting that version's file (status changes happen in place) and touching nothing else. It needs `blocks/` to exist; `resetState` creates it.
   - The `block_id` mismatch, dropped-item and missing-folder (`readBlocks` → `[]`, `writeBlock` needs `blocks/`) rules were decided during batch E; confirmed by the user on 2026-11-28.
8. **Links.** Observation and proof `link` = `/threads/<thread_id>#<message_id>`, e.g. `/threads/T-101#M06`.
9. **Alert text (R37)** is a fixed template per type (`lib/alerts.ts`). Times are formatted in `Asia/Singapore` as e.g. "Tue 17 Nov 11:30"; `not_recorded` shows as "not recorded"; the author is the `people` name, or the ID if there is none. Every text ends `Block v<N>.`
   - `value_changed`, `claim_without_proof`: `<item label>: <old> → <new>. "<quote>" (<author>, <time>). Proof: <link>. Block v<N>.` e.g. `iPhone app: in_review → claimed. "Both apps are done!" (Kim Lee, Tue 17 Nov 11:30). Proof: /threads/T-101#M06. Block v1.`
   - `source_blocked`: `Source <thread_id> is blocked: Hawk is forbidden to read it (forbidden).` or `… blocked: it was not found in the chat (not_found).`
   - `check_missed`: `Check missed: the <slot time> check did not run.`
   - `done`: `Done: every item has its done value; the block has stopped.`
   - `expired`: `Expired: the block passed its expiry date <expires_on> and has stopped.`
10. **CLI.** `npm run check -- --at <ISO>` writes the clock to `--at`, then runs one check; without `--at` it uses the current clock. It prints one line per block. Decided during batch F; confirmed by the user on 2026-11-28:
    - The arguments (`--at <ISO>` or `--at=<ISO>`, once, a valid `+08:00` timestamp) and the reader choice (`HAWK_AI`, fixtures) are checked **before** the clock is written, so a bad command changes nothing.
    - Line format: `<block_id> v<version>: <outcome>[ (<status>)], read <ids or nothing>[, blocked <thread ids>]; alerts <types or none>`. `outcome` is `checked`, `done` or `expired`; an expiry run has no status. E.g. Mon 09:00: `H-001 v1: checked (partial), read M01, blocked T-103; alerts source_blocked`.
    - No runnable block: `check at <iso>: no live blocks, nothing ran`.
    - Any error prints its message and exits with code 1.
11. **Scope of the replay.** M5 replays Mon 09:00 → Wed 13:00 (8 slots, all v1) against the answer key with the mock. The full 17-slot week is M6 (`npm run verify`).
12. **Run summary.** `runCheck({ seedDir, stateDir, now, reader })` runs the blocks in file-name order and returns one summary per block that ran (`[]` if none): `{ block_id, version, outcome, status?, read, blocked, alerts }`, where `read` is the message IDs recorded this run and `alerts` the alert types raised, in order (decided during batch F; confirmed by the user on 2026-11-28).

Modules: `lib/apply.ts` (pure), `lib/alerts.ts` (pure), `lib/history.ts` and `lib/blocks.ts` (file I/O), `lib/worker.ts` (`runCheck({ seedDir, stateDir, now, reader })`), `scripts/check.ts`.

## Alternatives considered

- **Stop silently on expiry:** R32 asks for an alert, and a watcher that just disappears looks like a bug to the manager.
- **`since` = slot time:** it records when Hawk looked, not when the fact happened. M08 posted at Fri 09:10 would read as Fri 13:00.
- **One `check_missed` alert per run, not per slot:** two missed slots would look like one. One per slot matches `missed_checks`, which has one entry per slot.
- **Retries in the worker:** the SDK already retries with backoff; a second retry loop in the worker would multiply the calls for one message.

## Consequences

- Closes the §16 item on `ItemState.since` and the R32/R36 conflict.
- Seed change: `data/seed/blocks/H-001.v1.json` `alert_on` gains `expired`. The answer key has no `expired` alert, since H-001 is done before `expires_on`.
- The dashboard (M8) reads history only; its "Run next check" calls `runCheck`.
- Tests: `tests/apply.test.ts`, `tests/alerts.test.ts`, `tests/worker.test.ts`, `tests/worker.answer-key.test.ts`, `tests/check-cli.test.ts`, plus history and block file tests (`tests/history.test.ts`, `tests/blocks.test.ts`).
