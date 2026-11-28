# 0025. Answer key organised per check slot

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §12 (Answer key, Check schedule and events), R17, R33, R35

## Context

Spec §12 gives the answer key as a table per message (state, verdict and alert after each one) and a separate table per check slot. `npm run verify` (Milestone 6) replays the week and compares against `docs/answer-key.json`, so the file needs one shape. Some outcomes are not decided yet.

## Decision

- `docs/answer-key.json` is organised **per check slot**: `block_id`, `start`, then `slots`, one per slot in the §12 schedule (17 slots, Mon 16 09:00 to Mon 23 13:00).
- Each slot has `at`, `run` (false for the skipped Thu 13:00), `block_version`, `messages_read`, `observations` (one per expected reading: `message_id`, `item`, `verdict`, `stored_value`), `no_reading_messages`, `items_after`, `alerts` (type and item only), `blocked_sources`, `missed_checks_new`, `stuck`, `status_after`, `events_after`. The shape is in the [Milestone 1 plan](../plans/milestone-1-types-seed.md) §3.1 and enforced by `AnswerKeySchema`.
- Per-message verdicts are nested in the slot that reads the message.
- **M07** has `"verdict": "rejected", "reason": "confirm_requires_manager", "or_no_readings": true`: either outcome from §12 passes. Items and alerts are the same either way.
- **Amended in Milestone 4:** each slot has `check_status`: `"partial"` from Mon 16 09:00 through Wed 18 13:00 (T-103 is blocked), `"ok"` from Wed 18 17:00, and `null` for the skipped Thu 19 13:00. A check with any blocked source is `partial` ([ADR 0030](0030-reader-and-blocked-sources.md)). (Amended 2026-11-28.)
- **Confirmed in Milestone 3** (was provisional): the missed Thu 13:00 check is recorded at the Thu 17:00 run ([ADR 0028](0028-schedule-and-clock.md)), and `stuck: true` is set at Thu 09:00, Thu 17:00 and Fri 09:00 ([ADR 0029](0029-stuck-by-check-days.md)). `tests/schedule.answer-key.test.ts` recomputes both for all 17 slots. (Amended 2026-11-28.)
- Block v2 as a seed file is **deferred to M6**. The key records the Wed edit and approval as `events_after` and the version per slot.
- **Amended in Milestone 6:** the v2 block is now the seed file `data/seed/versions/H-001.v2.json` (reset does not copy it). An event without `at` happens at its slot time, after that slot's check: v2 created Wed 18 09:00, approved Wed 18 13:00 ([ADR 0034](0034-versions-approval-and-verify.md)). The key itself is unchanged. (Amended 2026-11-28.)
- **Amended 2026-11-28 (while writing the M1 tests):** a top-level `start_events` records Maya's v1 approval before the first slot; a skipped slot has `block_version: null` and `stuck: null`; observations may also carry `reason` and `or_no_readings`; events carry `by` for approvals and an optional `at`. The matching history shapes in spec §7 were clarified at the same time: `since` is `null` while an item is `not_recorded` (R34), `stored_value` is `null` when nothing is stored, and `ProofRef` is defined.

## Alternatives considered

- **Per message:** matches the first §12 table, but the worker runs per slot. Slot-level facts (blocked sources, missed checks, versions, stuck) would have nowhere to go.

## Consequences

- `verify` can compare state slot by slot, as the worker produces it.
- M3 confirmed the provisional fields; M4 added `check_status`; M6 added the v2 block file and event times ([ADR 0034](0034-versions-approval-and-verify.md)).
