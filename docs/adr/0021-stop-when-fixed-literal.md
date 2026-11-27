# 0021. `stop_when` is a fixed literal

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §7 (Block), R31, R32; resolves §16 "`stop_when`"

## Context

The brief lists `stop_when` among the block fields ("stop on done or expiry"). In this build a block always stops on done (R31) or expiry (R32), so code never branches on the field.

## Decision

Keep the field with exactly one allowed value: `"stop_when": "done_or_expired"`, enforced by the zod schema (`z.literal("done_or_expired")`). It is documented as fixed in this build.

## Alternatives considered

- **Drop the field:** simpler, but differs from the brief's field list and would need explaining.

## Consequences

- Any other value fails schema validation. A future option (e.g. `"done_only"`) would come with a new ADR.
