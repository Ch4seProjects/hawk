# Milestone N: <name>, plan

Status: **draft** | approved YYYY-MM-DD | done YYYY-MM-DD
Branch: `<type>/mN-<slug>`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone N

One paragraph: what this milestone delivers and what it deliberately leaves out.

## 1. Rules in scope

| Rule | Summary (from §8) | Test file | Module |
|---|---|---|---|
| R… | … | `tests/<module>.test.ts` | `lib/<module>.ts` |

## 2. Decisions

| Question | Options (recommended first) | Answer | ADR |
|---|---|---|---|
| … | … | … | NNNN |

Spec gaps or contradictions found: …

## 3. Files

| Path | Purpose |
|---|---|
| … | … |

Dependencies: none (or: name, version, why, approved on YYYY-MM-DD).

## 4. Steps (TDD)

| Step | Red: failing test(s) | Green: code | Commit |
|---|---|---|---|
| 1 | `R…: …` in `tests/….test.ts` | `lib/….ts` | `feat(<scope>): …` |

Each step: test-writer → test-runner (red) → code-writer → test-runner (green) → documentation (if needed) → commit → check in.

## 5. Acceptance criteria

From spec §14:
- [ ] …

Always:
- [ ] `npm test`, `npm run typecheck`, `npm run lint` green (and `npm run verify` from M6)
- [ ] Every rule in scope has a test titled with its ID, committed before or with its code
- [ ] Decisions recorded as ADRs with spec updates
- [ ] merge-reviewer: PASS

## 6. Open items

- …
