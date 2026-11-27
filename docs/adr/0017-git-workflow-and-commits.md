# 0017. Git workflow and Conventional Commits, no AI attribution

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §14, §15

## Context

The repo (`github.com/Ch4seProjects/hawk`) is part of the submission, so its history should read cleanly. The author wants commit messages that describe only the change, with no AI credit lines. The GitHub CLI isn't installed, and the deadline is tight.

## Decision

- **Branches:** `main` plus one branch per milestone, named `<type>/m<N>-<slug>` (e.g. `chore/m0-foundations`, `feat/m1-types-seed`).
- **Commits:** Conventional Commits (`type(scope): summary`; types feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert). One commit per related batch of steps, as grouped in the milestone plan. A test lands in the same commit as the code it covers, or an earlier one. (Amended 2026-11-28.)
- **No AI attribution:** no `Co-Authored-By: Claude`, no "Generated with Claude Code". Enforced by `attribution` in settings, the `guard-commit-msg` hook and `merge-reviewer`.
- **Merging:** after `merge-reviewer` returns PASS, merge locally with `git merge --no-ff`, then push `main`. No PRs for now; PRs can be added later by installing `gh`.
- Claude asks before every commit, merge and push. Force-push is denied.

**Amended 2026-11-28:** "one commit per plan step" became "one commit per related batch". Reason: the deadline is close, and a commit plus a check-in after every step costs the user review time. A batch (for example, one schema with its seed files and tests) is still small enough to review.

## Alternatives considered

- **GitHub PRs per milestone:** better review trail, but needs `gh` and time.
- **Commit straight to `main`:** no review point.
- **One commit per plan step (the original rule):** finest history, but too many review stops for the deadline.

## Consequences

- `main` has one merge commit per milestone, making the build history easy to follow in the repo.
