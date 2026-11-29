# Milestone 9: README, write-up and rehearsal, plan

Status: **done 2026-11-29** (approved 2026-11-29: the user confirmed the brief's nine leans, "go with the leans, proceed with M9"; dry run with the real AI passed all seven moments; merge-reviewer PASS after one round of factual fixes; merged to `main` with `--no-ff` and tagged `v1.0.0`; the user's timed rehearsal stays open until Wed 2026-12-02)
Date: 2026-11-29
Branch: `docs/m9-readme-demo`
Source of truth: [`docs/build-spec.md`](../build-spec.md) §14 Milestone 9, §12 "README must explain", §13 demo script, §15 deliverables
Deadline context: submit by end of Sun 2026-11-29 (README and write-up); demo Wed 2026-12-02 (script and rehearsal can follow)

## Goal

- **Outcome:** a stranger can clone the repo, run `docker compose up`, and understand from the README what Hawk does, what the data and answer key are, how each trap is caught and what is simulated; the half-page write-up and a click-by-click demo script are ready; one full dry run of the demo has passed.
- **Serves:** spec §14 row 9 ("One command runs it; demo fits 15 min"); §15 deliverables; all seven demo moments (rehearsed).
- **Out of scope:** new features, and the known UI limits in spec §16 (left by the user's choice). Code changes only if the rehearsal finds a demo-breaking bug (then TDD as usual).

## 1. Rules in scope

None new. The README and demo script describe R1–R39 as built; the rehearsal exercises them end to end.

## 2. Decisions

All nine confirmed by the user on 2026-11-29 ("go with the leans").

| # | Question | Answer | ADR |
|---|---|---|---|
| 1 | README shape | Full rewrite, about two screens, linking the spec for depth: what Hawk is · run it · 5-minute tour of the 7 moments · how it works · the data (why each field exists, what was left out) · answer key and traps (M02, M03, M04, M06, M07, M05 vs M08, each with its rule) · what's simulated · real AI (live command, 16/17) · tests and verify · limits | — |
| 2 | Write-up location | `docs/write-up.md`, linked from the top of the README, at most 350 words | — |
| 3 | One question for the manager | "Who besides you may confirm access (e.g. a QA lead), or is it only you?" (it tests R27, the strictest rule) | — |
| 4 | What I'd build next | Top three: evals (answer key as a regression suite on every prompt change), real read-only Slack, real alert delivery; one line pointing to spec §16 limits | — |
| 5 | Demo AI | Real (`HAWK_AI=real`), mock as the fallback (restart the dev server with `HAWK_AI=mock`) | — |
| 6 | Demo script | `docs/demo-script.md`: clicks per moment, what to say, timings, fallback; spec §13 keeps the outline and links it | — |
| 7 | Rehearsal | I do a browser dry run with the real AI and fix what breaks; the user rehearses once with a timer | — |
| 8 | New code | None unless the rehearsal finds a demo-breaking bug | — |
| 9 | Submission marker | Git tag `v1.0.0` on the submission merge commit, pushed | — |

No ADR: these are documentation and process choices, not design decisions. Spec updates: §13 links the demo script and notes the real-AI default with mock fallback; §15 ticks the deliverables.

Spec gaps found: §13 "Before the call" says `HAWK_AI=real` with mock ready; matches decision 5.

## 3. Files

| Path | Purpose |
|---|---|
| `README.md` | Full rewrite |
| `docs/write-up.md` | Half-page write-up |
| `docs/demo-script.md` | Click-by-click demo with talk track and fallback |
| `docs/build-spec.md` | §13 link, §15 ticks |

Dependencies: none.

## 4. Steps

| Step | Work | Commit |
|---|---|---|
| A | this plan | `docs: plan milestone 9 readme and demo` |
| B | README rewrite; every command in it run as written; fresh clone + `docker compose up` | `docs: rewrite the readme` |
| C | write-up | `docs: add the write-up` |
| D | demo script, spec §13 sync | `docs: add the demo script` |
| E | browser dry run with the real AI; fixes if needed (TDD); result recorded here | `docs: record the rehearsal` |
| F | merge-reviewer, merge, push, tag `v1.0.0` | `chore: merge milestone 9 readme and demo` |

Order for the deadline: B and C first, then merge and tag; D and E may follow before Wednesday.

## 5. Acceptance criteria

From spec §14:
- [x] One command runs it — proven by: a fresh clone in a scratch folder, `docker compose up`, `GET /` → 200
- [ ] Demo fits 15 min — proven by: the user's timed rehearsal (recorded in §6)

Also:
- [x] Every command in the README runs as written — proven by: running each one (§6)
- [x] The README covers each §12 "README must explain" item and §15's list — proven by: checklist in §6
- [x] The write-up has all four parts and is at most 350 words — proven by: word count
- [x] The dry run reaches all seven moments with the real AI — proven by: the rehearsal notes in §6

Always:
- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run verify` green
- [x] merge-reviewer: PASS (2026-11-29, second run; the first found four factual errors, fixed in fb5a6fb)

## 6. Verification (at close, before merge-reviewer)

| Check | Command or action | Result |
|---|---|---|
| Unit tests | `npm test` | 48 files, 1713 passed |
| Types | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Answer key | `npm run verify` | 17/17 (mock); 16/17 real, recorded in M7 |
| Fresh clone | clone to scratch, `docker compose up`, `GET /` | 200, no `.env`: dashboard with Needs attention and the dev panel (2026-11-29) |
| README commands | each command run as written | `npm run reset`, `npm run check -- --at …`, `npm run verify`, `npm test`, typecheck, lint, the dev server and `docker compose up` all ran. Found: `npm run check` after a reset runs nothing until H-001 is approved, and the tour lacked the approval step; both fixed (1027a43) |
| README coverage | §12 and §15 items | why each field exists and what was left out (The data); the answer key; traps M02, M03, M04, M06, M07, M05 vs M08 with rules; what's simulated; one command |
| Write-up | word count, four parts | 349 words; what the AI does, what the code does, what I'd build next, one question |
| Dry run | browser, real AI, seven moments | all seven passed (2026-11-29). Corrections to the script: M08 is read at Fri 13:00, not 09:00; with the real AI M07 gives no reading (the model ignores it); the Run until control is a select plus a button |
| Timed rehearsal | the user | pending, before Wed 2026-12-02 |

## 7. Open items

- The user's timed rehearsal (the demo fits 15 min), before Wed 2026-12-02.
- merge-reviewer PASS; merge, push and tag `v1.0.0` with the user's approval.
