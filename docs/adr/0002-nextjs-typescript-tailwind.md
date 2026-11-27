# 0002. Next.js App Router, TypeScript strict, Tailwind

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §5, §6 (Framework), §11

## Context

Hawk needs a dashboard, a few server routes for dev actions (`/api/dev/*`), a background worker and CLI scripts, all in one repo built in about two days.

## Decision

- **Next.js 16.4 (App Router)** with React 19.3: pages for the dashboard and history, route handlers for `/api/dev/*`, server-only code for the worker and AI calls.
- **TypeScript 5.9, `strict: true` plus `noUncheckedIndexedAccess: true`**, so missing keys in records (items, last_seen) are typed as possibly undefined.
- **Tailwind CSS 4.3**, configured in CSS (`@theme` in `app/globals.css`) and wired through the `@tailwindcss/turbopack` loader that `create-next-app` now generates (no `postcss.config.mjs`).
- No React Compiler and no Cache Components. Pages that show env or state read it at request time (`await connection()`).

## Alternatives considered

- **Separate API server (Express) plus a React SPA:** two apps to run and package for no gain.
- **Plain Node with server-rendered HTML:** less tooling, but a slower path to a clear, interactive dashboard.
- **Cache Components / React Compiler:** extra concepts; state is read from JSON files on every request anyway.

## Consequences

- One `npm run dev`, one build, one container.
- Next 16 differs from older docs; `AGENTS.md` points agents to `node_modules/next/dist/docs/`.
