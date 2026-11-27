# 0017. Git workflow and Conventional Commits, no AI attribution

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §14, §15

## Context

The repo (`github.com/Ch4seProjects/hawk`) is part of the submission, so its history should read cleanly. The author wants commit messages that describe only the change, with no AI credit lines. The GitHub CLI isn't installed, and the deadline is tight.

## Decision

- **Branches:** `main` plus one branch per milestone, named `<type>/m<N>-<slug>` (e.g. `chore/m0-foundations`, `feat/m1-types-seed`).
- **Commits:** Conventional Commits (`type(scope): summary`; types feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert). One commit per plan step.
- **No AI attribution:** no `Co-Authored-By: Claude`, no "Generated with Claude Code". Enforced by `attribution` in settings, the `guard-commit-msg` hook and `merge-reviewer`.
- **Merging:** after `merge-reviewer` returns PASS, merge locally with `git merge --no-ff`, then push `main`. No PRs for now; PRs can be added later by installing `gh`.
- Claude asks before every commit, merge and push. Force-push is denied.

## Alternatives considered

- **GitHub PRs per milestone:** better review trail, but needs `gh` and time.
- **Commit straight to `main`:** no review point.

## Consequences

- `main` has one merge commit per milestone, making the build history easy to follow in the repo.
