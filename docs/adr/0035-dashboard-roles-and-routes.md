# 0035. Dashboard, roles, routes and actions

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §2 (Scope), §3 (UI decision), §5 (diagram), §6 (Environment variables), §7 (Block, Folder layout), §10 (Dev panel), §11 (UI spec), §13 (Demo script), §16

## Context

Milestone 8 makes all seven demo moments clickable at `http://localhost:3000`. This ADR records decisions 1–7 and 9–19 of the [M8 plan](../plans/milestone-8-dashboard.md) §2; the look (decision 8) is [ADR 0036](0036-design-direction.md). The spec left gaps. A block had no title for the card. §11 had no place for alerts. The thread viewer was in the §7 layout but not in §11. "Run until…" had no input. §16 left open where the H-002 draft shows and whether to build a dry run. M8 adds no engine rules: code still decides (hard rule 1), and the screen only shows the engine's results and gates the buttons. All decisions below were confirmed by the user on 2026-11-28.

## Decision

1. **Drafts.** A *Drafts* section shows `draft` versions with their lint reasons, to the coordinator only. H-002 shows all seven reasons (R9, moment 1).
2. **Viewer.** A `hawk_viewer` cookie (`u_maya` or `u_leo`), set by the "Viewing as" switcher and read on the server. No cookie means **Maya (manager)**. The switcher stands in for login.
3. **Edit.** `/blocks/[id]/edit` (coordinator) is a JSON textarea prefilled with the latest version. A "Load Wednesday edit" button fills it from `data/seed/versions/H-001.v2.json`. Saving calls `proposeVersion`; lint reasons are shown but not required (R12).
   - *Superseded in part by [ADR 0038](0038-edit-blocks-with-form-fields.md) (edit page redesign, 2026-11-29): the JSON textarea is replaced by form fields that mirror the review sheet. "Load Wednesday edit" moved to the edit page's dev panel row (see "Page-level dev panel" below). Saving still calls `proposeVersion` with lint not required.*
4. **Review.** `/blocks/[id]/review/[version]` (manager) shows a field-by-field list of changed fields against the version before it. Arrays show added and removed entries. v1 vs v2 lists only `sources` (T-103 removed) and `not_counted` (one line added). v1 has no earlier version, so its page shows the JSON and "Lint: no problems" instead of a diff (demo Part 1 step 4).
5. **Approve.** One confirm modal, a native `<dialog>`: "Approve v2? v1 will stop." It calls `approveVersion` with the viewer, which refuses anyone but a manager (R11). Everything else is a page.
6. **Run check now** on a card is the same action as the dev panel's "Run next check".
7. **Run until…** is a select of upcoming check slots. Built last in the dev-panel batch.
8. **Dry run** is cut. It is listed under "what I'd build next" in spec §16, which the write-up points to (wording corrected in M9).
9. **Raw AI output** is on the history page. Each observation shows the AI's item, value and quote next to code's verdict and reason (demo Part 2, Mon 13:00).
10. **Title.** A new required Block field, `title`, 1–60 characters and not only whitespace (the whitespace rule was added at the check-in). The coordinator writes it next to `goal`; the manager approves it with the rest of the block. Seed: H-001 v1 and v2 "Mobile apps test readiness", H-002 "Apps follow-up". Lint R1–R8 do not change and H-002 still gets seven reasons. A missing title fails `BlockSchema`, which `proposeVersion` and `approveVersion` both parse. So a draft without a valid title is refused when it is saved (`proposeVersion` parses `BlockSchema`), not by lint; R1 is unchanged (decided while writing batch A; confirmed by the user on 2026-11-29).
11. **Alerts.** An alert is the message Hawk would send the watcher (R36–R37 text). The action you just clicked shows its new alerts as **toasts in the bottom-right**, one per alert, each dismissable. A **"Latest alerts"** list near the top shows the newest 5. Both show only alerts the viewer may see (R38). The full list is on the history page.
12. **Proof links** open a thread viewer, `/threads/[id]`: messages up to the simulated `now`, the linked message highlighted (e.g. `/threads/T-101#M02`). A forbidden thread (T-103) shows "Hawk can't read this thread" and no messages.
13. **Routes:** `/` dashboard · `/blocks/[id]` history · `/blocks/[id]/edit` · `/blocks/[id]/review/[version]` · `/threads/[id]`.
14. **Buttons** are Server Actions (`app/actions.ts`) that call plain functions in `lib/actions.ts` (`saveEdit`, `approve`, viewer lookup; role checks first) and `lib/dev.ts` (`runNext`, `skipNext`, `runUntil`, `reset`). The spec's `POST /api/dev/step` and `/api/dev/reset` are thin Route Handlers over the same `lib/dev.ts`, 404 unless `HAWK_DEMO=true`. Each dev step takes time from the clock file and returns the new alerts the viewer may see, for the toasts (Mon 09:00 → one `source_blocked`).
15. **What changed** comes from history observations: the latest observation that changed the item's stored value (old → new, its quote, author, time, link). **Last proven value** for a `claimed` item is its latest stored value that wasn't `claimed`, or "not recorded". At Tue 13:00 that is iPhone `in_review` and Android `link_only`.
16. **UI testing** adds no dependency: Vitest on the view-model (`lib/dashboard.ts`, `lib/diff.ts`) and the server logic (`lib/dev.ts`, `lib/actions.ts`), the ux-reviewer, and a browser walk-through of all seven moments. No diff library either.

### Decided while writing batch A; confirmed by the user on 2026-11-29

- **Viewer fallback:** a missing, unknown or invalid `hawk_viewer` value means Maya.
- **Unknown thread:** `/threads/[id]` for a thread not in `threads.json` (e.g. H-002's `T-104`) shows "This thread was not found in the chat" and no messages, matching the `not_found` reason.
- **Confirm text:** approving with no live version (v1): "Approve v1? It will go live." With a live version: "Approve vN? vM will stop." (e.g. "Approve v2? v1 will stop.").
- **Run check now** moves the clock and runs every live block, like Run next. The demo has one.
- **Time format:** every UI time uses the R37 format, e.g. "Tue 17 Nov 13:00" (no comma), in `Asia/Singapore`.
- **Scope:** the thread viewer moves from §2 "Stretch" into scope. §2 item 7 and the §5 diagram name the coordinator-only Drafts section next to the three lists.

### Decided during batch B (confirmed by the user on 2026-11-29)

- **API:** `buildDashboard(input: { blocks: { file, block, raw }[]; histories; people; now; viewerId; demo }): DashboardView` in `lib/dashboard.ts`. It is pure. Every time it returns is a +08:00 ISO string. `LATEST_ALERTS = 5`.
- **Card version:** one card per block id, built from the highest `live` version; else the highest `stopped`; else the highest `in_review`. `draft` and `paused` versions never make a card. **Known gap:** nothing in this build sets `paused`, and the spec doesn't say how a paused block shows.
- **Waiting and approve** come from the highest `in_review` version, including v1 before its first approval. A stopped card can still carry them, but it stays in Stopped.
- **Stopped cards** are never late, stuck or given a blocked badge. Late and stuck are computed only for `live` cards with `approved_at`.
- **Blocked badges** come from the last check's `blocked_sources`, kept only if the card's version still lists the source. So v2 drops T-103 and the badge goes at Wed 13:00, right after approval (R17). Badge order: blocked, then waiting.
- **Last check** is the latest by `at`, across all versions. **Last change** (for stuck) is the latest item `since`, including items a newer version dropped; else `approved_at`. This is the same rule `lib/verify.ts` uses.
- **What changed** is the latest `accepted` or `downgraded_to_claimed` observation whose stored value differs from the item's previous value, among the items the card shows. `from` and `to` show `not_recorded` as "not recorded". **Last proven** for a `claimed` item is its latest stored value that wasn't `claimed`, from those same observations; else "not recorded".
- **Item proof** comes from the item's stored proof: quote, author name, time, link. It is left out for `claimed` items (they get "no proof") and when there is no proof.
- **Alerts:** R38 uses the card version's `visible_to`. A history alert has no version field, so the version is derived: through `observation_ref` to that observation's `block_version` (preferring the observation for the same item); else the check at the same `at`; else the trailing "Block vN." of the R37 text; else null. Newest first; ties keep history order.
- **Order:** cards are sorted by block id within each list. Drafts take id and version from the raw JSON (falling back to the file name, e.g. `H-002.v1.json`), title null if missing, sorted by id then version. Their reasons are `lintBlock(raw, { now, people })`. Coordinator only.
- **Unknown viewer:** `buildDashboard` throws on a viewer not in `people`. The "unknown means Maya" fallback lives in the cookie layer (`viewerFrom`, batch C).

### Decided during batch C (confirmed by the user on 2026-11-29)

- **No live block:** Run next, Skip and Run until refuse with "no live block" and change nothing. Before v1 is approved, moving the clock would push the Mon 09:00 moment to 13:00. After done, there is nothing left to run.
- **Next slot:** the earliest `nextSlot(check_times, clock)` across live blocks, strictly after the clock. From Mon 10:00 it is Mon 13:00.
- **Run until:** runs every slot <= until and leaves the clock at the last slot run, not at until (until Tue 16:00 stops at Tue 13:00). If until is before the next slot, it runs nothing. When the block finishes, it stops quietly (done at Mon 23 13:00).
- **Skip:** clock to the next slot + 30 min (Mon 09:30). It writes only the clock.
- **Reset:** the seed is restored and the clock is set to `SIM_START`.
- **Step result:** each step returns `{ now, ran, newAlerts }`. `newAlerts` holds only the alerts this step appended, in history order, kept only if the viewer is in the block's `visible_to` (R38). These feed the toasts.
- **`upcomingSlots`** (the Run until select): slots strictly after the clock, 15 by default (one week of H-001 slots, Mon 09:00 to Fri 17:00). Empty when nothing is live.
- **API:** `POST /api/dev/step { action: "run" | "skip" | "until", until? }` and `POST /api/dev/reset`.
  - 404 unless `HAWK_DEMO` is exactly `"true"`, read on each request (`TRUE` and `1` are 404).
  - 400 for an unknown or missing action, a missing or invalid `until` (it must be a `+08:00` timestamp), or a body that isn't JSON.
  - 409 `{ error }` for a refused step; 200 with the step JSON.
  - The viewer comes from the `hawk_viewer` cookie.
- **New env vars:** `HAWK_STATE_DIR` (default `data/state`) and `HAWK_SEED_DIR` (default `data/seed`), resolved from the working directory. They are mainly for tests; the app uses the defaults.
- **`saveEdit`:** coordinator only. It refuses JSON that doesn't parse and an `id` that isn't the block being edited. `proposeVersion` errors (wrong version, request changed, missing title) come back as `ok: false` with their message. Lint reasons are returned even when lint fails. Nothing is written on a refusal. Order: role, JSON parse, id check, `proposeVersion`, then lint on the raw draft.
- **`approve`:** manager only, checked before `approveVersion` (which checks again). `approveVersion` errors (lint fails, no such version, not in review) come back as `ok: false`. Nothing is written on a refusal.
- **`viewerFrom`:** only people with `uses_hawk: true` count. Anything else (no cookie, empty, `u_raj`, `u_kim`, garbage) means Maya. It throws if `people` has no `u_maya`. `VIEWER_COOKIE = "hawk_viewer"` and `DEFAULT_VIEWER_ID = "u_maya"` are in `lib/actions.ts`.
- **`loadWednesdayEdit`:** reads the highest `<seed>/versions/<id>.v<N>.json` (for H-001, `H-001.v2.json`) and returns it as pretty JSON. It throws for a block without one (H-002). No schema check: it is a draft, and saving checks it.
- **`lib/app-env.ts` (new):** `appDirs(env, cwd)` gives the seed and state folders from `HAWK_SEED_DIR` and `HAWK_STATE_DIR` (an empty value counts as unset). `isDemo(env)` is `HAWK_DEMO === "true"`. `appReader(env, cwd)` is `selectReader` with `fixtures/readings.json`. `appDevContext(env, cwd, viewerCookie)` builds a `DevContext`. The routes use it now; the batch D Server Actions will too.
- **One "live" rule:** `liveBlocks(stateDir)` is taken out of `runCheck` and exported from `lib/worker.ts`. The dev panel and the worker use the same function.
- **Refusals:** "no live block" is a `NoLiveBlockError` (a subclass of `Error`). The step route turns only that into 409; any other error is not caught and becomes a 500.
- **R38 for steps:** alerts are kept by the `visible_to` of the version that ran, read before the run, per block. `runUntil` does this per slot, so a version approved mid-way uses its own `visible_to`.
- **Clock on a failed run:** the clock is written to the slot before `runCheck`, as `npm run check` does. A run that throws leaves the clock moved.
- **Strict step body:** extra keys give 400 (`{ action: "run", until }` too). `until` is allowed only with `"until"` and must be a `+08:00` timestamp.
- **No reader for reset:** `reset` and `upcomingSlots` need no reader or viewer, so the reset route works under `HAWK_AI=real` without fixtures or a key.
- **Cookie in routes:** the routes read `hawk_viewer` from the `Cookie` header (`cookieValue` in `lib/actions.ts`), because Next's `cookies()` throws outside a Next request, e.g. in the route tests.

### Decided during batch D (confirmed by the user on 2026-11-29)

- **Viewing as:** two submit buttons with `aria-pressed`, not a select, so it works without JavaScript. `setViewerAction` sets `hawk_viewer` with `path=/`, `httpOnly`, `sameSite=lax` and no expiry (session only).
- **Dev steps:** one Server Action, `devStepAction` (`step` = `run`, `skip`, `until` or `reset`). One `useActionState` over it is shared by the dev panel, every card's Run check now and the toasts.
  - A `NoLiveBlockError` refusal shows inline (`role="alert"`) beside the control that ran it (the form's `source`: `panel` or the block id).
  - With demo off the action refuses inline: "The dev panel is off: it needs HAWK_DEMO=true." The routes still give 404.
  - While a step runs, the dev buttons are disabled and "Running…" shows.
  - The Run until select and button are hidden when there are no upcoming slots.
- **Toasts:** only the last step's alerts; a new step replaces them. Newest on top. Each closes after 8 s, paused while the pointer or focus is on them. Header "Type · block id · time" (e.g. "Source blocked · H-001 · " and the alert's time), then the R37 text; `role="status"`.
- **Card evidence:** what changed first. Then each other item with stored proof gets its own line: label, state and proof line (the changed item's proof is not repeated). Each `claimed` item gets "no proof · last proven: X". With no change: "No change recorded yet." Quotes are in curly quotes (“…”). The proof link text is "Proof: " plus the message id (e.g. "Proof: M02"). A stopped status reads with its reason, e.g. "stopped (done)". A draft with a null title reads "Untitled draft". A card never checked shows "Not checked yet".
- **Empty states**, one line per section:
  - Latest alerts: "No alerts yet."
  - Needs attention: "Nothing needs you right now." plus " Next check <time>." when an upcoming slot exists.
  - Watching: "No block is running quietly. Live blocks with nothing to act on show here."
  - Stopped: "No block has stopped. Blocks move here when done, expired or replaced."
  - Drafts: "No drafts. A draft shows here with its lint problems."
- **Approve:** `approveAction` revalidates `/` and redirects to `/` on success. `saveEditAction` revalidates `/` and stays on the page.
- **Time format:** `sgtTime`, exported from `lib/alerts.ts`, is the single time formatter (R37 format); `app/components/format.ts` re-exports it as `formatTime`.
- **Files:** `app/actions.ts` (`"use server"`: `setViewerAction`, `devStepAction`, `saveEditAction`, `approveAction`); `app/action-types.ts` (`DevActionState`, `INITIAL_DEV_STATE`, `ActionResult`; apart because a `"use server"` file may export only async functions); `app/dashboard-data.ts` (`loadDashboard`: reads the files and clock, calls `buildDashboard` and `upcomingSlots`). `app/components/`: `block-card`, `dev-actions` (provider, dev panel, Run check now, toasts), `draft-card`, `format`, `icons`, `latest-alerts`, `section`, `ui`, `viewer-switcher`.

**Open for the check-in:** R37 alert text shows raw values with underscores ("in_review → claimed"), while cards say "in review". Changing it would change alert texts that M5 tests pin, so it is left as is for now.

### Decided during batches E and F logic (confirmed by the user on 2026-11-29)

`lib/history-view.ts` (`buildHistoryView`, `buildThreadView`) and `lib/diff.ts` (`diffBlocks`) are pure. They share `nameOf`, `cardVersion`, `alertVersion`, `findViewer` and `seesAlerts` with `lib/dashboard.ts`.

- **Timeline:** oldest first by instant (now newest first: see "History page redesign" below). Ties go check, observation, alert, missed, then history order. Observations sit at their message time, so M02 (Mon 10:02) comes before the Mon 13:00 check that read it.
- **Times:** +08:00 ISO strings.
- **Alert version:** the same derivation as the dashboard (`alertVersion`).
- **Missed entry:** `at` is the slot; `recordedAt` is `detected_at`. `version` is set only when a check at `detected_at` exists (the Thu 13:00 miss: recorded Thu 17:00, version 2).
- **R38:** only alerts are filtered. Checks, observations and missed entries are shown to every Hawk user.
- **Unknown viewer and unknown blockId throw.** The history page checks first and calls `notFound()` for a 404. `now` is accepted but unused: the history only holds what has happened by `now`.
- **Title and `visible_to`** come from the version the dashboard card uses (`cardVersion`). If no version makes a card (only `draft` or `paused`), the highest parsed version is used.
- **Thread view:** messages with `timestamp <= now`, sorted by timestamp then id. This is a local copy of the reader's R15 sort, so `lib/reader.ts` keeps exactly its three runtime exports (R16). A forbidden thread gives `{ kind: "forbidden", name }` and never any messages (M04 is never shown). A thread not in `threads.json` gives `not_found`.
- **Diff (`diffBlocks(older, newer)`):**
  - Ignores lifecycle fields (`version`, `status`, `approved_by`, `approved_at`, `stop_reason`, and `rejection` since R39, [ADR 0037](0037-reject-sends-a-version-back-to-draft.md); review page redesign; confirmed by the user on 2026-11-29).
  - An array gives one `list` entry: added in the newer block's order, removed in the older block's order.
  - `items` is reported per item as `items.<name>`, with `from` null for an added item and `to` null for a removed one.
  - Any other changed field, nested objects included, gives one `changed` entry.
  - Field order comes from `BlockSchema`'s shape.
  - **Known gap:** a list that is only reordered gives no entry. R15 reads sources in first-listed order, so a reorder-only edit to `sources` would not show in the review diff. The demo's edit adds and removes, so it is not affected.

### Decided during the E and F pages (confirmed by the user on 2026-11-29)

- **Loaders:** `app/page-data.ts` is the one place these pages read files. `loadPageContext(env, cwd, viewerCookie)` gives the seed and state folders, people, the viewer (`viewerFrom`, so unknown means Maya), the "Viewing as" options and `now` from the clock. `loadHistoryPage`, `loadThreadPage`, `loadEditPage` and `loadReviewPage` build on it. `app/dashboard-data.ts` now exports `readBlockEntries`, `readHistories` and `viewerOptions` for reuse.
- **Page frame:** `PageShell` has the dashboard's header (wordmark, Viewing as, simulated time) without the dev panel. Then "Back to dashboard", the page title and one meta line (e.g. "H-001 · v2 · in review").
  - *Amended by the page-level dev panel (2026-11-29, see below): `PageShell` shows a dev panel row when the page passes its own tools (`devPanel`); today only the edit page does.*
- **Wrong role:** the edit page (not the coordinator) and the review page (not the manager) show a short notice instead of the form: "Only the coordinator can edit blocks. Switch 'Viewing as' …" / "Only the manager can approve. …". No disabled controls. The Server Actions still check the role.
- **History page:**
  - 404 when no version of the id parses (an unknown id, or only an invalid draft such as H-002).
  - Title is the history view's title; meta "H-001 · history". Empty timeline: "No checks have run yet. …".
  - Each observation shows two boxes. "AI read": item, value, quote; or "No valid reading: the AI output failed the schema." when all three are null. "Code decided": a verdict pill with the verdict written out, "· did not count" for rejected, duplicate and unclear, the reason and the stored value.
  - Check rows list blocked sources ("Source T-103 blocked"). Missed rows show "Check missed: <slot>" and "Recorded at <time>".
- **Proof links** are plain `<a>` (a full page load), not Next `<Link>`, on cards and in the timeline. So the thread page's CSS `:target` highlight applies on arrival.
- **Thread viewer:**
  - The linked message is highlighted with CSS `:target`: a left accent border plus the text "· Linked message", so it is not colour only. No JavaScript.
    - *Amended by the thread viewer redesign (2026-11-29, see below): no left border and no visible "· Linked message"; the target gets a blue dot after the author's name and the faint row tint, and screen readers hear "(linked message)".*
  - Meta "T-101 · messages up to <now>". No messages by `now`: "No messages in this thread by <now>."
  - Not found: the title is the id, then "This thread was not found in the chat. Hawk has no messages to show for it."
  - Forbidden: "Hawk can't read this thread (forbidden), so no messages are shown."
- **Edit page (changes decision 3):**
  - The textarea starts from the latest version made into the next draft: `version` = latest + 1, `status` `in_review`, `approved_by`, `approved_at` and `stop_reason` null, key order kept. It is only a starting point; `proposeVersion` still checks everything on save.
  - "Load Wednesday edit" is a plain link to `/blocks/[id]/edit?load=wednesday`, so it works without JavaScript. It shows only when the seed has a prepared edit for that block. Once loaded, a "Start from vN instead" link goes back.
    - *Amended by the page-level dev panel (2026-11-29, see below): both links moved from the page into the edit page's dev panel row, shown only in demo mode, and `?load=wednesday` is ignored outside demo mode. The textarea itself became form fields ([ADR 0038](0038-edit-blocks-with-form-fields.md)).*
  - Meta "H-001 · latest v1 · this saves v2". 404 for a block with no version in state.
  - The form is controlled, so the coordinator's text survives a refused save. A refusal shows "Not saved: <error>" plus lint reasons if any (`role="alert"`).
  - On success: "Saved as vN, waiting for approval", the lint result, "The manager can approve it only once lint has no problems." when lint has problems, and links to the dashboard and history.
- **Review page (refines decision 4):**
  - 404 when the version param is not a positive integer, or that block version is not in state.
  - The diff is against the version it would replace. For a version `in_review`: the highest other `live` version. Otherwise, or with none live: the highest earlier parsed version.
  - With nothing to compare (v1) it shows the whole JSON and "There is no earlier version to compare with, so here is the whole block."
  - Lint runs at `now` on the raw JSON: "Lint: no problems" or "Lint: N problems" with each reason.
  - "Approve vN" shows only for a version `in_review`. Any other status reads "This version is <status>. Only a version in review can be approved." The status text is "stopped (<reason>)" for a stopped version, else the card wording.
  - No field changes: "No field changes apart from version and status."
  - Diff rendering: list fields show "+ added" / "− removed" lines. `items.<name>` shows Before and After JSON ("No such item: this adds it." / "… removes it."). Other fields show Before and After values.
- **Approve dialog:** a refusal from `approveAction` closes the dialog and shows "Not approved: <error>" beside the button (`role="alert"`). Success redirects to `/` (batch D).
- **Shared lint list:** `LintReasonList` and `LintResult` (`app/components/lint-result.tsx`) are used by the Drafts card, the edit page and the review page.
- **Files:** `app/page-data.ts`; `app/blocks/[id]/page.tsx`, `app/blocks/[id]/edit/page.tsx`, `app/blocks/[id]/review/[version]/page.tsx`, `app/threads/[id]/page.tsx`. `app/components/`: `page-shell`, `timeline`, `field-diff`, `edit-form`, `approve-dialog`, `lint-result`; `ArrowLeftIcon` in `icons`.
- **Tests:** `tests/history-view.test.ts` gains "history: an unknown block id throws a plain Error naming the block". The pages themselves are covered by the ux-reviewer and the browser walk-through (decision 16), not unit tests.

### Decided after the ux review (confirmed by the user on 2026-11-29)

- **Run check now (refines decision 6):** shown only on a **live** card in demo mode (`runCheck = demo && status === "live"`, R10). A stopped card (moment 7) and v1 before its first approval don't offer it: there it could only fail with "no live block".
- **Approve only when lint passes (refines the review page):** `loadReviewPage` returns `canApprove`: raw status `in_review` and no lint reasons at `now`. "Approve vN" shows only then. An in-review version with lint problems reads "Lint must pass before this can be approved." `approveVersion` still refuses on the server (R11).
- **Wednesday edit only while it is ahead (refines the edit page):** "Load Wednesday edit" shows only while the prepared edit's `version` is greater than the latest version in state. Once v2 exists it is gone, and `?load=wednesday` falls back to the latest made into v3. Before this, saving it after v2 failed with "Wrong version". *Amended by the page-level dev panel (2026-11-29, see below): the link is in the edit page's dev panel row, demo mode only.*
- **Plain words in History:** a reason shows a plain sentence, then the raw code in small text (`reasonText` in `app/components/format.ts`):
  - `quote_not_found`: "The quote is not in the message word for word."
  - `author_not_counted`: "The author is not one of the people who count for this block."
  - `value_not_allowed`: "The value is not one this item allows."
  - `confirm_requires_manager`: "Only the manager can confirm this."
  - `proof_missing`: "The message lacks the proof this value needs, and the item can't be claimed."
  - `would_downgrade`: "A claim can't replace a value that was already proven."
  - `confirmed_is_final`: "The item is already confirmed; confirmed is final."
  - `invalid_ai_output`: "The AI output failed the schema, so nothing was read."
  - An unknown code shows with its underscores as spaces.
- **Check status in History:** the check row reads `checkStatusText`: "ok: every source was read" or "partial: a source was blocked or an AI call failed; unread messages are tried again next check".
- **Lint messages:** backticked parts render as `<code>` (`codeParts`), so no literal backticks show (R9).
- **Small fixes:** the edit page says "status in review", not "in_review" (*amended by [ADR 0038](0038-edit-blocks-with-form-fields.md), 2026-11-29: the edit page no longer shows this text; the "Starting from vN" box is gone and the meta line names the versions*). The late chip has its own class, `metaChipLate`, instead of `text-late` layered over `text-ink-muted`. The "AI read" and "Code decided" boxes in the timeline are `<div>`s, not labelled `<section>` landmarks.
- **Tests:** `tests/page-data.test.ts` (R11 `canApprove`, R12 Wednesday edit), `tests/format.test.ts` (reason sentences, check status, R9 `codeParts`) and 4 Run check now tests in `tests/dashboard.test.ts`.

**Open for the check-in:** demo Part 1 step 3 ("v1 lint passes", as Leo) has no coordinator screen, because the review page is manager-only. Where Latest alerts sits at phone width (to check in the walk-through). The approve dialog's width at 375px. A "Back to history" link on the thread page.

### Milestone check-in (confirmed by the user on 2026-11-29)

The user confirmed every section above marked "confirmed by the user on 2026-11-29", with these outcomes for the open points:

- **Whitespace-only titles are rejected.** `BlockSchema`'s `title` has a refine: a title whose trim is empty fails, so `proposeVersion` refuses it on save. A title with text and surrounding spaces is kept unchanged. Tests: `tests/schemas.block.test.ts` ("rejects a title that is only whitespace").
- **Alert text keeps raw values** ("in_review → claimed"). The R37 texts are pinned by M5 tests; the mismatch with the cards' "in review" goes in the write-up.
- **Known gaps stay:** a list that is only reordered gives no diff entry, and a `paused` version never makes a card (nothing in this build sets `paused`).
- **Edit page starts from the next draft** (changes decision 3, as recorded under "the E and F pages").
- **Demo Part 1 step 3** ("v1 lint passes") is shown from Maya's review page; the roles stay as they are. The demo script (M9) says so.
- **Walk-through items:** Latest alerts at phone width (after the alerts redesign: the Notifications panel at phone width), the approve dialog at 375px and a "Back to history" link on the thread page are judged in the user's browser walk-through before the merge review.

### Block card redesign (confirmed by the user on 2026-11-29)

The user redesigned the dashboard Block card (`app/components/block-card.tsx`) in a manual UI review. The card now reads, top to bottom:

1. **Header.** The title, bigger (the `--text-card-title` token, [ADR 0036](0036-design-direction.md)), in title case by `titleCase` (`app/components/format.ts`). Title case is for display only; the stored title is unchanged. "Mobile apps test readiness" shows as "Mobile Apps Test Readiness", "Apps follow-up" as "Apps Follow-Up".
   - Small words (a, an, and, as, at, but, by, for, in, nor, of, on, or, per, the, to, via, vs) stay lower case unless first or last.
   - A word with a capital after its first letter (iOS, QA, T-101) stays as written.
   - Each part of a hyphenated word is capitalised ("Follow-Up").
   - Under the title, the subtitle "ID · VERSION · STATUS" in all caps with slight letter spacing, e.g. "H-001 · V1 · IN REVIEW".
   - The status chips (last checked or late, "No change for N days", the blocked and waiting badges) move from below the evidence to the **top right**, in line with the title and right-aligned. On small screens they wrap under the subtitle.
   - The Draft card gets the same title case and caps subtitle.
2. **Item pills** (unchanged).
3. **"What's changed"**, a native `<details>` toggle, **closed by default**. It works without JavaScript and from the keyboard. The chevron rotates, with no animation under reduced motion.
   - Closed, it shows one line: "What's changed · <item>: <from> → <to>" with the change's date at the far right (it wraps under on narrow screens), or "What's changed · No change recorded yet."
   - Open, it shows one row per item, the changed item first. Each row has the item label on the left and "Link to thread" at the top right. "Link to thread" is a plain `<a>` to the message in the thread viewer, with screen-reader text "for <item> (<message id>)". It shows only when there is a message.
   - Each row then has three lines, always:
     1. Status. For the changed item, a solid **CHANGED** badge plus "from → to". Otherwise the state ("claimed", "in review", "not recorded").
     2. Date. When the item got its current value (`CardItem.since`), or "No date yet".
     3. Proof. "✓ proof on record" (green) when the item has stored proof; "no proof · last proven: X" for a claim (R26); "no proof yet" otherwise.
   - **The quote and the author are no longer on the card.** The message is one click away through "Link to thread".
4. **Actions** (unchanged), after a dashed divider.

**View-model change** (`lib/dashboard.ts`): `CardItem.claimLink?: string`. Only a `claimed` item has it: the link of the latest observation that stored `claimed`, so the claimed row can link to the claim's message. At Tue 13:00 both items link to `/threads/T-101#M06`. It is not proof: `proof` stays undefined for claimed items.

**What this replaces.** These earlier bullets stay as history:
- Batch D "Card evidence": the separate line per item with stored proof, the curly-quoted quotes and the "Proof: M02" link text are gone. Each item now has one row inside "What's changed", and the link reads "Link to thread".
- Batch B "Item proof" and decision 15: the view-model still carries the quote, author, time and link, but the card shows only "proof on record" and the link.
- Batch D "No change recorded yet." stays, now after "What's changed · ".

**Known trade-off (the user chose it).** With "What's changed" closed, the card shows what changed and when, but not the quote. Morning question 2 ("what changed, and what's the proof?") is answered for the change at a glance, but the proof is one click away: open the toggle, or follow "Link to thread". This goes in the write-up.

**Process note.** These card changes were made during the user's live UI review, with tests deferred at the user's request. The tests for `claimLink` and `titleCase` were added after the code, before the commit. Tests: `tests/dashboard.test.ts` ("dashboard: a claimed item links to the message that made the claim …" and "… not claimed has no claim link") and the `titleCase` tests in `tests/format.test.ts`.

### Alerts redesign (confirmed by the user on 2026-11-29)

In the same manual UI review the user redesigned the alerts: the Latest alerts section and the toasts.

1. **Notifications panel** (`app/components/latest-alerts.tsx`, `AlertsMenu`). There is no Latest alerts section on the page any more.
   - A round **bell icon button** sits in the dashboard header, right of the simulated time. Its blue count badge (`bg-changed`) shows the unread alerts. Its accessible name is "Notifications", or "Notifications, N unread".
   - It opens a panel below the header, at the right, built on the native HTML **popover** (`popover="auto"`, `popoverTarget`). The button toggles it; Esc, a click outside and the ✕ close it. No positioning script.
   - The panel has a header ("Notifications" and an "N New" pill), a filter select ("All updates" / "Unread"), "Mark all as read" (disabled when nothing is unread) and the list, which scrolls past 60vh. Empty states: "No alerts yet." / "No unread alerts."
   - It still shows the newest 5 alerts the viewer may see (R38, `LATEST_ALERTS`). The bell is on the dashboard only.
   - "View all notifications" from the reference design was built and then removed. Each block's full alert list stays on its History page, reached from the card's History button.
2. **Each panel entry:**
   - A round type icon: value changed (history icon), claim (warning triangle), source blocked (lock), check missed (clock), done (circle check), expired (warning triangle).
   - The block title in title case, with "ID · VN" in caps at the top right (e.g. "H-001 · V1").
   - The content. A value change or a claim reads as three lines: "iPhone app: in review → claimed.", then "“quote” · author", then **Link to thread**. Any other alert shows its R37 text without the trailing "Block vN." (the version is already in the subtitle).
   - The alert's date, below the content.
   - A blue unread dot on the right, with "Unread" for screen readers.
3. **Read state** is a per-viewer convenience kept only in this browser.
   - It is stored in `localStorage` under `hawk:read-alerts:<viewerId>`, as the newest 100 alert keys (`at|blockId|type|text`; history alerts have no id).
   - It is read through `useSyncExternalStore`, so the server and hydration render show nothing unread, and the browser's state takes over right after.
   - Another browser, or cleared site data, shows everything unread again.
   - Hawk stores nothing about it, and the engine is unchanged.
4. **Toasts** (bottom right, `app/components/dev-actions.tsx`):
   - No coloured left border, no date and no block id: a title and the content only.
   - The title is the type label (e.g. "Source blocked"), coloured by type with `ALERT_TITLE_COLOR` in `app/components/format.ts`. Every colour passes 4.5:1 on white: value changed blue `text-changed`, claim amber `text-state-claimed`, source blocked `text-blocked`, check missed `text-late`, done `text-state-confirmed`, expired `text-ink-muted`.
   - A value change or a claim is two rows: "Android app: not recorded → link only." and **Link to thread**. The quote, the author, the time and the raw "Proof: /threads/…" text are gone. Any other alert shows its text without "Block vN.".
   - The History timeline keeps its coloured left bars (`ALERT_ACCENT`, now documented as the timeline's).
5. **View-model:**
   - `DashboardAlert` gains `title` (the card's block title) and `change?: AlertChange`: `item`, `label`, `from`, `to` (with `not_recorded` shown as "not recorded"), `quote`, `author`, `at`, `link`.
   - `change` is built by `alertChange(alert, block, history, people)` in `lib/dashboard.ts`, now exported. It finds the storing observation the alert points to (`observation_ref` and `item`) and the item's value before it. Only `value_changed` and `claim_without_proof` get one. Nothing is parsed back out of the R37 text.
   - `lib/dev.ts` `StepAlert` gains the same `change`, from the same function, so a toast and its panel entry agree.
   - "Link to thread" is now one shared component, `app/components/thread-link.tsx`, used by the card, the panel and the toasts.

**What this replaces.** These earlier bullets stay as history:
- Decision 11: "A 'Latest alerts' list near the top shows the newest 5." The newest 5 are now in the bell's panel in the header.
- Batch D "Toasts": the header "Type · block id · time" and the R37 text body. A toast now has a coloured type title and the change (or the text without "Block vN.").
- Batch D "Empty states", the line "Latest alerts: 'No alerts yet.'". The panel shows "No alerts yet." or, with the Unread filter, "No unread alerts."

**Trade-off (the user chose it).** Alerts are no longer on the page without a click. The bell's unread count is the at-a-glance signal. The four morning questions are not affected: the lists and cards answer them.

**Process note.** As with the card, the code came first during the live review, and the tests were added before the commit. Tests: `tests/dashboard.moments.test.ts` ("dashboard: Tue 13:00, every alert has the block title, and each change or claim alert has its change") and `tests/dev.test.ts` (the runUntil test now also pins each new alert's change: label, from, to, link).

### Review page redesign (confirmed by the user on 2026-11-29)

In the same manual UI review the user redesigned the review page, `/blocks/[id]/review/[version]`. **Why:** the manager is assumed to be non-technical, so a block shown as JSON is unreadable to them. The page now says the block in plain words, the JSON sits behind a toggle, and the decision comes last, after everything it decides on. The user also added **Reject** (R39, [ADR 0037](0037-reject-sends-a-version-back-to-draft.md)). There is no approval box at the top any more; the meta line under the title already says "H-001 · v1 · in review". Top to bottom:

1. **"What changes from vM to vN"**, only when there is an earlier version to compare. This is `FieldDiff` (`app/components/field-diff.tsx`) in plain words:
   - Field names as the sheet names them (`fieldWords`), e.g. `sources` is "Where Hawk looks".
   - List entries "+ added" / "− removed", with values in words (`valueWords`): sources as channel names, with "(Hawk can't read it)" or "(not found in the chat)"; people as names; alert types as words; dates, schedule and stuck days as words.
   - An item change (`items.<name>`) shows its stages Before and After, one line each, "stage · what it needs". An added item reads "Not tracked before: this adds it."; a removed one "No longer tracked: this removes it."
   - Any other field shows Before and After values in words.
   - No changes: "Nothing changed apart from the version number."
   - Wednesday's v2 reads "Doesn't count: + added a developer saying it works on their own device" and "Where Hawk looks: − removed #leads-private (Hawk can't read it)".
2. **The review sheet** (`BlockSheet`, `app/components/block-sheet.tsx`). Below the changes it is headed "The whole block as vN". With nothing to compare (v1) it has no visible heading and no note, only a screen-reader-only heading, "vN of this block". Each section is a two-column row (`SheetSection`): the title on the left, in the shared `sheetTitle` style (uppercase, `text-ink`, not muted), and the content on the right, with space between; on a phone the two stack. Sections, in order:
   - **The request:** the quoted request only.
   - **Done when:** the goal, then "→ iPhone app is confirmed and Android app is confirmed".
   - **What Hawk tracks: <items>:** items with identical stages share one table. Each stage, in the block's own order, with what it needs: "a message saying so"; "needs a link"; "needs a link and a login"; "only Maya Tan can confirm" (`author_in`; for a stage other than `confirmed`, "only X can set it"); for `claimed`, "“done” with no proof (flagged to you)".
   - **Doesn't count:** a bullet list, or "Nothing listed.".
   - **Where Hawk looks:** readable channel names, then a red ⚠ line for each thread Hawk can't read ("#leads-private: Hawk can't read this thread") or that isn't in the chat ("<id>: this thread isn't in the chat"), then "Whose messages count: Maya Tan, Raj Patel and Kim Lee". At v1 this shows the T-103 problem before approval; the Wednesday edit fixes it.
   - **Schedule:** "Checks Mon–Fri at 09:00, 13:00 and 17:00 (Singapore)", "“Stuck” after 2 days with no change", "Stops when done, or at the end of Fri 18 Dec 2026".
   - **Alerts:** "value changes · claims without proof · blocked sources · missed checks · done · expired".
   - **Who sees it:** names.
   - **Technical details (JSON):** a closed toggle with the raw JSON, for the coordinator (`TechnicalDetails`). A version that doesn't parse as a block (e.g. H-002's draft) shows "This version can't be read as a block, so only its JSON is shown." with the JSON open.
3. **"Checks"**, a card with the lint result ("Lint: no problems" or "Lint: N problems" with each reason). It uses the same `SheetSection` row and `sheetTitle` style as the sheet.
4. **The action row**, at the bottom right:
   - Approvable (`canApprove`: in review and lint clean): **Reject** (secondary) and **Approve** (primary). Neither has an icon or a version number.
   - In review but lint fails (`canReject` only): "Lint must pass before this can be approved." and **Reject**.
   - Any other status: "This version is <status>. Only a version in review can be approved."
   - *Amended by the fixed-height layout (2026-11-29, [ADR 0036](0036-design-direction.md)): from `sm` up the row sits below the one scrolling region, so it is always visible. Since the ux review of the redesign (2026-11-29) this is from `tall` up: wide and tall enough.*
5. **Plain-words helpers:** `app/components/block-words.ts`, all pure: `personName`, `andList`, `sourceWords`, `stageNeeds`, `daysWords` (a run of 3 or more consecutive days reads "Mon–Fri"), `scheduleWords`, `dateWords` (a Singapore calendar date, ADR 0010), `alertWords`, `doneWhenWords`, `FIELD_WORDS`, `fieldWords`, `valueWords`.
6. **Data:** `loadReviewPage` (`app/page-data.ts`) also returns `block` (the parsed version, or null), `threads` (the chat's threads, from `loadChat(seedDir)`) and `canReject` (raw status `in_review`; lint does not matter, R39).
7. **Approve modal** (`app/components/approve-dialog.tsx`):
   - Title "Are you sure you want to approve this?", the same for every version.
   - A one-line description: "v1 of “Mobile Apps Test Readiness” goes live." or "v2 of “Mobile Apps Test Readiness” goes live and v1 will stop." The block title is in title case; the "vM will stop" wording is kept. It is linked with `aria-describedby`.
   - A ✕ close button at the top right, and a footer with **Cancel** and **Confirm** ("Approving…" while pending).
   - Width `min(28rem, 100vw − 2rem)`. This settles the walk-through item "the approve dialog at 375px".
   - The button that opens it reads **Approve**. A refusal still closes it and shows "Not approved: …" beside the button.
   - New props `blockTitle` and `before` (the buttons left of Approve in the same row, i.e. Reject).
8. **Reject modal** (`app/components/reject-dialog.tsx`, R39, [ADR 0037](0037-reject-sends-a-version-back-to-draft.md)), the same native `<dialog>` and width:
   - Title "Send this back to the coordinator?", with no description line, and the ✕ close button.
   - A required **Reason** textarea: at most 280 characters, placeholder "What should the coordinator change?", hint "The coordinator sees this on the block."
   - A footer with **Cancel** and **Reject** ("Sending back…" while pending). It posts `rejectAction`.
   - A refusal keeps the modal open, with the typed text, and shows "Not sent back: <error>" inside it (`role="alert"`). Success redirects to `/`.
9. **Block card:** the manager's button now reads **Review**. The "vN waiting for approval" badge still names the version.

**What this replaces.** These earlier bullets stay as history:
- Decision 4: "v1 has no earlier version, so its page shows the JSON and 'Lint: no problems' instead of a diff". v1's page now shows the review sheet and the Checks card; the JSON is behind "Technical details (JSON)".
- Decision 5, "Everything else is a page": Reject has a second confirm modal.
- The E and F pages, "With nothing to compare (v1) it shows the whole JSON and 'There is no earlier version to compare with, so here is the whole block.'". v1 now shows the review sheet with no visible heading and no note.
- The E and F pages and "Approve only when lint passes": the button label "Approve vN" is now "Approve", and it sits in the action row at the bottom right, not at the top.
- The E and F pages, "No field changes apart from version and status." It now reads "Nothing changed apart from the version number."
- The E and F pages, "Diff rendering": `items.<name>` no longer shows Before and After JSON ("No such item: this adds it." / "… removes it."). It shows the stages in words, and other values are in words too.
- Decision 5 and batch A "Confirm text": the modal question "Approve v2? v1 will stop." (and "Approve v1? It will go live."). The title is now the same for every version, and the "vM will stop" wording moved into the description.
- The card's manager button, "Review and approve vN" in spec §11, is now "Review".

**Process note.** As before, the code came first during the live review, and the tests were added before the commit. Tests: `tests/block-words.test.ts` (new: names, lists, sources, stages, days, schedule, dates, done when, field and value words) and `tests/page-data.test.ts` ("review: v1 comes with its parsed block and the chat's threads (T-103 forbidden)" and "review: a version that does not parse as a block (H-002's draft) has no block, so only its JSON shows"). Reject has its own `R39:` tests ([ADR 0037](0037-reject-sends-a-version-back-to-draft.md)). The page itself is covered by the walk-through (decision 16).

### History page redesign (confirmed by the user on 2026-11-29)

In the same manual UI review the user redesigned the History page timeline, `/blocks/[id]` (`lib/history-view.ts`, `app/components/timeline.tsx`).

1. **Newest first.** `buildHistoryView` returns entries by time, newest first.
   - At one instant the order is missed, alert, observation, check. This is the exact reverse of the old oldest-first order. `KIND_RANK` still ranks check < observation < alert < missed, the order things happen; the sort reverses it.
   - Within one kind at one instant, the later history entry comes first.
   - So at Mon 09:00 the `source_blocked` alert sits above the check that raised it. Observations still sit at their message time, so the Mon 13:00 check and its alert sit above M02 (Mon 10:02), the message that check read.
2. **Time column at the top.** Each row's time and version chip (e.g. "Mon 16 Nov 10:02 · v1") sit at the top left of the entry, not centred on it.
3. **Alert rows** keep their coloured left bar (`ALERT_ACCENT`) and read as three lines:
   1. The alert type as the title, e.g. "Value changed" (`ALERT_TYPE_LABELS`), with no "Alert ·" prefix.
   2. For a `value_changed` or `claim_without_proof` alert whose observation is found: "iPhone app: not recorded → **in review**.", with values in `stateLabel` words, as on the Notifications panel.
   3. **Link to thread** (`ThreadLink`) to the message.
   - Any other alert (source blocked, check missed, done, expired) shows its R37 text without the trailing "Block vN." (the version chip shows it), and no link.
   - The R37 `text` stored in history is unchanged; only the display drops the suffix.
4. **Check ran rows** read as three lines:
   1. "Check ran" as the title.
   2. The status sentence (`checkStatusText`), e.g. "partial: a source was blocked or an AI call failed; unread messages are tried again next check".
   3. The blocked-source pills, e.g. "Source T-103 blocked".
5. **View-model:** alert entries gain `change?: AlertChange`. It comes from `alertChange(alert, block, history, people)` in `lib/dashboard.ts`, the same data as the Notifications panel and the toasts, built for the version the page shows (the card version, else the highest parsed one). A `source_blocked` alert has no `change` key.

**What this replaces.** These earlier bullets stay as history:
- Batches E and F logic, "Timeline: oldest first by instant. Ties go check, observation, alert, missed, then history order." It is now newest first: missed, alert, observation, check, and the later history entry first.
- The alert row "Alert · <type>" with the full R37 text. It is now the type as the title, then the change (or the text without "Block vN.") and "Link to thread".
- The check row "Check ran · <status>" on one line. It is now "Check ran", the status sentence and the blocked-source pills, each on its own line.

**Tests:** `tests/history-view.test.ts`: the 9 tests that pinned oldest first now pin newest first (e.g. "history: within one instant the order is missed, alert, observation, check, whatever the stored order"), plus "history: the newest-first list is exactly the oldest-first order reversed", "history: within one kind at one instant, the later history entry comes first", "history: at the end of the week the newest entry is first, the oldest last, and times never go up", "R37: the M02 value_changed alert carries the change: iPhone app, not recorded to in_review, with M02's link", "R37: each M06 claim_without_proof alert carries a change to claimed, from the item's previous value", "R37: every alert's change is what alertChange gives for the shown block, and only message alerts have one", "R36: the source_blocked alert has no change key at all", "history: an alert whose observation is not in the history has no change key" and "R38: a viewer outside visible_to gets no alert entries all week, so no alert change leaks". The page itself is covered by the walk-through (decision 16).

### Thread viewer redesign (confirmed by the user on 2026-11-29)

In the same manual UI review the user redesigned each message row of the thread viewer, `/threads/[id]` (`app/threads/[id]/page.tsx`).

1. **Left:** a round avatar placeholder, then the author and the message.
   - The avatar is a grey circle (`bg-well` with `border-line`) holding the `UserIcon`. It is decorative (`aria-hidden`).
   - Beside it, the author's name in bold, with the message text under it.
2. **Top right:** the message id and date on one line, e.g. "M02 · Mon 16 Nov 10:02". Both are the same quiet meta text (`text-meta text-ink-muted`); the id is no longer bold ink.
3. **Linked message** (CSS `:target`, still no JavaScript):
   - A small blue dot (`bg-accent-blue`) just right of the author's name.
   - The faint `bg-page` row tint, which is kept.
   - Screen readers still get "(linked message)" after the name. It is `sr-only` and shown only on the target.
4. **Unchanged:** messages up to `now`, the forbidden and not-found states, and `#M02` scrolling the linked message into view inside the scrolling list (fixed-height layout, [ADR 0036](0036-design-direction.md)).

**What this replaces.** These earlier bullets stay as history:
- The E and F pages, "Thread viewer": the linked message's "left accent border plus the text '· Linked message'". The 4px blue left border is gone, and so is the visible "· Linked message" text. The target now gets the blue dot and the row tint; only screen readers hear "(linked message)".
- The one meta line above each message's text, "M02 · Kim Lee · Mon 16 Nov 10:02 · Linked message". The author now sits above the text beside the avatar, and the id and date sit at the top right.

**Process note.** As before, the code came first during the live review. This is a layout change only: `buildThreadView` and its tests are unchanged. The page itself is covered by the walk-through (decision 16).

### Page-level dev panel (confirmed by the user on 2026-11-29)

Part of the edit page redesign ([ADR 0038](0038-edit-blocks-with-form-fields.md), which records the form itself). The dev panel shows only on pages that use it, with only that page's tools:

1. **Dashboard:** Run next check, Skip next check, Run until…, Reset (unchanged).
2. **Edit page:** a dev panel row in the header, shown in demo mode to the coordinator when the block has a prepared edit that is still ahead of state. It holds **Load Wednesday edit**, or **Start from vN instead** once it is loaded (e.g. "Start from v1 instead"). Both are plain links, as before. Both were removed from the page body.
3. **History, review and thread pages:** no dev panel.
4. **Demo only:** `?load=wednesday` is honoured only in demo mode (`isDemo`), because the Wednesday edit is demo scaffolding (spec §13). Outside demo mode the edit page starts from the latest version made into the next draft.
5. **Mechanism:** `PageShell` (`app/components/page-shell.tsx`) gains an optional `devPanel` prop. When it is set, the header gets a second row, `DevPanelRow`, starting with `DevPanelLabel` ("Dev panel"). Without it, there is no row.

**What this replaces.** These earlier bullets stay as history:
- Decision 3 and the E and F pages: "Load Wednesday edit" and "Start from vN instead" as links on the edit page itself, shown in any mode.
- The E and F pages, "Page frame": every page but the dashboard had no dev panel.

**Process note.** As with the other redesigns, the code came first during the live review. The edit page itself is covered by the walk-through (decision 16).

### Dashboard lists redesign (confirmed by the user on 2026-11-29)

In the same manual UI review the user redesigned the problem list on the coordinator's Drafts card (`app/components/draft-card.tsx`), the R9 display for moment 1.

1. **Messages only.** Each problem shows only its lint message. The rule pill ("R1") and the field path (`expires_on`) are gone from this card.
2. **Grouped by review sheet section.** Each message sits under the section its field belongs to, using the sheet's own section list (`SHEET_SECTIONS` and `sectionOfField` in `app/components/block-words.ts`):
   - `goal` and `done_when.*` → "Done when"; `items.*` → "What Hawk tracks"; `sources*` and `people_who_count` → "Where Hawk looks"; `check_times`, `stuck_after_days`, `stop_when` and `expires_on` → "Schedule"; and so on for Title, The request, Doesn't count, Alerts and Who sees it.
   - A field no section shows (e.g. `version`) goes under "Other".
   - Sections come in the review sheet's order, any other section after them. Within a section, reasons keep lint's order (`groupBySection`, pure).
3. **Layout.** The review sheet's two-column `SheetSection` rows: the section title on the left, uppercase, and its problems on the right. `SheetSection` now also takes `as="h4"`, so these titles sit under the card's `h3`.
4. **Each problem reads like a form's failed requirement:** a red ✕ and red text (`text-blocked`), like the user's reference.
5. **H-002** (moment 1) shows four sections: Done when (the vague goal; the done rule names "website"), What Hawk tracks (item "apps" has 1 value), Where Hawk looks (5 sources; "mobile release" isn't a thread ID) and Schedule (`expires_on` missing, twice).
6. **Messages unchanged.** The text is lint's own message. Some still name a field in code style (`expires_on`, `sources`, `items`); rewording lint's messages was out of scope.
7. **Only the Drafts card changed.** The edit page and review page Checks cards still show rule, field and message: they use `LintReasonList` as before, and the Drafts card passes `messagesOnly`.
8. **Demo note.** H-002 stays a draft in the demo: moment 1 shows it caught by lint. It can be corrected through the form (a corrected H-002 lints clean and parses), but once approved it is a second live block the demo story and walk-through don't expect, so Reset after (spec §13 Part 1 step 2).

**What this replaces.** These earlier bullets stay as history:
- The E and F pages, "Shared lint list": the Drafts card no longer shows each reason with its rule pill and field path. It shows the messages only, grouped by sheet section.
- The flat list of reasons on the Drafts card, in lint's order. It is now one row per section, in the sheet's order.

**Process note.** As with the other redesigns, the code came first during the live review. Tests: `tests/block-words.test.ts`, the `dashboard:` tests for `sectionOfField` and `groupBySection` (e.g. "dashboard: lint field %s belongs to the review sheet section %s", "dashboard: H-002's seven problems group into Done when, What Hawk tracks, Where Hawk looks and Schedule, in sheet order", "dashboard: within a section reasons keep lint's order, and an unknown section goes last", "dashboard: no reasons give no groups"). The card itself is covered by the walk-through (decision 16).

### UX review of the redesigned UI (confirmed by the user on 2026-11-29)

The ux-reviewer was run again on the redesigned pages. Its verdict was "changes needed", with one must-fix: the fixed-height layout switched on by width alone, so at 200% zoom or in a short window the one scrolling region shrank to a sliver. That fix is recorded in [ADR 0036](0036-design-direction.md) ("Changed after the ux review"). The user chose these other fixes:

1. **Edit page heading order.** A screen-reader-only `<h2>Block fields</h2>` labels the form's section, so headings go H1 → H2 → H3. Before, the form's H3 section titles came before the H2 "Checks".
2. **Draft card meta** reads "H-002 · V1 · DRAFT · 7 LINT PROBLEMS" (caps by CSS; was "H-002 V1 · …"). It now matches the block card's "H-001 · V1".
3. **Page titles in title case**, like the cards (`titleCase`, display only). This settles whether page titles follow the cards. The review page reads "Review: Mobile Apps Test Readiness", the edit page "Edit: Mobile Apps Test Readiness" and the History page "Mobile Apps Test Readiness". Thread page titles are channel names and are unchanged.
4. **Item names keep their case** in the uppercase review sheet title: "WHAT HAWK TRACKS: iPhone app and Android app", not "IPHONE APP". The names sit in a `normal-case` span, so `SheetSection`'s `title` now takes a `ReactNode`, not only a string.

**Not fixed (left by the user's choice; candidates for later).** The M9 write-up can name these as known limits:

- **"What's changed" shows one change.** When one message changes two items (M06 at Tue 13:00 claims both apps), the card's closed line names only one of them.
- **"no proof" is only inside the toggle.** A claimed item's "no proof · last proven: X" shows only when "What's changed" is open.
- **The linked message in a thread** is marked only by a small dot and a faint row tint, which are lost in forced-colours mode. Screen readers still hear "(linked message)".
- **Smaller items:**
  - every page has the same browser tab title;
  - the bell badge's font size;
  - the toast landmark is always in the page, even with no toasts;
  - at 375px the Notifications panel covers the header;
  - on the dashboard, `<main>` sits inside a region.

**Process note.** These are UI fixes only; no view-model or engine code changed, and no test was added. The pages are covered by the walk-through (decision 16).

## Alternatives considered

- **`request` as the card title:** it is the manager's exact words, stored once and never edited (R12), so the coordinator could not give the card a short label of their own.
- **An AI-written title:** the AI only reads messages (hard rule 1), and blocks are hand-written in this build (§5). "AI suggests a title, a human approves it" goes in "what I'd build next".
- **Modals for edit and review:** a JSON textarea and a diff need room, and a page has its own URL for the demo. The one modal guards the one action that can't be undone in the demo.
- **Alerts only on the history page:** the watcher would not see an alert without opening history, so alerts would have no place on the first screen.
- **Route Handlers only:** every button would need client-side fetch code. Server Actions keep the buttons as forms; the spec's API stays as a thin layer over the same functions.
- **Dry-run preview on the review page:** not in the brief's build list or the seven moments, and the deadline is Sun 2026-11-29.

## Consequences

- Spec: §2 (thread viewer in scope; Drafts), §3 (cookie, default Maya), §5 (diagram), §6 (`HAWK_STATE_DIR`, `HAWK_SEED_DIR`, exact `HAWK_DEMO`), §7 (`title`; M8 modules), §10 (Run until, shared `lib/dev.ts`, toasts, time format), §11 (sections, card, alerts, pages, routes, thread viewer, time format, Drafts card lint problems), §13 (Part 1 step 2: H-002 stays a draft), §16 (draft blocks resolved; dry run cut).
- Seed and schema change in batch T: `BlockSchema` gains `title`; every seed block and the v2 file gain one; test fixtures need one. `npm run verify` must still pass 17/17.
- `readBlocks` gives `null` for H-002 (it fails `BlockSchema`), so the Drafts section needs the raw file to lint.
- README (M9) says the switcher stands in for login.
- `.env.example` should list `HAWK_STATE_DIR` and `HAWK_SEED_DIR` (batch C).
- Tests: `tests/dashboard.test.ts`, `tests/dashboard.moments.test.ts`, `tests/dev.test.ts`, `tests/dev.api.test.ts`, `tests/actions.test.ts`, `tests/history-view.test.ts`, `tests/diff.test.ts`, `tests/page-data.test.ts`, `tests/format.test.ts`, `tests/block-words.test.ts`, plus title tests in `tests/schemas.block.test.ts` and the seed tests.
