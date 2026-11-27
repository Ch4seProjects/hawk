# 0015. Folder layout and tooling

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §7 (Folder layout: "confirmed during the foundations milestone and recorded in an ADR")

## Context

Spec §7 proposes a layout to be confirmed in Milestone 0. The current `create-next-app` defaults also had to be checked.

## Decision

- **Layout:** spec §7 as written, at the repo root with **no `src/`** (matches the Next 16 default): `app/`, `lib/`, `scripts/`, `tests/`, `fixtures/`, `prompts/`, `data/seed/`, `data/state/`, `docs/`, `docs/adr/`, `docs/plans/`, `.claude/`.
- **Schemas:** `lib/schemas/` holds `common.ts`, `chat.ts`, `block.ts`, `history.ts`, `clock.ts`, `answer-key.ts` and `index.ts`, which re-exports the schemas and their `z.infer` types. Code and tests import from `@/lib/schemas`. (Amended 2026-11-28.)
- **Seed JSON:** files in `data/seed/` are written by the `code-writer` agent, since no other agent's scope covers them. (Amended 2026-11-28.)
- **Tests:** `tests/<module>.test.ts`, every test title starting with its rule ID (ADR 0016).
- **Lint and format:** ESLint 9 with `eslint-config-next` (as generated); no Prettier. `next build` no longer lints, so `npm run lint` runs separately.
- **Scripts:** `tsx` runs `scripts/*.ts` (it understands the `@/` alias).
- **Typecheck:** `next typegen && tsc --noEmit`, because route types (e.g. `LayoutProps`) must exist on a fresh clone.
- **Line endings:** `.gitattributes` sets `* text=auto eol=lf`.
- **Scaffold trimmed:**
  - Google Fonts removed (they are downloaded at build time); the system font is used instead.
  - The default `public/` SVGs and the generated README removed.
  - `AGENTS.md` kept.
- **Versions:** Next 16.4.6, React 19.3.0, TypeScript 5.9, Tailwind 4.3, zod 4.6, Vitest 5.1, tsx 4.23, `@types/node` ^22.

## Alternatives considered

- **`src/` directory:** one more level for no benefit.
- **Prettier:** an extra dependency; ESLint covers what matters under the deadline.
- **Node's built-in TypeScript type stripping instead of `tsx`:** no dependency, but needs explicit `.ts` import paths and no `@/` alias.
- **ESLint 10:** current, but `eslint-config-next` 16.4.6 was generated with `^9`; revisit later.

## Consequences

- Empty folders hold a `.gitkeep` until their milestone. `data/state/` is ignored except its `.gitkeep`, so the Docker bind mount has a folder your user owns.
