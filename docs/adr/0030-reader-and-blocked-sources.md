# 0030. Chat reader and blocked sources

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (Folder layout), §8 R15–R17, R33, §9, §12 (Answer key), §16

## Context

Milestone 4 builds the reader: the only code that fetches chat messages. The brief says it "only fetches the thread IDs in the block", and an unreadable source "is reported once as blocked. It is never reported as 'no change'." The spec leaves gaps. What happens to the other sources when one is blocked? What is "newer than `last_seen`" when two messages share a timestamp? Is an unknown thread (H-002's `T-104`) blocked or a different error? Who advances `last_seen`? What does "alert once" compare against? Is a check with a blocked source `ok` or `partial`? Spec §16 listed duplicate sources and the blocked check status as open. Rule 1 applies: the reader only fetches; code decides what a failure means.

## Decision

1. **Module shape.** `lib/reader.ts` exports exactly `SourceBlockedError`, `loadChat(seedDir)` and `readSources(chat, { sources, lastSeen, now })`. `loadChat` reads and zod-validates `threads.json` and `messages.json` and writes nothing. `readSources` is pure.
2. **One blocked source.** `readSources` reads each source separately and returns one result per source: `{ thread_id, status: "ok", messages }` or `{ thread_id, status: "blocked", reason }`. An internal `readThread` throws `SourceBlockedError`; `readSources` catches it for that source only. A blocked source never stops the others: at Mon 09:00, T-101 still returns M01 next to a blocked T-103.
3. **Unknown thread.** A thread ID not in `threads.json` throws the same `SourceBlockedError` with `reason: "not_found"`. A `forbidden` thread gives `reason: "forbidden"`. Both are treated the same: blocked, alert once.
4. **"Newer than `last_seen`".** A thread's messages are sorted by `timestamp`, then `id`. The reader returns those after the `last_seen` message with `timestamp <= now`. `last_seen` null or missing means from the start. A `last_seen` ID that is not in that thread throws a clear error (not a `SourceBlockedError`) instead of guessing (R34).
5. **Who advances `last_seen`.** Not the reader (R16). The M5 worker does, so R21 can hold back a message whose AI call failed.
6. **Duplicate sources.** Each listed source is read once, in first-listed order. Results keep that order, so `blocked_sources` is deterministic.
7. **Check status.** A check with any blocked source is `partial`, with the thread in `blocked_sources`. A `partial` check still counts as a check that ran for R33: `since` is the last check of any status. The answer key gains a per-slot `check_status`.
8. **"Alert once".** `lib/blocked.ts` (pure, separate from the reader) has `blockedSourceChanges(previousBlocked, results)`, returning `{ blocked, newlyBlocked, cleared }`. "Previous" is the last check's `blocked_sources`; there is no new history field. Code alerts on each `newlyBlocked`. A source that recovers and then fails again is a new episode and alerts again. `checkStatus({ blockedSources, aiFailed })` returns `partial` if either is set, else `ok`.

Signatures:

```ts
class SourceBlockedError extends Error { thread_id: string; reason: "forbidden" | "not_found" }
loadChat(seedDir: string): { threads: Thread[]; messages: ChatMessage[] }
readSources(chat, { sources: string[]; lastSeen: Record<string, string | null>; now: Date }): SourceResult[]
type SourceResult =
  | { thread_id: string; status: "ok"; messages: ChatMessage[] }
  | { thread_id: string; status: "blocked"; reason: "forbidden" | "not_found" }
blockedSourceChanges(previousBlocked: string[], results: SourceResult[]):
  { blocked: string[]; newlyBlocked: string[]; cleared: string[] }
checkStatus(input: { blockedSources: string[]; aiFailed: boolean }): "ok" | "partial"
```

`cleared` holds sources that were blocked last check and now either read ok or are no longer listed (v2 removes T-103).

## Alternatives considered

- **A separate `SourceNotFoundError` for unknown threads:** a second error type for the same outcome. Both mean "Hawk cannot read this source", and both must be blocked and alerted once.
- **Check status `ok` with a `blocked_sources` list:** an `ok` check that skipped a source looks like "no change" for that source, which the brief forbids.
- **The reader advances `last_seen`:** the reader would write state (breaks R16), and a message whose AI call failed would be marked seen (breaks R21).
- **A separate "alerted" flag in history:** a second record of a fact `blocked_sources` already holds, which can drift from it.
- **Alert only once ever, not once per episode:** a source that recovers and then breaks again would fail silently.

## Consequences

- **M5 worker:** calls `readSources` per check; advances `last_seen` only past messages whose AI step succeeded (R21); writes `{ at, block_version, status: checkStatus(...), blocked_sources }`; emits one `source_blocked` alert per `newlyBlocked` (wording per R37).
- **R33:** a `partial` check counts as a check, so it never shows as missed.
- **M8:** the blocked badge comes from the latest check's `blocked_sources`.
- **Answer key:** `check_status` per slot is `"partial"` Mon 16 09:00 through Wed 18 13:00 (T-103 blocked), `"ok"` from Wed 18 17:00, `null` for the skipped Thu 19 13:00 ([ADR 0025](0025-answer-key-per-check-slot.md), amended).
- Tests: `tests/reader.read.test.ts` (R15, R16), `tests/reader.blocked.test.ts` (R17), `tests/blocked.test.ts` (R17), `tests/reader.answer-key.test.ts` (all 17 slots).
