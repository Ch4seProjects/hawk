# 0026. Lint contract: pure function, structured reasons

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §8 R1–R9

## Context

Milestone 2 builds lint. It reads a block's raw JSON ([ADR 0023](0023-strict-block-schema-lint-reads-raw.md)) and must return **all** failures in plain English for the coordinator (R9). H-002 must give exactly seven reasons ([ADR 0022](0022-vague-demo-block.md)). R2 needs `now`, and R7 needs the people list. Logic never reads real time ([ADR 0009](0009-simulated-clock-now-parameter.md)). Raw JSON can hold any value, so lint has to cope with wrong types as well as missing fields.

## Decision

- **Signature:** `lintBlock(raw: unknown, ctx: { now: Date; people: Person[] }): LintReason[]`. An empty list means the block passes.
- **Pure:** lint reads no files and no clock. The caller passes `now` and `people` in.
- **Reason shape:** `LintReason = { rule, field, message }`.
  - `rule` is `"R1"` to `"R8"`.
  - `field` is a dotted path, e.g. `goal`, `sources.4`, `items.apps.values`, `done_when.all.0.item`.
  - `message` is plain English and names the offending value, e.g. it contains `"mobile release"`.
- **Never throws**, for any JSON value (`null`, a string, an array, `{}`).
- **Basic types are R1.** A field that is missing or of the wrong basic type gives one R1 reason, e.g. "`items` is missing or not an object". The types:
  - `id`, `request`, `goal`: non-empty strings (whitespace-only counts as empty; the same for an item's `label` under R5). `expires_on`: a string (its date is checked by R2).
  - `version`: a positive integer.
  - `sources`, `people_who_count`, `alert_on`: arrays.
  - `items`, `check_times`: objects.
  - `done_when`: an object with a non-empty `all` array of `{ item, is }` string pairs. So a malformed `done_when` is R1, and R6 only checks references.
- **Dependent rules are skipped** when their field failed R1. Example: if `items` is not an object, R5 and R6 do not run. R2 is the one exception: it states that `expires_on` is required, so a missing `expires_on` gives R1 **and** R2 (as in H-002). A present `expires_on` of the wrong type gives R1 only.
- **Item-level shape is R5**, not R1: an item that isn't an object, `values` missing or not an object, or `label` missing or empty. R1 covers top-level fields only.
- **Not checked:** duplicate entries in `sources` or `alert_on`.
- **Order:** by rule (R1 to R8), then by field order in the block (R1's list order, the same as §7); within a list, by index. H-002 gives rules `[R1, R2, R3, R3, R4, R5, R6]` with fields `expires_on`, `expires_on`, `sources`, `sources.4`, `goal`, `items.apps.values`, `done_when.all.0.item`.

## Alternatives considered

- **Plain strings as reasons:** hard to test without matching exact wording, and the UI can't group reasons by rule or field.
- **Lint reads the block, people and clock files itself:** impure, with a hidden clock read. Breaks [ADR 0009](0009-simulated-clock-now-parameter.md) and makes tests need files.
- **Throw on bad types:** gives one problem at a time, which breaks R9.

## Consequences

- Tests assert `rule` and `field` exactly, and only check that `message` names the value. Wording can change without breaking tests.
- The order is stable, so tests and the M8 edit screen show reasons the same way every time.
- R1 repeats type checks that `BlockSchema` also does. That is the cost of plain-English reasons ([ADR 0023](0023-strict-block-schema-lint-reads-raw.md)).
- Rule details (dates, phrases, check times) are in [ADR 0027](0027-lint-rule-details.md).
