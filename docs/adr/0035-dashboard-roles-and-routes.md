# 0035. Dashboard, roles, routes and actions

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §2 (Scope), §3 (UI decision), §5 (diagram), §7 (Block, Folder layout), §10 (Dev panel), §11 (UI spec), §16

## Context

Milestone 8 makes all seven demo moments clickable at `http://localhost:3000`. This ADR records decisions 1–7 and 9–19 of the [M8 plan](../plans/milestone-8-dashboard.md) §2; the look (decision 8) is [ADR 0036](0036-design-direction.md). The spec left gaps. A block had no title for the card. §11 had no place for alerts. The thread viewer was in the §7 layout but not in §11. "Run until…" had no input. §16 left open where the H-002 draft shows and whether to build a dry run. M8 adds no engine rules: code still decides (hard rule 1), and the screen only shows the engine's results and gates the buttons. All decisions below were confirmed by the user on 2026-11-28.

## Decision

1. **Drafts.** A *Drafts* section shows `draft` versions with their lint reasons, to the coordinator only. H-002 shows all seven reasons (R9, moment 1).
2. **Viewer.** A `hawk_viewer` cookie (`u_maya` or `u_leo`), set by the "Viewing as" switcher and read on the server. No cookie means **Maya (manager)**. The switcher stands in for login.
3. **Edit.** `/blocks/[id]/edit` (coordinator) is a JSON textarea prefilled with the latest version. A "Load Wednesday edit" button fills it from `data/seed/versions/H-001.v2.json`. Saving calls `proposeVersion`; lint reasons are shown but not required (R12).
4. **Review.** `/blocks/[id]/review/[version]` (manager) shows a field-by-field list of changed fields against the version before it. Arrays show added and removed entries. v1 vs v2 lists only `sources` (T-103 removed) and `not_counted` (one line added). v1 has no earlier version, so its page shows the JSON and "Lint: no problems" instead of a diff (demo Part 1 step 4).
5. **Approve.** One confirm modal, a native `<dialog>`: "Approve v2? v1 will stop." It calls `approveVersion` with the viewer, which refuses anyone but a manager (R11). Everything else is a page.
6. **Run check now** on a card is the same action as the dev panel's "Run next check".
7. **Run until…** is a select of upcoming check slots. Built last in the dev-panel batch.
8. **Dry run** is cut. It is named in the write-up's "what I'd build next".
9. **Raw AI output** is on the history page. Each observation shows the AI's item, value and quote next to code's verdict and reason (demo Part 2, Mon 13:00).
10. **Title.** A new required Block field, `title`, 1–60 characters. The coordinator writes it next to `goal`; the manager approves it with the rest of the block. Seed: H-001 v1 and v2 "Mobile apps test readiness", H-002 "Apps follow-up". Lint R1–R8 do not change and H-002 still gets seven reasons. A missing title fails `BlockSchema`, which `proposeVersion` and `approveVersion` both parse. So a draft without a valid title is refused when it is saved (`proposeVersion` parses `BlockSchema`), not by lint; R1 is unchanged (decided while writing batch A; for review at the milestone check-in).
11. **Alerts.** An alert is the message Hawk would send the watcher (R36–R37 text). The action you just clicked shows its new alerts as **toasts in the bottom-right**, one per alert, each dismissable. A **"Latest alerts"** list near the top shows the newest 5. Both show only alerts the viewer may see (R38). The full list is on the history page.
12. **Proof links** open a thread viewer, `/threads/[id]`: messages up to the simulated `now`, the linked message highlighted (e.g. `/threads/T-101#M02`). A forbidden thread (T-103) shows "Hawk can't read this thread" and no messages.
13. **Routes:** `/` dashboard · `/blocks/[id]` history · `/blocks/[id]/edit` · `/blocks/[id]/review/[version]` · `/threads/[id]`.
14. **Buttons** are Server Actions (`app/actions.ts`) that call plain functions in `lib/actions.ts` (`saveEdit`, `approve`, viewer lookup; role checks first) and `lib/dev.ts` (`runNext`, `skipNext`, `runUntil`, `reset`). The spec's `POST /api/dev/step` and `/api/dev/reset` are thin Route Handlers over the same `lib/dev.ts`, 404 unless `HAWK_DEMO=true`. Each dev step takes time from the clock file and returns the new alerts the viewer may see, for the toasts (Mon 09:00 → one `source_blocked`).
15. **What changed** comes from history observations: the latest observation that changed the item's stored value (old → new, its quote, author, time, link). **Last proven value** for a `claimed` item is its latest stored value that wasn't `claimed`, or "not recorded". At Tue 13:00 that is iPhone `in_review` and Android `link_only`.
16. **UI testing** adds no dependency: Vitest on the view-model (`lib/dashboard.ts`, `lib/diff.ts`) and the server logic (`lib/dev.ts`, `lib/actions.ts`), the ux-reviewer, and a browser walk-through of all seven moments. No diff library either.

### Decided while writing batch A; for review at the milestone check-in

- **Viewer fallback:** a missing, unknown or invalid `hawk_viewer` value means Maya.
- **Unknown thread:** `/threads/[id]` for a thread not in `threads.json` (e.g. H-002's `T-104`) shows "This thread was not found in the chat" and no messages, matching the `not_found` reason.
- **Confirm text:** approving with no live version (v1): "Approve v1? It will go live." With a live version: "Approve vN? vM will stop." (e.g. "Approve v2? v1 will stop.").
- **Run check now** moves the clock and runs every live block, like Run next. The demo has one.
- **Time format:** every UI time uses the R37 format, e.g. "Tue 17 Nov 13:00" (no comma), in `Asia/Singapore`.
- **Scope:** the thread viewer moves from §2 "Stretch" into scope. §2 item 7 and the §5 diagram name the coordinator-only Drafts section next to the three lists.

## Alternatives considered

- **`request` as the card title:** it is the manager's exact words, stored once and never edited (R12), so the coordinator could not give the card a short label of their own.
- **An AI-written title:** the AI only reads messages (hard rule 1), and blocks are hand-written in this build (§5). "AI suggests a title, a human approves it" goes in "what I'd build next".
- **Modals for edit and review:** a JSON textarea and a diff need room, and a page has its own URL for the demo. The one modal guards the one action that can't be undone in the demo.
- **Alerts only on the history page:** the watcher would not see an alert without opening history, so alerts would have no place on the first screen.
- **Route Handlers only:** every button would need client-side fetch code. Server Actions keep the buttons as forms; the spec's API stays as a thin layer over the same functions.
- **Dry-run preview on the review page:** not in the brief's build list or the seven moments, and the deadline is Sun 2026-11-29.

## Consequences

- Spec: §2 (thread viewer in scope; Drafts), §3 (cookie, default Maya), §5 (diagram), §7 (`title`; M8 modules), §10 (Run until, shared `lib/dev.ts`, toasts, time format), §11 (sections, card, alerts, pages, routes, thread viewer, time format), §16 (draft blocks resolved; dry run cut).
- Seed and schema change in batch T: `BlockSchema` gains `title`; every seed block and the v2 file gain one; test fixtures need one. `npm run verify` must still pass 17/17.
- `readBlocks` gives `null` for H-002 (it fails `BlockSchema`), so the Drafts section needs the raw file to lint.
- README (M9) says the switcher stands in for login.
- Tests: `tests/dashboard.test.ts`, `tests/dashboard.moments.test.ts`, `tests/dev.test.ts`, `tests/actions.test.ts`, `tests/diff.test.ts`, plus title tests in `tests/schemas.block.test.ts` and the seed tests.
