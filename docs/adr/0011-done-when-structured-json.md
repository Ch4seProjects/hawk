# 0011. `done_when` as structured JSON, no eval

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (`done_when`), §7, R6, R31

## Context

"Done" must be decided by code, never by the AI (R31), from a rule a coordinator can write and lint can check.

## Decision

`done_when` is a JSON condition, for example `{ "all": [ { "item": "iphone", "is": "confirmed" }, { "item": "android", "is": "confirmed" } ] }`, evaluated by a small pure function over the current item states. Lint (R6) checks that it references only defined items and their allowed values. **No `eval`, no `new Function`, no expression strings**; the `guard-hard-rules` hook blocks them in source files (ADR 0014).

## Alternatives considered

- **A JavaScript expression string evaluated at runtime:** unsafe, and impossible to lint well.
- **A full rules engine (json-logic):** more than one watcher needs; a new dependency.

## Consequences

- Safe and fully testable. `all` is enough for this build; `any` can be added later with a test.
