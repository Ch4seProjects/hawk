# 0020. R30: lookalikes are blocked by proof rules

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** R30, R25–R27, §9; resolves §16 "R30 wording"

## Context

R30 said "submitted for review" and other `not_counted` lookalikes never produce `access_ready` or `confirmed`. But code never reads the `not_counted` phrases; they are only passed to the AI. Matching them in code would be brittle ("with Apple for review" doesn't match "submitted for review").

## Decision

R30 is reworded: *"Lookalikes never reach `access_ready` or `confirmed`. This is enforced by the proof rules (R25–R27), not by matching `not_counted` text; `not_counted` is passed only to the AI as guidance."*

A message with no URL and login can never become `access_ready`, and only Maya's own message can become `confirmed`, so even a fooled AI can't turn a lookalike into progress. R30's tests feed lookalike readings (M02, M03, and adversarial readings claiming `access_ready` / `confirmed`) through the checks and assert neither state results.

## Alternatives considered

- **Code also rejects quotes containing a `not_counted` phrase:** fuzzy, brittle and redundant with the proof rules.

## Consequences

- The rule describes what code actually enforces, which is what the demo shows.
