---
name: design-system
description: Hawk's UI conventions (placeholder v0) - Tailwind v4 tokens for item-state pills, the three lists, late and blocked signals, plus text, time-format and accessibility rules. Use whenever building or reviewing dashboard, card, history or dev-panel UI in app/.
paths:
  - "app/**"
---

# Hawk design system (placeholder v0)

**Status:** placeholder until the user gives a design direction; then this file and `app/globals.css` are revised together. The brief values correct rules and a clear screen over polish: keep the UI plain, dense and readable.

## Tokens
Defined once in `app/globals.css` under `@theme`. Use the generated utilities (`bg-…`, `text-…`, `border-…`); never hard-code hex values in components. Add or change tokens only in `globals.css`.

| Purpose | Tokens → utilities |
|---|---|
| Surface and text | `surface`, `ink`, `ink-muted`, `line` → `bg-surface`, `text-ink`, `text-ink-muted`, `border-line` |
| Item state pill | `state-<value>` (text) + `state-<value>-bg` (fill) for `not-recorded`, `in-review`, `link-only`, `access-ready`, `claimed`, `confirmed` → e.g. `bg-state-claimed-bg text-state-claimed` |
| Late check | `late` → `text-late` |
| Blocked source | `blocked`, `blocked-bg` → `bg-blocked-bg text-blocked` |
| List headings | `list-attention`, `list-watching`, `list-stopped` |

## Rules
- **Colour is never the only signal.** Every pill shows its text label; "late" and "blocked" are written out, not just red.
- State labels in the UI: `not recorded`, `in review`, `link only`, `access ready`, `claimed`, `confirmed` (lowercase words, no underscores). Untracked values read exactly **"not recorded"** (R34).
- `claimed` always shows "no proof" plus the last proven value.
- **Times:** `Tue 17 Nov, 13:00`, formatted with `Intl.DateTimeFormat` and `timeZone: "Asia/Singapore"`; never rely on the browser or server timezone (ADR 0010). The simulated time comes from the clock, never real time.
- **Proof** always shows the exact quote (in quotation marks), author name, time and a link (`/threads/T-101#M02`).
- **Layout:** one page; Needs attention first, then Watching, then Stopped. Cards are scannable top to bottom: id, title, version, status → item pills → what changed → proof → last checked → actions.
- **Roles:** only render buttons the current role may use (spec §3); hidden, not disabled.
- **Accessibility:** WCAG AA contrast (the token pairs above meet it on white); real `<button>`/`<a>` elements; visible focus; headings in order; `lang="en"`.
- **No UI libraries** (component kits, icon packs, fonts) without asking the user first; Tailwind utilities only.
