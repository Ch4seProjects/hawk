import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { MockReader } from "./mock";
import { LlmReader } from "./real";
import type { MessageReader } from "./types";

export type { AiInput, AiUsage, MessageReader } from "./types";
export type { LlmReaderOptions, MessagesClient } from "./real";
export { buildAiInput } from "./input";
export { MockReader, loadFixtures } from "./mock";
export { LlmReader, buildUserContent } from "./real";

/** The real client's limits (R21): a 20 s timeout and 2 retries per call. */
export const REAL_CLIENT_OPTIONS = { timeout: 20_000, maxRetries: 2 } as const;

/** The model used when `HAWK_LLM_MODEL` is unset or empty. */
export const DEFAULT_MODEL = "claude-sonnet-5-5";

/** `AI: <calls> calls, <in> input / <out> output tokens`, or null for a reader without usage. */
export function usageLine(reader: MessageReader): string | null {
  if (reader.usage === undefined) return null;
  const { calls, input_tokens, output_tokens } = reader.usage();
  return `AI: ${calls} calls, ${input_tokens} input / ${output_tokens} output tokens`;
}

export type SelectReaderOptions = {
  /** The system prompt file; defaults to `prompts/reader.v1.md` under the working directory. */
  promptFile?: string;
};

/**
 * Picks the AI reader from the environment (ADR 0008, ADR 0031).
 * `HAWK_AI=real` (exact match) selects the real reader: it needs a non-empty
 * `ANTHROPIC_API_KEY` (else throws), uses `HAWK_LLM_MODEL` or
 * `DEFAULT_MODEL`, and reads the prompt file. Anything else, including
 * unset, uses the mock with `fixtures`.
 */
export function selectReader(
  env: Record<string, string | undefined>,
  fixtures: Record<string, unknown>,
  options: SelectReaderOptions = {},
): MessageReader {
  if (env.HAWK_AI !== "real") return new MockReader(fixtures);
  const apiKey = env.ANTHROPIC_API_KEY;
  if (apiKey === undefined || apiKey === "") {
    throw new Error("HAWK_AI=real needs ANTHROPIC_API_KEY (set it in .env, never commit it)");
  }
  const model = env.HAWK_LLM_MODEL !== undefined && env.HAWK_LLM_MODEL !== "" ? env.HAWK_LLM_MODEL : DEFAULT_MODEL;
  const promptFile = options.promptFile ?? path.resolve(process.cwd(), "prompts/reader.v1.md");
  const prompt = fs.readFileSync(promptFile, "utf8");
  const client = new Anthropic({ apiKey, ...REAL_CLIENT_OPTIONS });
  return new LlmReader({ client, model, prompt });
}
