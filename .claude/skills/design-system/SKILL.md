---
name: design-system
description: Hawk's UI conventions (baseline v1) - Tailwind v4 tokens for item-state pills, the three lists, late and blocked signals, plus UI/UX practice rules (design plan first, typography, structure, motion, copy, accessibility floor, self-check). Use whenever building or reviewing dashboard, card, history or dev-panel UI in app/.
paths:
  - "app/**"
---

# Hawk design system (baseline v1)

**Status:** baseline v1. This file holds **practice** (how to build good UI), not **direction** (how it looks). The brief values correct rules and a clear screen over polish: keep the UI plain, dense and readable.

Practice rules are adapted from Anthropic's `frontend-design` skill and the `ui-ux-pro-max` pre-delivery checklist, filtered to what fits a data-dense dashboard. Neither is installed.

## Design direction: pending

The visual direction (palette, fonts, type sizes, spacing, radius, shadows) will be taken from a **reference website** the user provides. Until then, the colours in `app/globals.css` are **placeholders**.

When the reference arrives:
- Copy its **system** (tokens), not the site: no logos, brand names, imagery or copy.
- Fonts must be licensed for us to use; otherwise use the closest open font. Loading a font is a dependency: ask first.
- Map its palette onto Hawk's semantic tokens below. Derive the six state colours from it and re-check contrast (see Accessibility floor).
- Take its tokens, not its layouts: Hawk's dashboard stays dense.
- Record it as an ADR and update this file and `globals.css` together.

## Tokens
Defined once in `app/globals.css` under `@theme`. Use the generated utilities (`bg-…`, `text-…`, `border-…`); never hard-code hex values or raw sizes in components. Add or change tokens only in `globals.css`.

| Purpose | Tokens → utilities |
|---|---|
| Surface and text | `surface`, `ink`, `ink-muted`, `line` → `bg-surface`, `text-ink`, `text-ink-muted`, `border-line` |
| Item state pill | `state-<value>` (text) + `state-<value>-bg` (fill) for `not-recorded`, `in-review`, `link-only`, `access-ready`, `claimed`, `confirmed` → e.g. `bg-state-claimed-bg text-state-claimed` |
| Late check | `late` → `text-late` |
| Blocked source | `blocked`, `blocked-bg` → `bg-blocked-bg text-blocked` |
| List headings | `list-attention`, `list-watching`, `list-stopped` |
| Focus ring | `focus` → applied globally to `:focus-visible` in `globals.css` |

## 1. Design plan before UI code
Before writing any component (M8), write a short plan in the milestone plan:
- an **ASCII wireframe** of the dashboard and of one card;
- which tokens and type roles each part uses;
- a check that each of the **four morning questions** (spec §11) is answered on the first screen, with no clicks, in about 10 seconds.

Review the plan against the spec before building. Change anything that is decoration rather than information.

## 2. Domain rules
- **Colour is never the only signal.** Every pill shows its text label; "late" and "blocked" are written out, not just red.
- State labels in the UI: `not recorded`, `in review`, `link only`, `access ready`, `claimed`, `confirmed` (lowercase words, no underscores). Untracked values read exactly **"not recorded"** (R34).
- `claimed` always shows "no proof" plus the last proven value.
- **Times:** `Tue 17 Nov, 13:00`, formatted with `Intl.DateTimeFormat` and `timeZone: "Asia/Singapore"`; never rely on the browser or server timezone (ADR 0010). The simulated time comes from the clock, never real time.
- **Proof** always shows the exact quote (in quotation marks), author name, time and a link (`/threads/T-101#M02`).
- **Layout:** one page; Needs attention first, then Watching, then Stopped. Cards are scannable top to bottom: id, title, version, status → item pills → what changed → proof → last checked → actions.
- **Roles:** only render buttons the current role may use (spec §3); hidden, not disabled.

## 3. Typography practice
- Use a **named type scale**: roles `meta`, `body`, `card-title`, `list-heading`, `page-title`. Components use the role, never a raw size. Role values arrive with the design direction.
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
- Buttons name the action from the user's view: "Approve v2", "Run next check", "Edit block". Not "Submit" or "OK".
- One action keeps one name through the whole flow (button, confirmation, history entry).
- Plain words, active voice, sentence case.
- **Empty states** say what it means and what happens next, e.g. "Nothing needs you today. Next check Tue 17 Nov, 13:00."
- **Errors** say what to do, e.g. lint reasons tell the coordinator which field to fix (R9).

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
No UI libraries (component kits, icon packs, fonts, animation libraries) without asking the user first; Tailwind utilities only.
