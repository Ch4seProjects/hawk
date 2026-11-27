# 0023. Strict block schema; lint reads raw JSON

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §6 (Validation), §7 (Block, Vague block), R1–R9

## Context

[ADR 0003](0003-zod-shared-schemas.md) gives every data shape one zod schema. Blocks are used in two ways. The worker runs live blocks and must be able to trust every field. Lint (Milestone 2) checks drafts like H-002 ([ADR 0022](0022-vague-demo-block.md)) and must return **all** failures in plain English for the coordinator (R9). Rules R2–R8 (expiry after `now`, vague words, 1–3 sources, known people) are not shape questions, and zod's error text ("expected string, received undefined") is not written for a coordinator.

## Decision

- `BlockSchema` in `lib/schemas/block.ts` is **strict**: `z.strictObject`, the complete §7 shape, no unknown keys.
- It checks **shape only**: types, enums, literals and required fields. It does **not** check R2–R8 semantics.
- Blocks that run are parsed with `BlockSchema`.
- Lint (M2) reads the **raw JSON**, not a parsed block, so it can collect every reason and word each one in plain English (R9).
- H-002 fails `BlockSchema` **only** because `expires_on` is missing. A `seed:` test asserts exactly that.

## Alternatives considered

- **One strict schema for everything, lint included:** lint would stop at the failed parse, with no block left to run R2–R8 on, and the reasons it could give would be zod's technical wording.
- **An all-optional schema everywhere:** lint could parse anything, but the worker could no longer trust that fields exist.

## Consequences

- The worker and code checks can rely on complete, typed blocks.
- Lint repeats some presence checks (R1) that the schema also does; that is the price of plain-English reasons.
- If H-002 changes, the "fails only on `expires_on`" test changes with it.
