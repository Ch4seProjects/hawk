# 0036. Design direction

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §11 (UI spec)

## Context

Milestone 8 builds the first real screens ([ADR 0035](0035-dashboard-roles-and-routes.md)). The design-system skill had placeholders for palette, font, radius and icons. The user supplied two reference designs: Karniva and a SaaS board. The reference images stay outside the repo. Constraints: the manager's four morning questions must answer from the first screen in about 10 seconds (§11), text must be readable (4.5:1 contrast), and no npm package may be added without approval (hard rule 6). The user confirmed this direction on 2026-11-28 (M8 plan §2, decision 8).

## Decision

1. **Layout.** Full-width sections stacked top to bottom: *Needs attention*, *Watching*, *Stopped*, then *Drafts* for Leo. Each is a soft grey well with a coloured dot, its name and a count, and a one-line empty state. No sidebar, no columns, no drag.
2. **Look.** Karniva's density and structure (white cards in grey wells, outlined meta chips, dashed dividers, red late text) with the SaaS board's palette: `#1C1C1F` `#E2E2E2` `#EEEEEE` `#F9F9F9`; blue `#418CFF`, violet `#5432EE`, teal `#69D7D8`, magenta `#EA5DEE`; and its black primary button.
3. **State colours** (fill / text, contrast checked ≥ 4.5:1):

   | State | Fill | Text | Contrast |
   |---|---|---|---|
   | `not_recorded` | `#EEEEEE` | `#55555A` | 6.4 |
   | `in_review` | `#E3EEFF` | `#1F5FD1` | 5.0 |
   | `link_only` | `#DDF5F5` | `#136F70` | 5.2 |
   | `access_ready` | `#E9E4FD` | `#4322C9` | 7.4 |
   | `claimed` (added amber) | `#FFF1D6` | `#8A5300` | 5.7 |
   | `confirmed` (added green) | `#DDF5E4` | `#1D7A3E` | 4.7 |
   | late | white | `#D92D20` | 4.8 |
   | blocked | `#FDE4E2` | `#B42318` | 5.4 |
   | ink | `#F9F9F9` | `#1C1C1F` | 16.2 |
   | muted | white / `#EEEEEE` | `#6B6B70` | 5.3 / 4.6 |

4. **Accents** from the references are used as dots and fills only, never as text: as text they fail (blue 3.3, teal 1.7, magenta 2.9). Magenta marks the "vN waiting for approval" badge.
5. **Radius:** about 12px on cards and wells; pills fully round.
6. **Font:** Inter via `next/font/google`. It is part of `next`, so no new package. The font is downloaded once at build time and served by the app, so there is no runtime call to Google. The Docker build needs network, which it already has for `npm ci`.
7. **Icons:** Lucide (ISC licence). Only the SVGs used are copied into `app/components/icons.tsx`, with the ISC notice. No icon package.
8. **Tokens** (colours, radius, font) live only in `app/globals.css`.

### Decided during batch D (confirmed by the user on 2026-11-29)

- **Layout:** page content is `max-w-6xl`; prose (quotes, alert text, empty states) is `max-w-prose`. The header is white, with the dev panel as a second row (demo only). *Amended by the page-level dev panel (2026-11-29, [ADR 0035](0035-dashboard-roles-and-routes.md)): the edit page's header can have its own dev panel row too, with only that page's tools.*
- **Type tokens** are in rem: meta 0.75, body 0.875, list heading 0.8125, card title 0.9375, page title 1.25 (12, 14, 13, 15, 20px at a 16px root).
- **Toast accent bar** (left border) by alert type: `value_changed` blue, `claim_without_proof` amber, `source_blocked` and `check_missed` red, `done` green, `expired` grey. The type is always written in the toast too. *Amended by the alerts redesign (2026-11-29, [ADR 0035](0035-dashboard-roles-and-routes.md)): toasts have no accent bar; the title carries the type's colour (`ALERT_TITLE_COLOR`). The accent bar stays on the History timeline's alert rows.*

### Block card redesign (confirmed by the user on 2026-11-29)

Part of the card redesign in [ADR 0035](0035-dashboard-roles-and-routes.md). These replace the card title size in the type tokens above.

- **Card title:** `--text-card-title` goes from 0.9375rem (15px) to 1.125rem (18px), line height 1.5rem (24px). The token is shared, so the Draft card title, the approve dialog question and the "Saved as vN" heading grow too.
- **New colour token `--color-changed`: `#1F5FD1`.** The solid CHANGED badge on a card: white bold caps on this blue, which passes 4.5:1. It is one fixed colour for every change, deliberately not green, because a change can be bad news (e.g. "→ claimed").

### Fixed-height pages, one scrolling region (confirmed by the user on 2026-11-29)

In the same manual UI review the user chose how the pages scroll. From the `sm` breakpoint up, a page is exactly the window's height and the page itself never scrolls. One region inside it scrolls instead. Below `sm` (phones) the whole page scrolls as before, because a small scroll box inside a phone screen is awkward.

*Amended after the ux review (2026-11-29, see "Changed after the ux review" below): the layout now switches on with the `tall` variant (at least 40rem wide **and** 36rem high), not `sm` (width only). Wherever this section says "from `sm` up" read "from `tall` up", and "below `sm`" read "below `tall`" (phones, short windows, 200% zoom).*

- **Dashboard** (`app/page.tsx`): the header (wordmark, Viewing as, simulated time, the Notifications bell and, in demo mode, the dev panel) always stays in view. Only the region below it, "Block lists", scrolls. It is full width, so its scrollbar sits at the window's edge. The toasts and the Notifications popover are not affected.
- **History page** (`app/blocks/[id]/page.tsx`, `app/components/timeline.tsx`): the timeline list scrolls inside the grey Timeline well, which fills the rest of the window.
- **Review page** (`app/blocks/[id]/review/[version]/page.tsx`, manager view): one region scrolls. It holds "What changes" (when there is an earlier version), the review sheet and the Checks card. The Reject / Approve row, or the not-approvable text, sits below the region, so it is always visible. It does not use `position: sticky`.
- **Thread viewer** (`app/threads/[id]/page.tsx`, a thread with messages): the message list scrolls. When short it keeps its natural height and does not stretch. A proof link such as `/threads/T-101#M02` still scrolls the linked message into view inside the list (checked in a browser).
- These pages do not use the layout and scroll as a whole at every width: the edit page, the review page's "Only the manager can approve" notice, and the thread viewer's not-found and forbidden states. A thread with no messages by `now` uses it but has nothing to scroll.
  - *Amended by the edit page redesign (2026-11-29, [ADR 0038](0038-edit-blocks-with-form-fields.md)): the coordinator's edit page now uses the layout. The form fields and the Checks card scroll in one region ("Block fields and checks", `role="region"`), and the Save row sits below it at the bottom right, always visible. The edit page's "Only the coordinator can edit blocks" notice still scrolls as a whole.*
- **Mechanism:** `PageShell` (`app/components/page-shell.tsx`) gains an opt-in `fill` prop, used by History, review and thread (and, since the edit page redesign, edit). The dashboard has the same wrapper inline. The chain is `sm:h-dvh sm:overflow-hidden` on the wrapper, then `sm:min-h-0 sm:flex-1` on `main`, then the region with `sm:min-h-0 sm:overflow-y-auto`. *Amended after the ux review (2026-11-29): these classes now use the `tall:` prefix (`tall:h-dvh tall:overflow-hidden`, and so on).*
- **`relative` on every scroll region and on the `fill` wrapper.** Without it, absolutely positioned descendants (the `sr-only` labels inside "Link to thread") took the page as their containing block. They stretched the document to 2157px in a 949px window, so the page scrolled anyway. With `relative` they scroll inside the region. This bug was found and fixed while reviewing the layout.
- **Keyboard:** each scroll region is focusable (`tabIndex={0}`) with a visible focus outline, and labelled, so a keyboard user can scroll it. Labels: "Block lists" (`role="region"`), "Timeline entries, newest first", "v<N> details and checks" (`role="region"`), "Messages".

**What this replaces.** Every page scrolled as a whole at every width, so the dashboard header and the review page's action row scrolled out of view.

**Alternatives considered.**
- *Sticky header and footer:* the user asked for always-visible actions without `position: sticky`.
- *Whole-page scroll:* the old behaviour; the header and the decision row leave the screen.
- *The same layout on phones:* a scroll box nested inside a small screen is hard to use, so phones keep whole-page scroll.

#### Changed after the ux review (2026-11-29)

The ux-reviewer's pass on the redesigned UI found one must-fix here, and the user chose this fix on 2026-11-29.

- **Problem.** The layout switched on by width alone (`sm:`, 640px). A window can be wide enough but short: 200% zoom (1280×800 becomes 640×400), a short browser window, or a phone held sideways. There the one scrolling region shrank to a sliver: 52px for the edit form, 101px on the review page. That fails WCAG 1.4.10 (reflow) and the design-system skill's 200% zoom check.
- **Fix.** A new Tailwind variant in `app/globals.css`: `@custom-variant tall (@media (min-width: 40rem) and (min-height: 36rem));`. The fixed-height and scroll classes (`h-dvh`, `overflow-hidden`, `flex-none`, `relative`, `min-h-0`, `flex-1`, `overflow-y-auto`) moved from `sm:` to `tall:` on the dashboard (`app/page.tsx`), `PageShell`, the review region, the edit form, the timeline and the thread's message list. Grid and stacking classes stay on `sm:`.
- **Below `tall`** (phones, short windows, 200% zoom) the whole page scrolls, as phones already did.
- **Checked in Chrome on the edit page:** at 1280×800 the page doesn't scroll and the form region is 480px high; at 1280×400 the page scrolls and the region is its full height (2800px).
- The design-system skill's page-height rule now uses `tall` too (changed by the main session).

## Alternatives considered

- **Untitled UI icons:** the user's first choice. Its licence forbids publishing the icons in repos or public code, and this repo is submitted, so the user chose Lucide.
- **Helvetica Neue:** a paid font that can't be bundled, and it falls back to Arial on Windows.
- **Reference accents as text colours:** they fail 4.5:1 (blue 3.3, teal 1.7, magenta 2.9).
- **Placeholders until later:** the plan's decision 8 was to set the look from the user's references now, not leave it open.

## Consequences

- The design-system skill (`.claude/skills/design-system/SKILL.md`) is filled in with this direction in batch D, by the main session. The fixed-height layout above needs a layout rule there too, also added by the main session.
- The ux-reviewer checks screens against this ADR; the contrast pairs above are the reference.
- README (M9) states the Inter and Lucide licences.
- Dark mode is out of scope for M8.
