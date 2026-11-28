# 0032. Code checks and verdicts for each reading

- **Status:** Accepted
- **Date:** 2026-11-28
- **Spec:** §7 (History), §8 R22–R30

## Context

R22–R30 list the checks code runs on each AI reading, and "the first failure decides". The spec leaves gaps. R25 and R26 only say what happens when `access_ready` fails its proof rule, not other values. R28 says `claimed` never overwrites `access_ready` or `confirmed`, and `confirmed` is final, but names no verdict or reason. R29 defines the repeat fingerprint per seed value, not per rule, and doesn't say where the old fingerprint comes from. Rule 1 applies: these are verdicts, so they are plain, tested code.

## Decision

`checkReading` in `lib/checks.ts` is pure. It takes the reading, the message, the block, the item's `current` value and its `currentFingerprint`. Checks run in this order. Any failure decides the verdict, except a downgrade: it is **not final**. Step 5 changes the candidate value to `claimed`, and steps 6 and 7 run on that value (user decision, 2026-11-28).

| # | Check | Fails → verdict (`reason`) |
|---|---|---|
| 1 | R22 quote appears in the message text (whitespace-normalised) | `rejected` (`quote_not_found`) |
| 2 | R23 author in `people_who_count` | `rejected` (`author_not_counted`) |
| 3 | R24 item exists and value is a key of its `values` | `unclear` (`value_not_allowed`) |
| 4 | R27 `author_in` includes the author | `rejected` (`confirm_requires_manager`) |
| 5 | R25/R26 every `requires` entry found | candidate value becomes `claimed` if the item allows it, and checks go on; else `unclear` (`proof_missing`) |
| 6 | R28 no backsliding (on the candidate value) | `rejected`: `would_downgrade` (`claimed` over `access_ready` or `confirmed`; wins over `duplicate`), or `confirmed_is_final` (anything else over `confirmed` that is not an exact duplicate) |
| 7 | R29 not a repeat (on the candidate value) | `duplicate` |
| — | all passed | `accepted`, or `downgraded_to_claimed` if step 5 changed the value |

So `access_ready` without a login over `access_ready` or `confirmed` → `rejected` (`would_downgrade`), and a downgraded reading over `claimed` → `duplicate`.

- **Detection.** URL and login are found in the **message text**, never the quote ([ADR 0018](0018-url-and-login-detection.md)). M05 has a URL but no login, so `access_ready` from M05 would be downgraded.
- **Fingerprint (R29).** Taken from the value's proof rule: `requires` includes `"url"` → the first URL in the message; `author_in` → the author; no rule → the value alone. So M02 and M03 (`in_review`, no rule) share a fingerprint and M03 is `duplicate`.
- **Stored fingerprint.** `ItemState` gains an optional `fingerprint: string`, set whenever a value is stored. R29 compares value and fingerprint with `current` and `currentFingerprint`, without re-reading the old message.
- **Repeats of `confirmed`.** Over `confirmed`, only an exact duplicate (same value **and** same fingerprint) is `duplicate`. Anything else is `rejected` (`confirmed_is_final`), including a `confirmed` with a different fingerprint; a `claimed` is `would_downgrade`.
- **Narrow backsliding.** R28 blocks only what the spec names: `claimed` over `access_ready`/`confirmed`, and changes to `confirmed`. Other moves back, such as `in_review` over `link_only` or `access_ready`, are accepted.
- **Lookalikes (R30)** are caught by checks 4 and 5, not by matching `not_counted` text ([ADR 0020](0020-r30-enforced-by-proof-rules.md)).
- **No state change** for `rejected`, `unclear` or `duplicate`. Seed results: M02 `in_review` accepted, M03 duplicate, M05 `link_only`, M06 `claimed` ×2, M07 Kim's `confirmed` rejected (`confirm_requires_manager`), M08 and M10 `access_ready`, M09 and M11 `confirmed`.

## Alternatives considered

- **A downgrade ends the checks:** `access_ready` without a login would then store `claimed` over `access_ready` (breaks R28), and the same downgrade twice would alert twice (breaks R29).
- **R28 as `duplicate`:** it is not a repeat. The value differs, and history would hide that a backslide was blocked.
- **R28 as `unclear`:** the reading is clear; code refuses it on purpose. `rejected` with a named reason says so.
- **Match `not_counted` text in code:** already rejected by [ADR 0020](0020-r30-enforced-by-proof-rules.md); wording varies and proof rules already stop lookalikes.
- **Recompute the old fingerprint from the stored proof:** `ProofRef` holds the quote, not the full message text, so the URL may be missing. Storing the fingerprint is simpler and exact.

## Consequences

- One test per rule and reason in `tests/checks.test.ts`; every adversarial fixture runs in `tests/checks.adversarial.test.ts`.
- `lib/apply.ts` turns verdicts into item states, observations and alerts ([ADR 0033](0033-history-alerts-and-worker.md)).
- Spec §7 adds `fingerprint` to `ItemState`; §8 R22–R29 gain the reasons.
