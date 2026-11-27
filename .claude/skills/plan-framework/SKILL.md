---
name: plan-framework
description: Plan and run one Hawk milestone the project's way - spec-driven, rule IDs, TDD with the test-writer/test-runner/code-writer agents, ADRs, a branch per milestone and a merge-reviewer gate. Use at the start of any milestone (1-9) or when asked to plan a chunk of work; writes docs/plans/milestone-N-<slug>.md from template.md.
argument-hint: "[milestone-number]"
---

# Plan and run a Hawk milestone

Milestone: **$ARGUMENTS** (from `docs/build-spec.md` §14). If no number was given, ask which one.

## 1. Understand
- Read the §14 row for the milestone, the rules it covers in §8, the related data model (§7), reader contract (§9), seed and answer key (§12), and the "Open for later" list in §16.
- Read the ADRs that touch those sections, and the previous milestone's plan to see what exists.
- List the **rule IDs in scope** and any spec gaps or contradictions.

## 2. Ask before deciding
- Batch the questions. Give a recommended option for each and say why. Don't assume structural choices (module boundaries, file names, data shapes, dependencies).
- Never add a dependency without naming it and saying why.
- Each answer that is a significant decision becomes an ADR plus a spec update (use the `documentation` agent).

## 3. Write the plan
Create `docs/plans/milestone-<N>-<slug>.md` from [template.md](template.md).
- **Goal:** one outcome sentence, the §14 row and demo moments it serves, and what is out of scope.
- **Steps:** every rule in scope gets a row in the TDD table: the red test (file and title starting with the rule ID), the green code (module), and the commit. Group steps into commit batches of related work; each batch is one reviewable commit.
- **Acceptance criteria:** each one names how it is proven (a command and its expected result, or an observable outcome). Rewrite any criterion that can't be checked.

## 4. Get approval
Show a short summary and wait for the user's explicit approval. Don't create the branch or write code before that.

## 5. Execute, step by step, committing per batch
1. `git switch -c <type>/m<N>-<slug>` from an up-to-date `main` (e.g. `feat/m2-lint`).
2. For each step, run the TDD loop (ADR 0016):
   1. **test-writer**: failing tests for the step's rule IDs.
   2. **test-runner**: confirm red, for the right reason.
   3. **code-writer**: minimum code to green; refactor.
   4. **test-runner**: full `npm test`, `typecheck`, `lint` green.
   5. **documentation**: ADR and spec edits if anything was decided or changed.
3. Commit once per **related batch** of steps, as grouped in the plan (Conventional Commits, no attribution; tests in the same or an earlier commit than their code; ask before each commit).
4. Check in with the user **once, at the end of the milestone**, before closing. Stop and ask sooner only when blocked: a spec gap or conflict, a needed dependency, or a test that can't go green without changing the plan.

## 6. Close
- **Verification:** fill in the plan's Verification table. Use **test-runner** for `npm test`, `typecheck`, `lint` (and `verify` from M6). If runtime files changed (`package.json`, `scripts/`, `app/`, `lib/`, Docker files), also run `docker compose up` (serves :3000) and `docker compose run --rm app npm test`. Tick each acceptance criterion with its evidence; any unmet criterion goes back through the TDD loop.
- **ux-reviewer** if the milestone touched UI.
- **merge-reviewer** on the branch; fix must-fix findings through the same loop until PASS.
- Ask the user, then `git merge --no-ff` into `main` with a `chore: merge milestone <N> <slug>` subject, and push when they approve.
- Set the plan's status line to done, with the date.
