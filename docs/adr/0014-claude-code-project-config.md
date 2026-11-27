# 0014. Claude Code project config (agents, skills, settings, hooks)

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** §6 (AI dev tooling); resolves §16 "Claude Code setup"

## Context

The build is done with Claude Code across several sessions. The workflow (spec-driven, rule IDs, TDD, ADRs, "AI reads, code decides") must hold in every session, and the hard rules should be enforced, not just written down. Checked against current Claude Code docs (2026-11-27): custom commands are now part of skills; subagents support tool limits and their own hooks; commit credits are controlled by `attribution`.

## Decision

- **`CLAUDE.md`:** short. Project summary, stack, commands, hard rules, workflow, and pointers to the docs. It imports `@AGENTS.md` (Next.js version notes).
- **`.claude/settings.json`:**
  - `attribution: { commit: "", pr: "" }`
  - **allow:** npm run/test, vitest, tsc, eslint, read-only git (`status`, `diff`, `log`, `show`; not `branch`, which can delete), `docker compose`
  - **ask:** `npm install` / `npm i` / `npm uninstall`, `git commit` / `merge` / `push`, and PowerShell `Remove-Item`
  - **deny:** reading `.env` / `.env.*` (except `.env.example`), `git push --force` / `-f`, `rm -rf`
  - Every command rule exists as both `Bash(...)` and `PowerShell(...)`: on Windows, Claude Code runs commands through its PowerShell tool, and the docs don't say whether Bash rules cover it.
- **Hooks** (`.claude/hooks/*.mjs`, plain Node, no dependencies, exit code 2 blocks with a reason):
  - `guard-hard-rules`: no argument-less `new Date()` or `Date.now()`, no `eval` / `new Function`, no write/send functions in the reader, no API key or `NEXT_PUBLIC_` key.
  - `guard-commit-msg`: Conventional Commits, no `Co-Authored-By` or "Generated with Claude" lines. It runs on every `Bash|PowerShell` call and filters for `git commit` inside the script; it reads `-m`/`-am`/`--message`, heredocs and PowerShell here-strings (not `-F <file>`).
  - `guard-agent-scope`: per-agent path limits.
- **Agents** (`.claude/agents/`):
  - `test-writer` (edits only `tests/`, `fixtures/`)
  - `code-writer` (blocked from `tests/`, `fixtures/`)
  - `test-runner` (no edits, Haiku)
  - `documentation` (edits only `docs/`, `README.md`, `prompts/`)
  - `ux-reviewer` and `merge-reviewer` (read-only; merge-reviewer never merges)
- **Skills** (`.claude/skills/`):
  - `plan-framework`: milestone plan procedure and template, including the TDD loop.
  - `design-system`: UI tokens and rules; loads for `app/**`. Baseline v1 (2026-11-28) adds UI/UX practice rules adapted from `frontend-design` and `ui-ux-pro-max` (neither installed); visual direction is pending a reference site and will get its own ADR.
- Deliberately not added: hooks that run tests on every edit or at the end of a turn (red tests are expected during TDD), and session-start context.

## Alternatives considered

- **Rules only in `CLAUDE.md`:** easy to drift from; hooks make the hard rules mechanical.
- **`.claude/commands/` instead of skills:** still works, but skills are the current format and can include supporting files.

## Consequences

- Known gap: an agent with Bash could still change files through shell commands. The scope hooks cover the edit tools, and `merge-reviewer`'s git-history check is the backstop.
- Hooks run through Git Bash on Windows and natively on Mac/Linux.
- The hooks fail open: if their input can't be parsed, they exit 1, which doesn't block. This is deliberate, so a change in the hook input format can't block every edit; `merge-reviewer` is the backstop.
- `Read(!.env.example)` in `deny` follows the documented `!` carve-out; `.env.example` stays readable either way.
