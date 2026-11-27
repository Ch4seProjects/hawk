# 0013. Local development with npm on the host

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Local development), §14 (Commands)

## Context

Rebuilding an image on every change is slow. TDD needs tests that run in about a second.

## Decision

Day-to-day work runs on the host: `npm run dev`, `npm test`, `npm run test:watch`, `npm run lint`, `npm run typecheck`, `npm run reset | check | verify`. `package.json` declares `"engines": { "node": ">=22" }` (Next.js needs at least 20.9; 22 is the oldest LTS we support) and `.nvmrc` says `26`, the version Docker uses. Docker is for the reproducible one-command run (ADR 0012).

## Alternatives considered

- **Develop inside a container (dev containers):** slower feedback, and Windows file watching is unreliable.

## Consequences

- A host running Node 22 and a container running Node 26 can differ slightly; the container is the reference run before a merge.
