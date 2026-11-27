# 0005. JSON file storage in `data/`

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §5, §6 (Storage), §7

## Context

The build has one watcher, one worker and a demo. A reviewer should be able to open the data and see what Hawk saw and decided.

## Decision

- `data/seed/` (committed, read-only): `people.json`, `threads.json`, `messages.json`, `blocks/`.
- `data/state/` (git-ignored, written by code only): `clock.json`, `blocks/`, `history/<block>.json`. `npm run reset` recreates it from the seed.
- History is append-only (observations, checks, missed checks, alerts); only code writes it, never the AI.
- In Docker, `data/state` is bind-mounted so it's visible on the host (ADR 0012).

## Alternatives considered

- **SQLite:** real queries and transactions, but an extra dependency and harder to show in a demo.
- **Postgres:** the real-system choice (spec §5), far too heavy for this build.

## Consequences

- Zero setup; files are readable in an editor during the demo.
- Single process only: no concurrent writers. Fine, since one worker runs one check at a time.
