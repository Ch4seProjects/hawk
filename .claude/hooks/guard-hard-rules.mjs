#!/usr/bin/env node
// PreToolUse hook (Edit|Write): blocks edits that break Hawk's hard rules.
// See CLAUDE.md and docs/adr/0014. Exit 2 = block (stderr is shown to Claude); exit 0 = allow.
// Only the new text is checked (Write content / Edit new_string), so existing code is not re-flagged.
import { readFileSync } from "node:fs";
import path from "node:path";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const ti = input.tool_input ?? {};
const filePath = ti.file_path ?? ti.notebook_path ?? "";
if (!filePath) process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const rel = path.relative(projectDir, path.resolve(projectDir, filePath)).split(path.sep).join("/");
const base = path.basename(rel);

// .env itself is protected by permission rules; it is the one place a key may live.
if (base === ".env" || (base.startsWith(".env.") && base !== ".env.example")) process.exit(0);

const text = [ti.content, ti.new_string, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e?.new_string) : [])]
  .filter((s) => typeof s === "string")
  .join("\n");
if (!text) process.exit(0);

const problems = [];

// 1) Secrets: never in any committed file or client code.
if (/sk-ant-[A-Za-z0-9_-]{16,}/.test(text)) {
  problems.push("Looks like an Anthropic API key. Keys live only in .env (git-ignored), never in other files.");
}
if (/NEXT_PUBLIC_[A-Z0-9_]*(ANTHROPIC|API_KEY|SECRET|TOKEN)/.test(text)) {
  problems.push("A NEXT_PUBLIC_ variable for a key or secret would ship it to the browser. Keep the API key server-side only.");
}

// 2) Code rules: project source files only (not docs, not this hooks folder, not dependencies).
const isCode = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(rel);
const skip = rel.startsWith("..") || rel.startsWith(".claude/") || rel.startsWith("node_modules/") || rel.startsWith(".next/");
if (isCode && !skip) {
  // Ignore comments so prose like "never call new Date()" is allowed.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

  if (/\bnew\s+Date\s*\(\s*\)/.test(code) || /\bDate\.now\s*\(/.test(code)) {
    problems.push(
      "Reads real time (`new Date()` with no arguments or `Date.now()`). Logic must take `now` as a parameter from the simulated clock (ADR 0009). Parsing a given timestamp, e.g. new Date(\"2026-11-16T09:00:00+08:00\"), is fine.",
    );
  }
  if (/(^|[^.\w$])eval\s*\(/.test(code) || /\bnew\s+Function\s*\(/.test(code)) {
    problems.push("Uses `eval` / `new Function`. `done_when` and all rules are evaluated by plain code (ADR 0011).");
  }
  if (/^lib\/reader(\/|\.|$)/.test(rel)) {
    if (/\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|unlink|unlinkSync|rm|rmSync|rename|renameSync|mkdir|mkdirSync)\s*\(/.test(code)) {
      problems.push("The reader must be read-only (R16): no file write/delete calls in lib/reader.");
    }
    if (/export\s+(async\s+)?(function\s+|const\s+|let\s+)(write|send|post|edit|update|delete|remove)\w*/i.test(code)) {
      problems.push("The reader must expose no write, edit or send function (R16).");
    }
  }
}

if (problems.length) {
  process.stderr.write(`Blocked by guard-hard-rules (${rel}):\n- ${problems.join("\n- ")}\n`);
  process.exit(2);
}
process.exit(0);
