#!/usr/bin/env node
// PreToolUse hook (Edit|Write) used in agent frontmatter: limits which paths an agent may edit.
// Usage:
//   node guard-agent-scope.mjs --agent test-writer --allow tests/,fixtures/
//   node guard-agent-scope.mjs --agent code-writer --deny tests/,fixtures/
// Paths are prefixes relative to the project root. Exit 2 = block; exit 0 = allow.
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : "";
};
const list = (s) => s.split(",").map((p) => p.trim()).filter(Boolean);
const agent = opt("agent") || "this agent";
const allow = list(opt("allow"));
const deny = list(opt("deny"));

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const ti = input.tool_input ?? {};
const filePath = ti.file_path ?? ti.notebook_path ?? "";
if (!filePath) process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const rel = path.relative(projectDir, path.resolve(projectDir, filePath)).split(path.sep).join("/");
const under = (prefix) => rel === prefix.replace(/\/$/, "") || rel.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`) || rel === prefix;

let reason = "";
if (rel.startsWith("..") || path.isAbsolute(rel)) {
  reason = `${rel} is outside the project.`;
} else if (allow.length && !allow.some(under)) {
  reason = `${agent} may only edit: ${allow.join(", ")}. "${rel}" is out of scope.`;
} else if (deny.some(under)) {
  reason = `${agent} may not edit: ${deny.join(", ")}. "${rel}" is out of scope.`;
}

if (reason) {
  process.stderr.write(`Blocked by guard-agent-scope: ${reason} (TDD roles, ADR 0016)\n`);
  process.exit(2);
}
process.exit(0);
