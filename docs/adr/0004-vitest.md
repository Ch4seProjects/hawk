# 0004. Vitest for unit tests

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Tests), §8, §14

## Context

Every rule (R1–R38) needs a fast unit test over pure functions, run on the host and in Docker.

## Decision

Use **Vitest 5.1** in the `node` environment. Config in `vitest.config.mts`: tests in `tests/**/*.test.ts`, the `@` alias set inline, and `TZ=Asia/Singapore` in the test env as a safety net (ADR 0010).
- `npm test` = `vitest run --passWithNoTests` during Milestone 0 only. Vitest fails on an empty suite by default; the flag is **removed in Milestone 1** so missing tests can never pass silently.
- `npm run test:watch` = `vitest`.
- jsdom and Testing Library are not installed; they are added in Milestone 8 only if UI tests need them.

## Alternatives considered

- **Jest:** slower, and needs more ESM/TypeScript config.
- **`node:test`:** no dependency, but weaker watch mode and mocking.
- **`vite-tsconfig-paths` for the alias:** dropped because its dependency `tsconfck` is unmaintained; one inline alias does the same job.

## Consequences

- Tests run in about a second; `docker compose run --rm app npm test` works in the container.
- Test naming and the TDD loop are in ADR 0016.
