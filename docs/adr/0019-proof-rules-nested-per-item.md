# 0019. Proof rules nested per item

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §7 (Block), R1, R5, R6, R7, R24, R25; resolves §16 "Proof rules shape"

## Context

The spec draft had each item's `allowed` list plus one shared top-level `proof_rules`. The brief says each item has "a fixed list of allowed values, and a proof rule per value". With two separate structures, lint has to cross-check them, and every item must share the same rules.

## Decision

Each item holds a `values` map; **its keys are the allowed list**, and each value maps to its proof rule:

```json
"items": {
  "iphone": {
    "label": "iPhone app",
    "values": {
      "in_review":    { "requires": [] },
      "link_only":    { "requires": ["url"] },
      "access_ready": { "requires": ["url", "login"] },
      "claimed":      { "requires": [] },
      "confirmed":    { "author_in": ["u_maya"] }
    }
  }
}
```

A proof rule may have `requires` (a list of `url` and/or `login`) and/or `author_in` (person IDs). The top-level `proof_rules` field is removed.

## Alternatives considered

- **Keep the top-level `proof_rules`:** less nesting, but every item must share rules, and lint needs a key cross-check.

## Consequences

- **R1** drops `proof_rules` from the required fields.
- **R5** becomes "every item has ≥ 2 values, each with a valid proof rule".
- **R6** and **R24** read the keys of `items.<name>.values`.
- **R7** finds `author_in` inside the values.
- The vague block's "item with no proof rules" becomes "an item with only one value" (ADR 0022).
