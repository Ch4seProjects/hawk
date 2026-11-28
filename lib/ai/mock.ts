import fs from "node:fs";
import type { AiInput, MessageReader } from "./types";

// The mock AI reader (ADR 0008, ADR 0031): serves stored outputs by message
// ID. It returns them raw, exactly as stored; code validates them (R20).

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A fixture of exactly `{ error: string }` simulates a failed AI call. */
const fixtureError = (fixture: unknown): string | undefined => {
  if (!isPlainObject(fixture)) return undefined;
  const keys = Object.keys(fixture);
  if (keys.length !== 1 || keys[0] !== "error") return undefined;
  const error = fixture.error;
  return typeof error === "string" ? error : undefined;
};

/** Reads fixtures by message ID only; the text is never looked at. */
export class MockReader implements MessageReader {
  private readonly fixtures: Record<string, unknown>;

  constructor(fixtures: Record<string, unknown>) {
    this.fixtures = fixtures;
  }

  read(input: AiInput): Promise<unknown> {
    const id = input.message.id;
    if (!Object.hasOwn(this.fixtures, id)) return Promise.resolve({ readings: [] });
    const fixture = this.fixtures[id];
    const error = fixtureError(fixture);
    if (error !== undefined) return Promise.reject(new Error(`mock AI error: ${error}`));
    return Promise.resolve(fixture);
  }
}

/**
 * Reads a fixtures file: a JSON object keyed by message ID. Values are not
 * validated. Throws if the file is missing, not JSON, or not an object.
 */
export function loadFixtures(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!isPlainObject(parsed)) throw new Error(`${file}: fixtures must be a JSON object keyed by message ID`);
  return parsed;
}
