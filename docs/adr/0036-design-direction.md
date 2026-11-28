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

- **Layout:** page content is `max-w-6xl`; prose (quotes, alert text, empty states) is `max-w-prose`. The header is white, with the dev panel as a second row (demo only).
- **Type tokens** are in rem: meta 0.75, body 0.875, list heading 0.8125, card title 0.9375, page title 1.25 (12, 14, 13, 15, 20px at a 16px root).
- **Toast accent bar** (left border) by alert type: `value_changed` blue, `claim_without_proof` amber, `source_blocked` and `check_missed` red, `done` green, `expired` grey. The type is always written in the toast too. *Amended by the alerts redesign (2026-11-29, [ADR 0035](0035-dashboard-roles-and-routes.md)): toasts have no accent bar; the title carries the type's colour (`ALERT_TITLE_COLOR`). The accent bar stays on the History timeline's alert rows.*

### Block card redesign (confirmed by the user on 2026-11-29)

Part of the card redesign in [ADR 0035](0035-dashboard-roles-and-routes.md). These replace the card title size in the type tokens above.

- **Card title:** `--text-card-title` goes from 0.9375rem (15px) to 1.125rem (18px), line height 1.5rem (24px). The token is shared, so the Draft card title, the approve dialog question and the "Saved as vN" heading grow too.
- **New colour token `--color-changed`: `#1F5FD1`.** The solid CHANGED badge on a card: white bold caps on this blue, which passes 4.5:1. It is one fixed colour for every change, deliberately not green, because a change can be bad news (e.g. "→ claimed").

## Alternatives considered

- **Untitled UI icons:** the user's first choice. Its licence forbids publishing the icons in repos or public code, and this repo is submitted, so the user chose Lucide.
- **Helvetica Neue:** a paid font that can't be bundled, and it falls back to Arial on Windows.
- **Reference accents as text colours:** they fail 4.5:1 (blue 3.3, teal 1.7, magenta 2.9).
- **Placeholders until later:** the plan's decision 8 was to set the look from the user's references now, not leave it open.

## Consequences

- The design-system skill (`.claude/skills/design-system/SKILL.md`) is filled in with this direction in batch D, by the main session.
- The ux-reviewer checks screens against this ADR; the contrast pairs above are the reference.
- README (M9) states the Inter and Lucide licences.
- Dark mode is out of scope for M8.
