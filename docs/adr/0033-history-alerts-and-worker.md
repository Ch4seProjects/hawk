# 0033. History, alerts and the worker run

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §5 (Run flow), §7 (Block, History, Folder layout), §8 R8, R14, R20, R21, R31–R34, R36, R37, §10 (CLI), §16

## Context

Milestone 5 joins the reader (M4), the mock AI ([ADR 0031](0031-ai-step-and-mock-reader.md)) and the code checks ([ADR 0032](0032-code-checks-and-verdicts.md)) into one worker run that writes history. The spec left gaps. R32 says expiry stops the block "with an alert", but R36 listed only five alert types and none for expiry. R21 said "retry with backoff" without saying who retries or what happens to the rest of the thread. §16 asked whether `ItemState.since` is the slot time or the message timestamp. The spec named neither the order of a run nor which verdict raises which alert.

## Decision

1. **`expired` is a sixth alert type** (user decision, 2026-11-28). Added to `AlertTypeSchema`, so R8 lint accepts it, to R36, and to H-001's `alert_on`. H-002 is unchanged and still gets seven lint reasons.
2. **`since`** is the **message timestamp** of the reading that set the value (M02 → `2026-11-16T10:02:00+08:00`), not the slot time. It stays `null` while `not_recorded` (R34).
3. **Alerts**, each only if its type is in `alert_on`: accepted new value → `value_changed`; accepted `claimed` or `downgraded_to_claimed` → `claim_without_proof`, not also `value_changed` (M06 gives two, one per item, as in the answer key); `duplicate`, `rejected`, `unclear` → none; each `newlyBlocked` source → `source_blocked`; each newly missed slot → `check_missed`; done → `done`; expiry → `expired`.
4. **AI failure (R21).** Retries belong to the real reader (SDK `timeout: 20_000`, `maxRetries: 2`, M7). A throw reaching the worker means the call failed after retries. The worker stops **that thread** at the failed message: its `last_seen` stays before it, so it and later messages in that thread are retried next check. Other threads carry on. The check is `partial` (`checkStatus` with `aiFailed`). Only a throw leaves a message unseen: invalid output is a response, recorded as `unclear` (R20), and the message is marked seen (user decision, 2026-11-28).
5. **Processing order.** All new messages across threads in one order: `timestamp`, then `id`. Readings within a message keep the AI's order.
6. **Run order for one block:** R10 skip (not `live` or no `approved_by`) → R32 expiry → R33 missed slots → read (M4) → AI → checks → apply → R31 done → write the check `{ at, block_version, status, blocked_sources }` → write the block file if stopped. An expiry run only stops the block (`stopped` / `expired`) and raises the `expired` alert: nothing is read, no check record is written and no missed slots are recorded (user decision, 2026-11-28).
7. **History file.** `readHistory(stateDir, blockId)` returns a fresh history if the file is missing (items `not_recorded`, `since` null, empty lists, `last_seen` `{}`). `writeHistory` refuses any write that changes or removes an existing `observations`, `checks`, `missed_checks` or `alerts` entry. One history per block ID, across versions (R14).
8. **Links.** Observation and proof `link` = `/threads/<thread_id>#<message_id>`, e.g. `/threads/T-101#M06`.
9. **Alert text (R37)** is a fixed template with times formatted in `Asia/Singapore` and `not_recorded` shown as "not recorded", e.g. `iPhone app: in_review → claimed. "Both apps are done!" (Kim Lee, Tue 17 Nov 11:30). Proof: /threads/T-101#M06. Block v1.`
10. **CLI.** `npm run check -- --at <ISO>` writes the clock to `--at`, then runs one check; without `--at` it uses the current clock. It prints one line per block.
11. **Scope of the replay.** M5 replays Mon 09:00 → Wed 13:00 (8 slots, all v1) against the answer key with the mock. The full 17-slot week is M6 (`npm run verify`).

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
- Tests: `tests/apply.test.ts`, `tests/alerts.test.ts`, `tests/worker.test.ts`, `tests/worker.answer-key.test.ts`, plus history and block file tests (batch E).
