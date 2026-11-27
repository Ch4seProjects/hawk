# 0009. Simulated clock; `now` passed into all logic

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Time), §10, R2, R15, R32, R33, R35

## Context

The demo replays a week (Mon 16 – Mon 23 Nov 2026) in 15 minutes, and rules such as expiry, missed checks and "stuck" depend on time. Real time makes these untestable.

## Decision

- One `now` lives in `data/state/clock.json`. The worker, reader, late detection and dashboard all use it.
- **Every logic function takes `now: Date` as a parameter.** Logic never reads real time: no `new Date()` without arguments and no `Date.now()`. Parsing a given timestamp (`new Date("2026-11-16T09:00:00+08:00")`) is fine.
- Only entry points (dev routes, CLI scripts, page loaders) read the clock file and pass `now` down.
- Enforced by the `guard-hard-rules` hook (ADR 0014) and by `merge-reviewer`.

## Alternatives considered

- **Fake timers in tests (`vi.useFakeTimers`):** tests would pass, but the demo would still need a simulated clock.
- **A global clock singleton:** hidden dependency; harder to test functions in isolation.

## Consequences

- Pure, deterministic functions: `slotsBetween`, `isLate` and the checks are easy to test.
- The dev panel and `npm run check -- --at <ISO>` only move the clock and call the worker.
