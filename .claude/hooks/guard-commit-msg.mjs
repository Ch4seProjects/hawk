#!/usr/bin/env node
// PreToolUse hook (Bash|PowerShell): checks `git commit` messages.
// Rules (ADR 0017): Conventional Commits subject; no AI attribution lines.
// Exit 2 = block (stderr is shown to Claude); exit 0 = allow.
import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const cmd = String(input.tool_input?.command ?? "");
if (!/\bgit\b(\s+-\S+(\s+\S+)?)*\s+commit\b/.test(cmd)) process.exit(0);

// Collect the message from -m/--message args, bash heredocs and PowerShell here-strings.
const parts = [];
// -m, combined short flags such as -am, or --message.
for (const m of cmd.matchAll(/(?:^|\s)(?:-[a-zA-Z]*m|--message)(?:\s+|=)(?:"((?:[^"\\`]|\\.|`.)*)"|'([^']*)')/g)) {
  const value = m[1] ?? m[2] ?? "";
  // "$(cat <<'EOF' ...)" is a heredoc wrapper; its text is collected by the heredoc pattern below.
  if (!value.trimStart().startsWith("$(")) parts.push(value);
}
for (const m of cmd.matchAll(/<<-?\s*['"]?(\w+)['"]?\r?\n([\s\S]*?)\r?\n\s*\1\b/g)) parts.push(m[2]);
for (const m of cmd.matchAll(/@(['"])\r?\n([\s\S]*?)\r?\n\1@/g)) parts.push(m[2]);

// No inline message (e.g. --amend --no-edit, or -F file): nothing to check here.
if (parts.length === 0) process.exit(0);

const message = parts.join("\n\n");
const subject = message.trim().split(/\r?\n/)[0] ?? "";
const problems = [];

const types = "feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert";
if (!new RegExp(`^(${types})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.*$`).test(subject)) {
  problems.push(
    `Subject "${subject}" is not a Conventional Commit. Use "type(scope): summary" with type one of ${types.replaceAll("|", ", ")}; scope is optional, lowercase.`,
  );
}
if (subject.length > 100) problems.push(`Subject is ${subject.length} characters; keep it under 100.`);
if (/co-authored-by\s*:/i.test(message)) problems.push("Remove the Co-Authored-By line: commits carry no AI attribution.");
if (/generated (with|by) \[?claude/i.test(message) || message.includes("\u{1F916}")) {
  problems.push('Remove the "Generated with Claude" line: commits carry no AI attribution.');
}

if (problems.length) {
  process.stderr.write(`Blocked by guard-commit-msg:\n- ${problems.join("\n- ")}\n`);
  process.exit(2);
}
process.exit(0);
