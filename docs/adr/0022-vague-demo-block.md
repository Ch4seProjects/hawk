# 0022. Vague demo block H-002

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §12, §13 (demo moment 1), R1–R9; resolves §16 "Vague block"

## Context

Demo moment 1 ("a vague request rejected") must show lint returning **all** failures with plain-English reasons (R9), and still be readable on screen in about 30 seconds.

## Decision

Seed a block `H-002` at `data/seed/blocks/H-002.v1.json`, status `draft`, that never goes live:

| Field | Value | Fails |
|---|---|---|
| `request` | "Keep an eye on the mobile apps for me." | — (the request is never linted) |
| `goal` | "Keep an eye on the apps and follow up soon." | R4 (vague phrases: keep an eye, follow up, soon) |
| `expires_on` | missing | R1 (required field), R2 (expiry required) |
| `sources` | `["T-101","T-102","T-103","T-104","mobile release"]` | R3 (5 entries, max 3), R3 (`mobile release` is not a thread ID) |
| `items` | one item `apps` with a single value `ready` | R5 (needs ≥ 2 values) |
| `done_when` | `{ "all": [ { "item": "website", "is": "ready" } ] }` | R6 (undefined item) |

All other fields are valid, so the reasons stay focused. Expected result: about 7 reasons, all returned in one lint run.

## Alternatives considered

- **Fail every lint rule (add R7, R8):** about 10 reasons; more thorough, but noisier on screen.

## Consequences

- Milestone 2's lint tests use H-002 as the R9 "returns all reasons" case.
- Open (Milestone 8): whether and where a `draft` block appears on the dashboard.
