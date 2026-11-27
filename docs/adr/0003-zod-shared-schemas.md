# 0003. zod schemas shared by code and tests

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (Validation), §7, R20

## Context

Blocks, messages, history and AI readings are JSON. Code must reject anything malformed, especially AI output (R20), and tests need the same definitions as the code.

## Decision

Use **zod 4.6** (`import * as z from "zod"`). Each data shape (person, thread, message, block, history, clock, reading) has one schema in `lib/`; TypeScript types come from `z.infer`. Seed files, state files and AI output are parsed through these schemas. The real reader passes the reading schema to the SDK's structured-output helper (ADR 0006).

## Alternatives considered

- **Hand-written types + JSON Schema (ajv):** two definitions that can drift apart.
- **TypeBox / Valibot:** fine, but zod has the SDK helper (`zodOutputFormat`) we need.

## Consequences

- One definition per shape; the seed is validated in Milestone 1.
- Schema-level checks (shapes, literals) are separate from lint rules R1–R9, which need plain-English messages for the coordinator.
