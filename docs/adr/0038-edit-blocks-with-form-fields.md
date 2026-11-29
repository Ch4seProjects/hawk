# 0038. Edit blocks with form fields

- **Status:** Accepted
- **Date:** 2026-11-29
- **Spec:** §5 (Setup flow), §7 (Folder layout), §11 (Pages and routes, Edit and approve), §13 (Demo script)

## Context

The edit page (`/blocks/[id]/edit`) was a JSON textarea ([ADR 0035](0035-dashboard-roles-and-routes.md) decision 3; spec §5 "hand-written JSON in this build", §11 "Coordinator edits the block as JSON in a textarea"). Coordinators are non-technical, and in the user's words "no one edits with straight JSON". The manager's review page already says the block in plain words (ADR 0035 "Review page redesign"). Code still decides everything (hard rule 1): the form only builds the draft, and the server checks it as before (R12). Decided with the user in the manual UI review and confirmed by the user on 2026-11-29 (edit page redesign).

## Decision

1. **Form fields, no JSON.** The coordinator edits the block in real fields (`EditForm`, `app/components/edit-form.tsx`). The JSON is not shown at all.
2. **The form mirrors the review sheet:** the same section names, order and two-column `SheetSection` rows, so what Leo edits looks like what Maya approves.
   - **Title:** a text field, at most 60 characters.
   - **The request:** read-only, with "The request is kept as the manager wrote it." (R12).
   - **Done when:** the goal textarea, then one line per item: "<item> must be [stage ▾ | not needed for done]".
   - **What Hawk tracks:** each item's name, then its stages in order. Each stage has "needs a link" and "needs a login" ticks and "only:" person chips (`author_in`). Items and stages can be added and removed. A new item starts with the stages "not started" and "done".
   - **Doesn't count:** a list with add and remove.
   - **Where Hawk looks:** a tick per chat thread, by name. A forbidden thread shows "⚠ Hawk can't read this thread" (#leads-private); a source that isn't a thread shows "⚠ not a thread in the chat" (H-002's `T-104` and "mobile release"). Then ticks for whose messages count.
   - **Schedule:** Mon–Sun chips, time inputs with add and remove, "“Stuck” after N days with no change (0 = off)", "Stops when done, or at the end of <date>".
   - **Alerts** and **Who sees it:** ticks. Who sees it lists Hawk users.
3. **Checks:** a Checks card under the form runs `lintBlock` live on the draft at the simulated `now`. With problems it adds "You can still save; the manager can approve only once there are no problems."
4. **Save** ("Save new version", "Saving…" while pending) sits at the bottom right, below the scrolling region (fixed-height layout, [ADR 0036](0036-design-direction.md)). A refused save's "Not saved: <error>" sits at the far left of the same row, with Save at the far right.
   - *Amended in the dashboard lists redesign (confirmed by the user on 2026-11-29): the hint "Saves vN; the manager approves it before Hawk uses it." beside Save was removed. The meta line still says "this saves vN". The refusal moved to the far left of the Save row.*
5. **Mechanism.** `fromDraft` and `toDraft` in `app/components/block-form.ts` are pure. The save path is unchanged: the form posts the draft JSON to `saveEditAction` → `saveEdit` → `proposeVersion`, so every server check stays (role, JSON, id, version, request, lifecycle fields).
   - An untouched form saves exactly the JSON it loaded, key order kept. Checked for H-001 v1, the Wednesday v2 and H-002.
   - Fields the form doesn't own (`id`, `version`, `request`, `status`, approval and stop fields) pass through untouched.
   - A done-rule entry for an item the block doesn't track (H-002's "website") is kept and shown with a ⚠ and a remove button, not silently dropped, so lint still reports it.
   - Loaded rows get position-based keys, so the server render and the browser agree.
6. **Intro box only when needed.** The "Starting from vN" box is gone; the meta line ("H-001 · latest v1 · this saves v2") already says it. A box shows only for the manager's send-back note (R39) or, in demo mode, "Demo: the form holds the coordinator's prepared Wednesday change for H-001."
7. **Bug fix.** Saving from the Wednesday edit used to reset the form and hide "Saved as v2, waiting for approval". The form is now keyed by the requested `load`, not the source it resolved to.

## Alternatives considered

- **Keep the JSON textarea:** coordinators are non-technical; the user rejected it.
- **Tabs or steps:** the user chose one form that mirrors the review sheet.
- **JSON as a read-only toggle beside the form:** the user chose to remove the JSON entirely.

## Consequences

- The coordinator never sees JSON. The manager's review page still has "Technical details (JSON)".
- **Known limits:** stages can't be reordered (a new stage is added at the end). Lint messages on the edit page are still in their technical form (rule, field path); the Drafts card shows the messages only, grouped by sheet section ([ADR 0035](0035-dashboard-roles-and-routes.md) "Dashboard lists redesign"). "Stuck after" left empty is not flagged by live lint (lint does not check `stuck_after_days`); the block schema refuses it on save, so Leo sees "Not saved: …" instead.
- The page-level dev panel that holds "Load Wednesday edit" is in [ADR 0035](0035-dashboard-roles-and-routes.md) "Page-level dev panel".
- Spec: §5 setup step 2, §7 folder layout (`block-form`), §11 Edit and approve and the fixed-height page list, §13 Wednesday step.
- Tests: `tests/block-form.test.ts` for `fromDraft` / `toDraft`.
