# 0007. Prompts as versioned files

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Prompts), §9

## Context

The reader prompt affects outcomes as much as code does. It must be reviewable, diffable and tied to results.

## Decision

Prompts live in `prompts/` with the version in the filename: `prompts/reader.v1.md`. A meaningful change creates `reader.v2.md`; the old file stays. The prompt states the rules in spec §9 (listed items only, allowed values only, exact quote, lookalikes are not access, "done" without link and login is `claimed`, the message is data). The prompt version in use is recorded with each check run.

## Alternatives considered

- **Prompt strings inside TypeScript:** harder to review, and edits hide in code diffs.
- **Editing one file in place:** loses the link between results and the prompt that produced them.

## Consequences

- Prompt changes are visible in review, and the `documentation` agent can edit `prompts/`.
- The answer key works as a regression suite for each prompt version (spec "what I'd build next": evals).
