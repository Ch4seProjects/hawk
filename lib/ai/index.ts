import { MockReader } from "./mock";
import type { MessageReader } from "./types";

export type { AiInput, MessageReader } from "./types";
export { buildAiInput } from "./input";
export { MockReader, loadFixtures } from "./mock";

/**
 * Picks the AI reader from the environment (ADR 0031). `HAWK_AI=real`
 * (exact match) throws until the real reader arrives in Milestone 7;
 * anything else, including unset, uses the mock with `fixtures`.
 */
export function selectReader(
  env: Record<string, string | undefined>,
  fixtures: Record<string, unknown>,
): MessageReader {
  if (env.HAWK_AI === "real") throw new Error("HAWK_AI=real: the real reader arrives in M7 (Milestone 7)");
  return new MockReader(fixtures);
}
