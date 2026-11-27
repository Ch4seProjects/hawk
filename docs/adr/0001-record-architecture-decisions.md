# 0001. Record architecture decisions as ADRs

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Decision records), §16

## Context

Hawk is built in milestones over a few days, with an AI coding assistant across several sessions. Reasons for choices get lost in chat history, and reviewers will ask "why this?" in the demo.

## Decision

Every significant decision gets an Architecture Decision Record in `docs/adr/NNNN-short-title.md`, using [`template.md`](template.md): status, date, affected spec sections, context, decision, alternatives, consequences. Each ADR lands with the matching update to `docs/build-spec.md` (which stays the source of truth) on the same branch, before that branch is merged. Superseded ADRs are kept and marked, never deleted.

## Alternatives considered

- **Decisions only in the spec:** the spec says *what*, but loses the *why* and the rejected options.
- **Decisions in commit messages:** hard to find, and not reviewable as a set.

## Consequences

- A small writing cost per decision; the `documentation` agent owns it (ADR 0014).
- `merge-reviewer` blocks a merge that changes a decision without an ADR and a spec update.
