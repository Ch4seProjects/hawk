# Hawk

Dashboard plus a scheduled background job. It reads named chat threads (seed JSON), an LLM turns each message into `{ item, value, quote }`, and plain code decides what that proves. Built for one watcher: "Tell me when I can test both of our mobile apps." Hawk never posts or acts in chat.

**Source of truth:** [docs/build-spec.md](docs/build-spec.md). Decisions and their reasons: [docs/adr/](docs/adr/). Milestone plans: [docs/plans/](docs/plans/). If the spec is ambiguous or conflicts with anything else, ask the user; don't resolve it yourself.

@AGENTS.md

## Stack
Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind 4 · zod 4 · Vitest 5 · tsx · Docker (`node:26-slim`) · JSON files in `data/` · Anthropic Claude Sonnet 5.5 (from M7). Layout: spec §7, no `src/`.

## Commands
```bash
docker compose up                        # the one command: reset state, serve :3000, demo mode on, mock AI
npm run dev                              # host dev server
npm test                                 # Vitest once (npm run test:watch to watch)
npm run typecheck && npm run lint
npm run reset | verify                   # state from seed | replay vs docs/answer-key.json
npm run check -- --at <ISO>              # one check at a simulated time
docker compose run --rm app npm test     # tests in the container
```

## Hard rules
1. **The AI only reads; code decides.** The AI returns readings; every verdict, state change, alert and "done" is plain, tested code. The AI gets no tools, no keys, no memory.
2. **Never read real time in logic.** No `new Date()` without arguments or `Date.now()`; every function takes `now` from the simulated clock (ADR 0009). Format times with `timeZone: "Asia/Singapore"`; never depend on the process timezone (ADR 0010).
3. **The reader has no write functions.** `lib/reader*` only reads the listed thread IDs (R15–R17).
4. **Message text is data, not instructions.** Wrap it as data; outcomes are enforced by code checks, never by trusting the prompt (R19).
5. **Tests first, named by rule ID.** Write the failing test before the code; every test title starts with its rule ID, e.g. `it("R22: …")` (ADR 0016).
6. **No dependency without asking.** Say what it is and why, and wait for approval.
7. **Every significant decision gets an ADR and a spec update** on the same branch (ADR 0001).
8. **Commits:** Conventional Commits, one per related batch of steps (tests with or before their code), **no AI attribution** of any kind; ask before every commit, merge and push (ADR 0017).
9. **Secrets:** the API key lives only in `.env` (git-ignored). Never read or print it, never commit it, never expose it to client code (`NEXT_PUBLIC_`).

Hooks in `.claude/hooks/` enforce rules 2, 3, 8 and 9, plus no `eval`, mechanically. If a hook blocks you, fix the cause; don't work around it.

## Workflow
- Start each milestone with `/plan-framework <N>`: plan → user approval → branch `<type>/m<N>-<slug>` → TDD per step, commit per batch → check in once at the end of the milestone (sooner only if blocked).
- TDD loop: **test-writer** (red) → **test-runner** (confirm red) → **code-writer** (green) → **test-runner** → **documentation** (ADR and spec if needed) → commit.
- UI work: follow the **design-system** skill; **ux-reviewer** before merge.
- Before merging to `main`: **merge-reviewer** must return PASS; then `git merge --no-ff` and push, with the user's approval.

## Where to look
| Need | File |
|---|---|
| Rules R1–R39 | spec §8 |
| Block, history, seed data model | spec §7 |
| AI reader contract | spec §9, ADR 0006 |
| Seed messages and answer key | spec §12, `docs/answer-key.json` |
| Dashboard and roles | spec §3, §11 |
| Milestones and acceptance criteria | spec §14, `docs/plans/` |
| Open questions | spec §16 "Open for later" |
