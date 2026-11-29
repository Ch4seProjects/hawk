# 0037. Reject sends a version back to draft

- **Status:** Accepted
- **Date:** 2026-11-29
- **Spec:** §3 (roles), §7 (Block, Block status, Folder layout), §8 R39, §11 (Dashboard Drafts, Edit and approve)

## Context

Until now the manager could only approve a version in review. If Maya did not like Leo's v2, she had no way to say so in Hawk: v2 sat "waiting for approval" on the card. The user asked for a **Reject** button next to Approve on the review page, decided with the user on 2026-11-29 during the review page redesign ([ADR 0035](0035-dashboard-roles-and-routes.md) "Review page redesign"). Code decides the state change (hard rule 1), and a refusal must write nothing, like approval (R11).

## Decision

New rule **R39**, in `rejectVersion(stateDir, { blockId, version, by, people, reason, now })` (`lib/versions.ts`):

1. **Who and what.** Only a person with role `manager` can reject, and only a version whose raw status is `in_review`. Lint does **not** have to pass: a version that fails lint can still be sent back.
2. **Reason.** Required: 1–280 characters after trimming (`REJECTION_REASON_MAX = 280`), stored trimmed.
3. **Check order:** manager, then the version exists, then it is in review, then the reason, then `BlockSchema`. A refusal throws a plain `Error` and writes nothing.
4. **Effect.** The same version goes from `in_review` to `draft` and gains `rejection: { by, at, reason }`, with `at` from `now` as `+08:00`. No other file changes, so a live version keeps running (like R13 while a version waits).
5. **Schema.** `rejection` (`RejectionSchema`) is the one optional Block field, so the existing seed files stay valid. A `BlockSchema` refine allows it only on a `draft`.
6. **It never carries over.** `proposeVersion` refuses a draft carrying `rejection` (an `in_review` block with it fails the refine). The edit page's starting JSON drops it (`nextDraftJson`). `diffBlocks` ignores it as a lifecycle field.
7. **Wrappers.** `reject` in `lib/actions.ts` (manager check first, `{ ok: false, error }` instead of throwing) and `rejectAction` in `app/actions.ts` (viewer from the cookie, `now` from the clock, redirect to `/` on success).
8. **What each role sees.**
   - Coordinator: the Drafts card shows "Sent back by Maya Tan · <time>" and the quoted reason. The edit page shows "Maya Tan sent vN back · <time>" and the reason. Every Draft card has an "Edit block" link.
   - A draft is listed only while it is its block's highest version, counted by file (so a broken newer file counts). The rejected draft leaves the list once Leo saves the next version.
   - Manager: a rejected version gives no waiting badge and no Review button. If the block has no other live, stopped or in-review version, it has no card at all (drafts never make a card).

## Alternatives considered

- **A new `stop_reason` "rejected" (status `stopped`):** the user chose back to `draft`. A rejected version is unfinished work for the coordinator, not a finished one.
- **Reason in history or in a separate file:** the reason belongs to that one version. Keeping it on the version needs no change to the history schema.
- **No reason:** the user chose a required reason, so the coordinator knows what to change.

## Consequences

- A re-submission is always a **new version number**. The rejected v2 still counts toward "highest + 1", so Leo's fix is v3.
- **Known limit:** the rejection is not shown on the History page timeline.
- Spec: §3 role table, §7 `rejection` field and the `in_review → draft` step, §8 R39, §11 (Reject on the review page, Drafts card, edit page, `reject` wrapper).
- Tests: `R39:` tests in `tests/versions.test.ts`, `tests/schemas.block.test.ts`, `tests/actions.test.ts`, `tests/dashboard.test.ts`, `tests/page-data.test.ts` and `tests/diff.test.ts`.
