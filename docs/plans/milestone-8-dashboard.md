# Milestone 8: Dashboard, roles, edit/approve, dev panel and history, plan

Status: **done 2026-11-29** (approved 2026-11-28). The UI review rounds after the check-in are on `feat/m8-ui-review`, merged separately.
Date: 2026-11-28
Branch: `feat/m8-dashboard`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 8
Deadline context: submit by end of Sun 2026-11-29; demo Wed 2026-12-02

## Goal

- **Outcome:** all seven demo moments can be run by clicking through the UI at `http://localhost:3000`: one shared dashboard (three stacked lists of cards titled by a new block `title` field, a "Latest alerts" list, alert toasts in the bottom-right, a "Viewing as" switcher and a demo-only dev panel), a history page, a thread viewer for proof links, a coordinator edit page and a manager review-and-approve page (with a confirm modal).
- **Serves:** spec §14 row 8 ("All 7 demo moments runnable from the UI"); demo moments 1–7; Build item 7 (dashboard); demo Parts 1 and 2.
- **Out of scope:** the real AI reader (M7); README, write-up and rehearsal (M9); dry-run preview (cut, named in the write-up's "what I'd build next"); "New watcher" (stretch); real auth (the switcher stands in, README says so); dark mode.

## 1. Rules in scope

M8 shows the engine's results and gates the buttons. It planned no new engine rules; one was added during the user's UI review: R39, Reject sends a version back to draft (review page redesign; confirmed by the user on 2026-11-29; ADR 0037). Rule-ID tests cover what the screen must get right; screen-only tests use area tags (`dashboard:`, `dev:`, `diff:`, ADR 0016).

| Rule / spec | Summary (with this milestone's decisions) | Test file | Module |
|---|---|---|---|
| §11 lists | *Needs attention* = any source blocked, any item `claimed`, late (R33), stuck (R35) or a version waiting for approval; *Watching* = live and none of these; *Stopped* = status `stopped`; *Drafts* = `draft` versions, coordinator only | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| §7 Block `title` | New required field, 1–60 characters, written by the coordinator and approved with the block; seed H-001 v1 and v2 "Mobile apps test readiness", H-002 "Apps follow-up" (still seven lint reasons) | `tests/schemas.block.test.ts`, `tests/seed.*.test.ts` | `lib/schemas/block.ts`, `data/seed/` |
| §11 card | Id, title (`title`), version, status, item pills, what changed (old → new), proof (quote, author name, time, link), `claimed` → "no proof" + last proven value, last checked, stuck label, badges | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R33 | Last checked is red when `isLate(check_times, since, now)` (since = last check, else `approved_at`) | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R34 | `not_recorded` shows as "not recorded"; nothing untracked is invented (no proof → no proof line) | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R35 | "No change for N days" with N = `quietDays`, shown when `isStuck` | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R38 | Alerts shown only to viewers in the block's `visible_to` | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R11 | Approve is offered to the manager only; the server action passes the viewer to `approveVersion`, which refuses anyone else | `tests/dashboard.test.ts`, `tests/actions.test.ts` | `lib/dashboard.ts`, `lib/actions.ts` |
| R12 | Edit is offered to the coordinator only; saving calls `proposeVersion` (lint shown, not required) | `tests/dashboard.test.ts`, `tests/actions.test.ts` | `lib/dashboard.ts`, `lib/actions.ts` |
| R13 | "vN waiting for approval" badge while the old version keeps running | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| R39 (added in the UI review, ADR 0037) | The manager can send a version in review back to draft with a required reason (1–280 characters); lint not needed; nothing else changes; the coordinator sees the reason on the Drafts card and edit page | `tests/versions.test.ts`, `tests/schemas.block.test.ts`, `tests/actions.test.ts`, `tests/dashboard.test.ts`, `tests/page-data.test.ts`, `tests/diff.test.ts` | `lib/versions.ts`, `lib/schemas/block.ts`, `lib/actions.ts`, `lib/dashboard.ts`, `lib/diff.ts`, `app/page-data.ts` |
| R9 | The H-002 draft shows all its lint reasons (moment 1) | `tests/dashboard.test.ts` | `lib/dashboard.ts` |
| §10 dev panel | Run next check (clock → next slot, run), Skip (next slot + 30 min, no run), Run until (each slot up to a chosen time), Reset; `/api/dev/*` 404 unless `HAWK_DEMO=true` | `tests/dev.test.ts` | `lib/dev.ts`, `app/api/dev/*` |
| Moments 1–7 | The dashboard view at each demo moment, from a replay of the week in a temp dir | `tests/dashboard.moments.test.ts` | `lib/dashboard.ts`, `lib/dev.ts` |
| Diff | v1 vs v2 as a field-by-field list | `tests/diff.test.ts` | `lib/diff.ts` |

## 2. Decisions

From the brief (confirmed by the user on 2026-11-28, "I agree with your plan"):

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | H-002 draft on the dashboard | A *Drafts* section, coordinator only, with its lint reasons | 0035 |
| 2 | Where the role is kept | A `hawk_viewer` cookie (`u_maya` / `u_leo`), set by the switcher, read on the server | 0035 |
| 3 | Edit form | A JSON textarea prefilled with the latest version, plus "Load Wednesday edit" (`data/seed/versions/H-001.v2.json`). Replaced in the UI review by form fields that mirror the review sheet, with "Load Wednesday edit" in the edit page's dev panel row (confirmed by the user on 2026-11-29) | 0035, 0038 |
| 4 | Diff view | Field-by-field list of changed fields (added / removed entries for arrays); no diff library | 0035 |
| 5 | Card "Run check now" | Same action as the dev panel's "Run next check" | 0035 |
| 6 | Run until… | Built last in the dev-panel batch; a select of upcoming slots | 0035 |
| 7 | Dry run | Cut; named in the write-up | 0035 |
| 8 | Visual direction | From the user's references (below), not left as placeholders | 0036 |
| 9 | Raw AI output beside code checks | On the history page: each observation shows the AI's item, value and quote next to code's verdict and reason | 0035 |
| 10 | UI testing | No new dependency: Vitest on the view-model and server logic; ux-reviewer; browser walk-through of all seven moments | 0035 |

Design direction (confirmed by the user on 2026-11-28; ADR 0036):
- **Layout:** three full-width sections stacked top to bottom (*Needs attention*, *Watching*, *Stopped*, then *Drafts* for Leo), each a soft grey well with a coloured dot, name and count, and a one-line empty state. No sidebar, no columns, no drag.
- **Look:** Karniva's density and structure (white cards in grey wells, outlined meta chips, dashed dividers, red late text) with the SaaS board's palette (`#1C1C1F` `#E2E2E2` `#EEEEEE` `#F9F9F9`; blue `#418CFF`, violet `#5432EE`, teal `#69D7D8`, magenta `#EA5DEE`) and its black primary button. Reference images stay outside the repo.
- **State colours** (fill / text, contrast checked ≥ 4.5:1): `not_recorded` `#EEEEEE`/`#55555A` 6.4 · `in_review` `#E3EEFF`/`#1F5FD1` 5.0 · `link_only` `#DDF5F5`/`#136F70` 5.2 · `access_ready` `#E9E4FD`/`#4322C9` 7.4 · `claimed` (added amber) `#FFF1D6`/`#8A5300` 5.7 · `confirmed` (added green) `#DDF5E4`/`#1D7A3E` 4.7 · late `#D92D20` on white 4.8 · blocked `#FDE4E2`/`#B42318` 5.4 · ink `#1C1C1F` on `#F9F9F9` 16.2 · muted `#6B6B70` 5.3 / 4.6. Reference accents are used as dots and fills only (as text they fail: blue 3.3, teal 1.7, magenta 2.9). Magenta marks the "vN waiting for approval" badge.
- **Radius:** about 12px on cards and wells; pills fully round.
- **Font:** Inter via `next/font/google` (part of Next; downloaded once at build time and served by the app, so no runtime call to Google; the Docker build already has network for `npm ci`).
- **Icons:** Lucide (ISC), only the SVGs used, copied into `app/components/icons.tsx` with the ISC notice. Untitled UI was the user's first choice; its licence forbids publishing the icons in repos or public code, so the user chose Lucide.

Decided in planning (confirmed by the user on 2026-11-28):

| # | Question | Answer | ADR |
|---|---|---|---|
| 11 | Card title (the Block had no title) | **A new required `title` field** (1–60 characters) in `BlockSchema`, written by the coordinator next to `goal` and approved by the manager with the rest of the block. The AI does not write it: the AI only reads messages (hard rule 1), and blocks are hand-written in this build (§5). "AI suggests a title, a human approves it" goes in the write-up's "what I'd build next". Seed titles: H-001 v1 and v2 "Mobile apps test readiness", H-002 "Apps follow-up". Lint rules R1–R8 are unchanged; a missing title fails `BlockSchema`, so the approval gate refuses it | 0035 |
| 12 | What alerts are and where they show | An alert is the message Hawk would send the watcher (R36–R37 text). **Toasts in the bottom-right** for the alerts the action you just clicked created (one per alert, dismissable), **plus a "Latest alerts" list** near the top with the newest 5 the viewer may see (R38). The full list is on the history page | 0035 |
| 13 | Page or modal | **Pages** for history, thread viewer, edit and review; **one confirm modal** on Approve ("Approve v2? v1 will stop."), a native `<dialog>` | 0035 |
| 14 | Proof links (`/threads/T-101#M02`) | **A thread viewer page, `/threads/[id]`**: messages up to the simulated `now`, the linked message highlighted; a forbidden thread (T-103) shows "Hawk can't read this thread" and no messages | 0035 |
| 15 | Routes | `/` dashboard · `/blocks/[id]` history · `/blocks/[id]/edit` (coordinator) · `/blocks/[id]/review/[version]` (manager) · `/threads/[id]` | 0035 |
| 16 | How buttons change state | **Server Actions** calling `lib/actions.ts` and `lib/dev.ts`; the spec's `POST /api/dev/step` and `/api/dev/reset` are thin Route Handlers over the same `lib/dev.ts` | 0035 |
| 17 | Default viewer when no cookie | **Maya (manager)** | 0035 |
| 18 | "What changed" and "last proven value" | **From history observations**: what changed = the latest observation that changed the item's stored value (old → new, its quote, author, time, link); last proven value for `claimed` = the item's latest stored value that wasn't `claimed`, or "not recorded" | 0035 |
| 19 | Approving v1 at Mon 08:00 (demo Part 1 step 4) | **The same review page**: v1 has no earlier version, so it shows the JSON and "Lint: no problems" instead of a diff | 0035 |

Spec gaps found: no title field (11); alerts have no place in §11 (12); the thread viewer is in §7's layout but not in §11 (14); the dev panel's "Run until…" input is unspecified (6).

Spec updates (documentation agent): §7 (Block `title`; seed titles), §3 (cookie switcher, default Maya), §10 dev panel (Run until input; Skip = next slot + 30 min; actions and API share `lib/dev.ts`), §11 (stacked lists, Drafts, alerts list and toasts, card title, what changed / last proven, pages and the approve modal, routes, thread viewer, review page for v1), §16 (draft blocks resolved; dry run cut). ADR 0035 (dashboard, roles, routes, actions) and ADR 0036 (design direction). M6 plan status gains "merged to `main` with `--no-ff`".

## 3. Files

| Path | Purpose |
|---|---|
| `lib/dashboard.ts` | Pure view-model: `buildDashboard({ blocks, histories, people, now, viewerId, demo })` → header, alerts, lists, cards, per-role actions |
| `lib/history-view.ts` | Pure history timeline and thread view: `buildHistoryView`, `buildThreadView` |
| `lib/diff.ts` | Pure field diff between two block versions |
| `lib/schemas/block.ts`, `data/seed/blocks/*.json`, `data/seed/versions/H-001.v2.json` | `title` field and seed titles |
| `lib/dev.ts` | Dev panel steps on a state dir: `runNext`, `skipNext`, `runUntil`, `reset` (time from the clock file, never real time); each returns the new alerts the viewer may see (R38), for the toasts |
| `lib/actions.ts` | Plain functions the Server Actions call: `saveEdit`, `approve`, viewer lookup; role checks before calling `proposeVersion` / `approveVersion` |
| `app/page.tsx`, `app/layout.tsx`, `app/globals.css` | Dashboard, Inter, tokens |
| `app/components/*` | Card, pill, badge, section, alerts list, toasts, approve confirm dialog, dev panel, viewer switcher, `icons.tsx` (Lucide, ISC notice) |
| `app/actions.ts` | `"use server"` actions: set viewer, dev steps, save edit, approve |
| `app/api/dev/step/route.ts`, `app/api/dev/reset/route.ts` | Spec §10 API, 404 unless `HAWK_DEMO=true` |
| `app/blocks/[id]/page.tsx` | History timeline |
| `app/blocks/[id]/edit/page.tsx`, `app/blocks/[id]/review/[version]/page.tsx` | Edit (coordinator), review and approve (manager) |
| `app/threads/[id]/page.tsx` | Thread viewer |
| `tests/dashboard.test.ts`, `tests/dashboard.moments.test.ts`, `tests/dev.test.ts`, `tests/actions.test.ts`, `tests/history-view.test.ts`, `tests/diff.test.ts` | Tests |
| `.claude/skills/design-system/SKILL.md` | Direction filled in (palette, font, radius, icons) |
| `docs/adr/0035-dashboard-roles-and-routes.md`, `docs/adr/0036-design-direction.md` | New ADRs |
| `docs/adr/0037-reject-sends-a-version-back-to-draft.md`, `app/components/reject-dialog.tsx` | Added in the UI review: R39 and the Reject modal |
| `docs/adr/0038-edit-blocks-with-form-fields.md`, `app/components/block-form.ts`, `tests/block-form.test.ts` | Added in the UI review: the edit page as form fields (`fromDraft` / `toDraft`) |

Dependencies: **no npm packages.** Inter comes through `next/font/google` (part of `next`); Lucide icons are copied SVGs under ISC. Both approved by the user on 2026-11-28.

Next 16 note (AGENTS.md): the code-writer reads `node_modules/next/dist/docs/` before writing app code: `01-app/01-getting-started/07-mutating-data.md` (Server Actions), `13-fonts.md`, and `03-api-reference/04-functions/cookies.md` (`cookies()` is async).

## 4. Steps (TDD), grouped into commit batches

Each step: test-writer → test-runner (red, right reason) → code-writer → test-runner (green: `npm test`, `typecheck`, `lint`, `verify`) → documentation if needed. One commit per batch, with that batch's docs. Tests for the next batch are written while the current batch's code is built.

| Batch / commit | Step | Red: failing tests | Green |
|---|---|---|---|
| **A** `docs: add milestone 8 plan, dashboard and design decisions` | 0 | — | This plan; ADR 0035, 0036; spec §3, §7, §10, §11, §16; M6 status line |
| **T** `feat(blocks): add a title to every block` | 0.5 | `schema:` `BlockSchema` requires `title` (1–60 chars; missing, empty and 61 chars rejected); `seed:` H-001 v1 and v2 titled "Mobile apps test readiness", H-002 "Apps follow-up" and still exactly seven lint reasons; existing block fixtures in tests gain a title; `npm run verify` still 17/17 | `lib/schemas/block.ts`, seed files |
| **B** `feat(dashboard): build the dashboard view-model` | 1 | `dashboard:` list membership for each §11 condition; card title from `title`; `R33:` late → red flag; `R34:` "not recorded"; `R35:` stuck label with N; `R13:` waiting badge; `R38:` alerts filtered by `visible_to`; `R11:`/`R12:` actions per role; `R9:` H-002 draft with seven reasons, coordinator only; card title, what changed, proof, `claimed` → "no proof" + last proven | `lib/dashboard.ts` |
| | 2 | `dashboard:` moments 2–7 from a temp-dir replay (Mon 09:00 blocked badge + one alert; Mon 17:00 M03 duplicate, no new alert; Tue 13:00 both `claimed` with "no proof"; Wed 09:00 v2 waiting while v1 runs, Wed 17:00 v2 live; Thu 13:00 skipped → late; Mon 23 13:00 in *Stopped*) | `lib/dashboard.ts` |
| **C** `feat(dev): dev panel steps, actions and API` | 3 | `dev:` run next moves the clock to the next slot and runs; skip moves to next slot + 30 min without running; run until stops at the chosen slot; reset restores seed and clock; `R38:` each step returns only the new alerts the viewer may see (for toasts; Mon 09:00 → one `source_blocked`); API 404 without `HAWK_DEMO`; `R11:`/`R12:` `approve` and `saveEdit` refuse the wrong role, pass lint reasons back, never write on refusal | `lib/dev.ts`, `lib/actions.ts`, `app/api/dev/*` |
| **D** `feat(ui): dashboard page, design tokens and dev panel` | 4 | (view-model already tested) | `globals.css` tokens, Inter, icons, layout, header, switcher, latest alerts, toasts (bottom-right), sections, cards, dev panel, `app/actions.ts`; design-system skill |
| **E** `feat(ui): history page and thread viewer` | 5 | `history:` history timeline view-model (checks, observations with AI value beside verdict and reason, alerts, missed checks, each with version) and thread view, in `tests/history-view.test.ts` | `lib/history-view.ts` (`buildHistoryView`, `buildThreadView`), `app/blocks/[id]`, `app/threads/[id]` |
| **F** `feat(ui): edit and review pages` | 6 | `diff:` v1 vs v2 lists `sources` (removed T-103) and `not_counted` (added one line) and nothing else; no earlier version → no diff | `lib/diff.ts`, edit and review pages, approve confirm dialog |

**Change to batches E and F:** their logic is committed on its own first, as `feat(history): history timeline, thread view and diff`: `lib/history-view.ts`, `lib/diff.ts`, the helpers shared from `lib/dashboard.ts`, `tests/history-view.test.ts` and `tests/diff.test.ts`. The E and F pages follow in one commit, `feat(ui): history, thread, edit and review pages`. Decisions are in ADR 0035, "Decided during batches E and F logic".

**After the ux review:** `fix(ui): ux review fixes for history, review, edit and cards` (fixes the user approved on 2026-11-29; ADR 0035 "Decided after the ux review"). At the check-in: `fix(blocks): reject whitespace-only titles` and `docs: confirm milestone 8 check-in decisions` (ADR 0035 "Milestone check-in"). During the user's UI review: `feat(ui): redesign the block card` and `feat(ui): notifications panel and simpler alert toasts` (ADR 0035 "Block card redesign", "Alerts redesign"); the plan's "Latest alerts" list became the Notifications panel. Then `feat(ui): plain-language review page` (ADR 0035 "Review page redesign", ADR 0037), one commit: rows 13 and 19's "Approve v2? v1 will stop." question and v1's JSON view became the general confirm modal and the review sheet; the decision moved to a bottom-right row with **Reject** and **Approve**; the card's button became "Review"; and R39 (Reject sends a version back to draft with a reason) was added with its `R39:` tests. Row 13's "one confirm modal" is now two: Approve and Reject. Then `feat(ui): newest-first history timeline` (ADR 0035 "History page redesign"), one commit: batch E's oldest-first timeline is now newest first, each row's time and version sit at the top left, alert rows show the type, the change in words and "Link to thread" (from the panel's `alertChange`), and check rows show "Check ran", the status sentence and the blocked-source pills on their own lines. Then `feat(ui): fixed-height pages with one scrolling region` (ADR 0036 "Fixed-height pages, one scrolling region"), one commit: from `sm` up, the dashboard, History, review and thread pages fit the window and only one region scrolls (the block lists, the timeline, the review details, the messages), so the dashboard header and the review's Reject / Approve row stay in view; phones still scroll the whole page. Then `feat(ui): thread viewer message rows` (ADR 0035 "Thread viewer redesign"), one commit: each message shows an avatar placeholder, the author in bold with the text under it, and the id and date at the top right; the linked message's left border and visible "· Linked message" text became a blue dot after the name plus the row tint, with "(linked message)" kept for screen readers. Then `feat(ui): edit blocks with form fields` (ADR 0038, ADR 0035 "Page-level dev panel"), one commit: row 3's JSON textarea became form fields that mirror the review sheet, with live lint in a Checks card and Save at the bottom right; the intro box shows only for a send-back note or the demo note; "Load Wednesday edit" moved into the edit page's own dev panel row (demo only); and saving the Wednesday edit no longer hides "Saved as v2, waiting for approval". Then `feat(ui): drafts card problems grouped by section` (ADR 0035 "Dashboard lists redesign", ADR 0038 item 4), one commit: the Drafts card shows each lint problem as its message only (no rule pill, no field path), grouped under the review sheet section its field belongs to, with a red ✕ and red text; the edit page's Save hint is gone and a refused save's "Not saved: …" sits at the far left of the Save row. Then `fix(ui): ux review fixes for the redesigned pages` (ADR 0036 "Changed after the ux review", ADR 0035 "UX review of the redesigned UI"), one commit: the fixed-height layout switches on at the new `tall` variant (wide **and** tall enough) instead of `sm`, so at 200% zoom and in short windows the whole page scrolls; the edit page gains a screen-reader-only "Block fields" H2; the Draft card meta reads "H-002 · V1 · DRAFT · …"; the review, edit and History page titles are in title case; and item names keep their case in the review sheet's uppercase "What Hawk tracks" title.

## 5. Acceptance criteria

From spec §14:
- [x] All 7 demo moments runnable from the UI. Proven by: `tests/dashboard.moments.test.ts` green (a temp-dir replay of moments 2–7 through the dashboard view-model); the browser walk-through moved to `feat/m8-ui-review` (the user's decision, 2026-11-29: the UI the demo shows is reworked there, so it is walked through once, on that branch, before its merge)
- [x] The four morning questions answer from the first screen in about 10 seconds, no clicks. Proven by: ux-reviewer report (its fixes are `fix(ui): ux review fixes for history, review, edit and cards`)
- [x] Buttons follow the role table (§3). Proven by: `R11:`/`R12:` tests (card actions per role in `tests/dashboard.test.ts`; `approve` / `saveEdit` refuse the wrong role in `tests/actions.test.ts`); the walk-through as Maya and as Leo is on `feat/m8-ui-review`
- [x] Approve can't be forced by the wrong role. Proven by: `R11:` action test (Leo → refused, nothing written)
- [x] Dev API is demo-only. Proven by: `dev:` test (404 without `HAWK_DEMO=true`)
- [x] The design follows ADR 0036. Proven by: tokens only in `globals.css`; ux-reviewer; contrast pairs listed in ADR 0036

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run verify` green (§6)
- [x] Every rule in scope has a test titled with its ID or area tag, committed with or before its code. Proven by: `git log`, test titles
- [x] Decisions recorded as ADRs with spec updates, each batch with its own docs (ADR 0035, 0036)
- [x] ux-reviewer run; merge-reviewer: PASS (re-run at close)
  - ux-reviewer re-run on the redesigned UI on `feat/m8-ui-review` (2026-11-29): verdict "changes needed", with one must-fix (the fixed-height layout gated on width only, so its scroll region shrank to a sliver at 200% zoom), now fixed in `fix(ui): ux review fixes for the redesigned pages`. The items the user chose to leave are in spec §16 "Known UI limits" and ADR 0035 "UX review of the redesigned UI"

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | 45 files, 1465 tests passed (2026-11-29) |
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Answer key | `npm run verify` | 17/17 slots match the answer key |
| Container | rebuild; `docker compose up` serves :3000 with Inter loaded; `docker compose run --rm app npm test` | `docker compose build` ok; `docker compose up` served `/` with 200 and its stylesheet sets `font-family: Inter`; in the container 45 files, 1465 tests passed |
| Walk-through | moments 1–7 in the browser, as Maya and as Leo | Done 2026-11-29 on `feat/m8-ui-review` (Chrome, 1366×900, mock AI, from Reset): all 7 moments as spec §13 says, plus Maya approving v1 and v2 (diff lists only the two Wednesday changes), Leo's Wednesday edit through the edit page's dev panel, the Tue 17:00 injection rejected by code, a proof link landing on `/threads/T-101#M11`, the Notifications panel at narrow width (500px, Chrome's minimum; no sideways scroll), and Reject with a reason shown on Leo's Drafts card. No console or server errors. A true 390px window was not available in this browser |
| Each acceptance criterion | its "proven by" check from §5 | All ticked in §5; the walk-through parts passed on `feat/m8-ui-review` (row above) |

## 7. Open items

- **Real reader (M7):** the dashboard shows whatever the reader produced; `HAWK_AI=real` changes nothing here.
- **README (M9):** the role switcher stands in for login; Inter and Lucide licences; what's simulated.
