---
name: design-system
description: Hawk's UI conventions (baseline v1) - Tailwind v4 tokens for item-state pills, the three lists, late and blocked signals, plus UI/UX practice rules (design plan first, typography, structure, motion, copy, accessibility floor, self-check). Use whenever building or reviewing dashboard, card, history or dev-panel UI in app/.
paths:
  - "app/**"
---

# Hawk design system (baseline v1)

**Status:** v2 (design direction set in M8, [ADR 0036](../../../docs/adr/0036-design-direction.md)). This file holds **practice** (how to build good UI) and the **direction** (how it looks). The brief values correct rules and a clear screen over polish: keep the UI plain, dense and readable.

Practice rules are adapted from Anthropic's `frontend-design` skill and the `ui-ux-pro-max` pre-delivery checklist, filtered to what fits a data-dense dashboard. Neither is installed.

## Design direction (ADR 0036)

Taken from two user-chosen references (a dense issue-tracker board and a SaaS board UI); their images stay outside the repo. We copy the **system**, not the sites: no logos, names, imagery or copy.

- **Layout:** stacked, full-width sections top to bottom: *Needs attention*, *Watching*, *Stopped*, then *Drafts* (coordinator only). Each section is a soft grey **well** (`bg-well`, radius 14px) with a header row: coloured dot, name, count (e.g. "Needs attention · 1"), and a one-line empty state when empty. No sidebar, no columns, no drag handles.
- **Page height** (fixed-height layout, 2026-11-29): with the `tall` variant (at least 640px wide **and** 576px tall, defined in `globals.css`), a page is exactly the window's height (`tall:h-dvh tall:overflow-hidden`) and only one region scrolls (`tall:min-h-0 tall:overflow-y-auto`, reached through `tall:min-h-0 tall:flex-1`). Never gate it on width alone: at 200% zoom or in a short window the region would shrink to a sliver (WCAG 1.4.10). Use `PageShell`'s `fill` prop, or the dashboard's inline wrapper. Make the wrapper and every scroll region `relative`, so `sr-only` and other positioned children can't stretch the page. Make each region focusable (`tabIndex={0}`, visible focus outline) and labelled. Keep actions outside the region instead of using `position: sticky`. Below `tall` (phones, short windows, 200% zoom) the whole page scrolls.
- **Cards:** white (`bg-card`), 1px `border-line`, radius 12px, no shadow (or the faintest), padding 16px. Inside, **dashed** dividers (`border-dashed border-line`) separate the header (title and "H-001 · V1 · LIVE" left, status chips top right) → item pills → the "What's changed" toggle → actions (block card redesign, ADR 0035).
- **Meta chips** (last checked, version, "no change for N days", source badges): small outlined chips, `border-line`, white fill, `text-meta`, optional 14px icon. The late chip's text is `text-late` and says "late".
- **Pills** (item states, waiting badge): fully round, pastel fill + dark text of the same hue, with the label always written out.
- **Buttons:** fully round, 32px tall. Primary (one per screen: **Approve**) = `bg-ink text-white`; secondary = white with `border-line`. An icon (16px) beside the label only where it helps; the review page's **Reject** / **Approve** have none.
- **Header:** "Hawk" wordmark (text only), "Viewing as" switcher, simulated time, then the dev panel row (demo only) as a quiet toolbar: on the dashboard the four dev controls; on the edit page only its own tool ("Load Wednesday edit" / "Start from vN instead"); other pages have none (ADR 0035 "Page-level dev panel").
- **Forms** (edit page, ADR 0038): fields in the review sheet's two-column rows; inputs use `textField`, on/off choices (days, "only:" people) use `toggleChip`, row removal uses `iconButton` with an ✕ and a named `aria-label` (all in `app/components/ui.ts`). Live lint sits in a Checks card; Save is bottom right below the scrolling region.
- **Alerts** (alerts redesign, 2026-11-29): a **bell icon button** in the dashboard header with a blue unread count opens a **Notifications** panel (native popover; newest 5; "All updates / Unread", "Mark all as read"; read state in the browser only). Each entry: type icon, title, "ID · VN" top right, content, date, unread dot. **Toasts** stack in the **bottom-right**: white card, no accent bar, a title in the alert type's colour (`ALERT_TITLE_COLOR`), content only (a change reads "Item: from → to." plus "Link to thread"), a close button, newest on top. The History timeline keeps a left accent bar per alert type.
- **Font:** Inter via `next/font/google` (part of Next; approved 2026-11-28), applied on `<html>`; fallback `ui-sans-serif, system-ui, sans-serif`.
- **Icons:** only `app/components/icons.tsx` (Lucide, ISC notice in the file; approved 2026-11-28). Add an icon by copying its SVG paths from `lucide-static` with the same structure; never add an icon package.

## Tokens
Defined once in `app/globals.css` under `@theme`. Use the generated utilities (`bg-…`, `text-…`, `border-…`); never hard-code hex values or raw sizes in components. Add or change tokens only in `globals.css`.

| Purpose | Token: value → utility | Contrast |
|---|---|---|
| Page background | `page` `#F9F9F9` → `bg-page` | |
| Section well | `well` `#EEEEEE` → `bg-well` | |
| Card | `card` `#FFFFFF` → `bg-card` (also `surface`) | |
| Lines | `line` `#E2E2E2` → `border-line` (decorative only) | |
| Ink | `ink` `#1C1C1F` → `text-ink` | 16.2 on page, 14.7 on well |
| Muted | `ink-muted` `#6B6B70` → `text-ink-muted` | 5.3 on card, 5.0 on page, 4.6 on well |
| `not_recorded` | `state-not-recorded` `#55555A` on `-bg` `#EEEEEE` | 6.4 |
| `in_review` | `state-in-review` `#1F5FD1` on `-bg` `#E3EEFF` | 5.0 |
| `link_only` | `state-link-only` `#136F70` on `-bg` `#DDF5F5` | 5.2 |
| `access_ready` | `state-access-ready` `#4322C9` on `-bg` `#E9E4FD` | 7.4 |
| `claimed` (warning) | `state-claimed` `#8A5300` on `-bg` `#FFF1D6` | 5.7 |
| `confirmed` (success) | `state-confirmed` `#1D7A3E` on `-bg` `#DDF5E4` | 4.7 |
| Late | `late` `#D92D20` → `text-late`, **on white only** (4.8; only 4.2 on the well) | 4.8 |
| Blocked badge | `blocked` `#B42318` on `blocked-bg` `#FDE4E2` | 5.4 |
| Waiting badge (magenta) | `waiting` `#9C1FA3` on `waiting-bg` `#FBE3FC` | 5.6 |
| CHANGED badge (card) | `changed` `#1F5FD1` → `bg-changed`, white bold caps; one fixed colour, not green (a change can be bad news) | 5.8 |
| Section dots | `list-attention` `#F5A524` · `list-watching` `#418CFF` · `list-stopped` `#9A9AA0` · `list-drafts` `#5432EE` (dots only, always beside the written name) | n/a |
| Accents (reference) | `accent-blue` `#418CFF`, `accent-violet` `#5432EE`, `accent-teal` `#69D7D8`, `accent-magenta` `#EA5DEE`: **dots, bars and fills only, never text** (blue 3.3, teal 1.7, magenta 2.9 on white) | |
| Focus ring | `focus` `#1F5FD1`, global `:focus-visible` | 5.5 on page, 5.0 on well |

**Type scale** (roles as `@theme` font-size tokens → `text-meta` etc.):

| Role | Size / line height | Weight |
|---|---|---|
| `meta` | 12px / 16px | 400 (500 in chips) |
| `body` | 14px / 20px | 400 |
| `card-title` | 18px / 24px (was 15px / 20px; block card redesign, 2026-11-29) | 600 |
| `list-heading` | 13px / 18px | 600 |
| `page-title` | 20px / 28px | 600 |

**Radius:** cards 12px, wells 14px, pills, chips and buttons fully round. **Spacing:** 4px grid; card padding 16px; gaps 8px inside cards, 12px between cards, 24px between sections.

## 1. Design plan before UI code
Before writing any component (M8), write a short plan in the milestone plan:
- an **ASCII wireframe** of the dashboard and of one card;
- which tokens and type roles each part uses;
- a check that each of the **four morning questions** (spec §11) is answered on the first screen, with no clicks, in about 10 seconds.

Review the plan against the spec before building. Change anything that is decoration rather than information.

## 2. Domain rules
- **Colour is never the only signal.** Every pill shows its text label; "late" and "blocked" are written out, not just red.
- State labels in the UI: `not recorded`, `in review`, `link only`, `access ready`, `claimed`, `confirmed` (lowercase words, no underscores). Untracked values read exactly **"not recorded"** (R34).
- `claimed` shows "no proof · last proven: <value>" in the item's row under the card's "What's changed" toggle (block card redesign, ADR 0035); the pill itself reads "<item> · claimed" in the claimed colour. The proof is one click away, a trade-off the user chose.
- **Times:** `Tue 17 Nov 13:00` (the R37 format, no comma), formatted with `Intl.DateTimeFormat` and `timeZone: "Asia/Singapore"`; never rely on the browser or server timezone (ADR 0010). The view-model hands over ISO `+08:00` strings; format them in one shared helper. The simulated time comes from the clock, never real time.
- **Proof** on the card is a "Link to thread" to the message (`/threads/T-101#M02`), with the change and its time; the quote and author show in Notifications, toasts and on the thread page (block card redesign, ADR 0035).
- **Layout:** stacked sections; Needs attention first, then Watching, then Stopped, then Drafts (coordinator only). Cards are scannable top to bottom: title and "H-001 · V1 · LIVE" on the left, status chips top right (last checked, late, "No change for N days", blocked and waiting badges) → item pills → the "What's changed" toggle (summary line closed; per-item rows with "Link to thread" open) → actions (Review / Edit block, Run check now, History).
- **Roles:** only render buttons the current role may use (spec §3); hidden, not disabled.

## 3. Typography practice
- Use the **named type scale** above: roles `meta`, `body`, `card-title`, `list-heading`, `page-title`. Components use the role, never a raw size.
- Times, counts and versions use `tabular-nums` so columns line up.
- Prose (reasons, quotes, empty states) stays under about 80 characters per line.
- Sentence case for headings, labels and buttons.

## 4. Structure encodes information
Borders, dividers, numbering, badges and labels appear only when they carry meaning (a list boundary, a blocked source, a version). Numbered markers only for a real sequence. If removing an element loses no information, remove it.

## 5. Motion as feedback only
- No motion that the user didn't trigger: no entrance animations, no hover effects on every card.
- Allowed: motion that shows **what changed** after an action, e.g. after "Run next check" the cards that changed get a brief highlight.
- Respect `prefers-reduced-motion` (a global rule in `globals.css` cuts animations and transitions).

## 6. Copy
- Buttons name the action from the user's view: "Approve", "Reject", "Review", "Run next check", "Edit block". Not "Submit" or "OK". Keep version numbers out of button labels; the meta line or a badge already names the version.
- One action keeps one name through the whole flow (button, confirmation, history entry).
- Plain words, active voice, sentence case.
- **Empty states** say what it means and what happens next, e.g. "Nothing needs you today. Next check Tue 17 Nov 13:00."
- **Errors** say what to do, e.g. lint reasons tell the coordinator what to fix: by section, as red ✕ lines, on the Drafts card; by rule and field on the edit and review pages (R9). A refused save's error sits at the far left of the Save row.

## 7. Accessibility floor
- Contrast: text **≥ 4.5:1**; UI parts (borders that carry meaning, focus ring, pill edges) **≥ 3:1**. Re-check every token pair when the direction changes.
- Visible keyboard focus on every interactive element (global `:focus-visible` ring using `focus`); never remove outlines without a replacement.
- Real `<button>` and `<a>` elements; buttons do things, links go places.
- Click targets at least **24 × 24 px**.
- Pills, badges and labels **wrap without clipping** at 375, 768, 1024 and 1440 px wide and at 200% zoom.
- Headings in order; `lang="en"`; meaningful link text ("Proof: M02", not "click here").
- **No emoji as icons.** If an icon is needed, use inline SVG with a text label or `aria-label`.

## 8. Self-check before ux-reviewer
1. Screenshot the page at **375 px** and **1440 px** (Chrome DevTools MCP when available).
2. Check the four morning questions against the screenshots.
3. Tab through the page once: focus is always visible and in order.
4. Remove one element that doesn't earn its place.

Then hand off to **ux-reviewer**.

## Dependencies
No UI libraries (component kits, icon packs, fonts, animation libraries) without asking the user first; Tailwind utilities only. Approved on 2026-11-28 (ADR 0036): Inter via `next/font/google`, and Lucide icons copied into `app/components/icons.tsx`. Nothing else.
