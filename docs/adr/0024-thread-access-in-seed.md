# 0024. Thread access is a field in the seed

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (Threads), R15, R17

## Context

T-103 (#leads-private) is in H-001's `sources`, but the reader may not read it. M04 ("Between us, iOS is basically done.") is posted there and must never be read (§12). In a real chat tool the API would refuse with a 403. Hawk reads seed JSON, so something in the build has to say which threads are off limits.

## Decision

- Each thread in `data/seed/threads.json` has `access: "allowed" | "forbidden"`, checked by `ThreadSchema` in `lib/schemas/chat.ts`.
- T-101 and T-102 are `"allowed"`; T-103 is `"forbidden"`.
- The reader (Milestone 4) throws `SourceBlockedError` for a `forbidden` thread, without returning any of its messages. This simulates an API 403. What code does next is R17 (recorded as blocked, alert once).

## Alternatives considered

- **A hard-coded allowlist in the reader:** ties code to seed data, and tests can't give the reader a different set of threads without changing code.

## Consequences

- Tests can make any thread forbidden by changing fixture data.
- The README's "what's simulated" list should name this field as the stand-in for chat permissions.
