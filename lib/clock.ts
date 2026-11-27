import fs from "node:fs";
import path from "node:path";
import { ClockSchema } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// The only accessor of `clock.json` besides `resetState` (ADR 0028). Entry
// points (routes, scripts, page loaders) call these; time logic never does and
// takes `now` as a parameter instead (ADR 0009).

const CLOCK_FILE = "clock.json";

/** Short reason text for an unknown thrown value. */
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Reads `<stateDir>/clock.json` and returns its `now` as a Date. The file must
 * match `ClockSchema` (`{ "now": "<…+08:00>" }`, no other keys). Throws an
 * Error naming `clock.json` and the reason if the file is missing, is not
 * valid JSON, or fails the schema.
 */
export function readClock(stateDir: string): Date {
  const file = path.join(stateDir, CLOCK_FILE);
  try {
    const clock = ClockSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
    return new Date(clock.now);
  } catch (error) {
    throw new Error(`Could not read ${CLOCK_FILE} at ${file}: ${reason(error)}`, { cause: error });
  }
}

/**
 * Writes `now` to `<stateDir>/clock.json` as `{ "now": "<…+08:00>" }`, 2-space
 * JSON plus a newline, overwriting any existing clock. The value is built and
 * validated first, so an invalid Date throws before the file is touched. No
 * other file in `stateDir` is touched.
 */
export function writeClock(stateDir: string, now: Date): void {
  const clock = ClockSchema.parse({ now: toSgtIso(now) });
  fs.writeFileSync(path.join(stateDir, CLOCK_FILE), `${JSON.stringify(clock, null, 2)}\n`);
}
