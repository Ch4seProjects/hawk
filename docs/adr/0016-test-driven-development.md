# 0016. Test-driven development with rule-ID tests

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §8 (every rule gets a test, named by ID), §14

## Context

The brief judges "the rules are right: no false done, no repeat alerts, no guessing". Spec §8 numbers every rule. Writing the test first proves each rule is actually enforced, and lets the AI coding assistant work against a clear target.

## Decision

- **Loop, per rule or behaviour:**
  1. `test-writer` writes a failing test.
  2. `test-runner` confirms it fails for the right reason (red).
  3. `code-writer` writes the minimum code to pass it.
  4. `test-runner` confirms all tests pass (green).
  5. Refactor if needed.
  6. `documentation` updates the spec or ADRs if a decision changed.
  7. `merge-reviewer` reviews before merge.
- **Naming:** every test title starts with its rule ID, e.g. `it("R22: rejects a quote not found word for word")`. Tests without a rule (tooling, schemas) start with a short area tag, e.g. `schema:`.
- **Role limits:** `test-writer` may edit only `tests/` and `fixtures/`; `code-writer` may not edit them (agent-scope hook, ADR 0014).
- **History:** the failing test is committed before or together with the code that makes it pass; `merge-reviewer` checks this in `git log`.
- **Check-ins and commits:** the loop above still runs for every step. Check-ins with the user happen once per milestone: at plan approval, then with the finished branch. Claude checks in sooner only when blocked: a spec gap or conflict, a dependency it needs, or a test that can't go green without changing the plan. Commits are per batch of steps ([ADR 0017](0017-git-workflow-and-commits.md)). (Amended 2026-11-28.)
- **Plans:** every milestone plan (via the `plan-framework` skill) states a goal (outcome, the §14 row and demo moments served, out of scope), lists rule IDs in scope and the order of red/green steps, gives acceptance criteria that each name how they are proven, and closes with a Verification table (tests, typecheck, lint, `verify` from M6, Docker when runtime files changed) filled in before merge-reviewer runs. (Amended 2026-11-28.)

## Alternatives considered

- **Tests after code:** faster at first, but rules can end up "tested" by whatever the code already does.

## Consequences

- No hooks run tests automatically, because red tests are expected mid-loop.
- `npm test` drops `--passWithNoTests` in Milestone 1.
