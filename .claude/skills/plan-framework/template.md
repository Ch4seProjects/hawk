# Milestone N: <name>, plan

Status: **draft** | approved YYYY-MM-DD | done YYYY-MM-DD
Branch: `<type>/mN-<slug>`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone N

## Goal

- **Outcome:** one sentence, the observable result when this milestone is done.
- **Serves:** spec §14 row N; demo moments … (or "none directly").
- **Out of scope:** what this milestone deliberately leaves out, and which milestone picks it up.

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

Each step: test-writer → test-runner (red) → code-writer → test-runner (green) → documentation (if needed). Commit once per batch; check in once at the end of the milestone.

## 5. Acceptance criteria

Each criterion names how it is proven: a command and its expected result, or an observable outcome. No criterion without a check.

From spec §14:
- [ ] … — proven by: `…` → …

Always:
- [ ] `npm test`, `npm run typecheck`, `npm run lint` green (and `npm run verify` from M6)
- [ ] Every rule in scope has a test titled with its ID, committed before or with its code — proven by: `git log` order, test titles
- [ ] Decisions recorded as ADRs with spec updates
- [ ] merge-reviewer: PASS

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | … |
| Types | `npm run typecheck` | … |
| Lint | `npm run lint` | … |
| Answer key (from M6) | `npm run verify` | … |
| Container (if runtime files changed: `package.json`, `scripts/`, `app/`, `lib/`, Docker files) | `docker compose up` serves :3000; `docker compose run --rm app npm test` | … |
| Each acceptance criterion | its "proven by" check from §5 | ticked with evidence |

## 7. Open items

- …
