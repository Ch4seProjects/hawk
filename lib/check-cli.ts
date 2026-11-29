import { loadFixtures, selectReader, usageLine } from "@/lib/ai";
import { readClock, writeClock } from "@/lib/clock";
import { SgtTimestamp } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";
import { runCheck, type CheckSummary } from "@/lib/worker";

// `npm run check -- --at <ISO>` (spec §10, ADR 0033 §10). The testable part of
// `scripts/check.ts`: parse the arguments, pick the reader, set or read the
// simulated clock, run one check and describe it in one line per block. The
// clock is the only source of `now` (ADR 0009).

export type CheckArgs = {
  /** The `--at` timestamp (+08:00), or null to use the current clock. */
  at: string | null;
};

export type CheckCliOptions = {
  argv: string[];
  seedDir: string;
  stateDir: string;
  fixturesPath: string;
  env: Record<string, string | undefined>;
};

const USAGE = "usage: npm run check -- [--at <YYYY-MM-DDTHH:MM:SS+08:00>]";

/** Validates an `--at` value: a real date-time ending in `+08:00` (ADR 0010). */
function parseAt(value: string | undefined): string {
  if (value === undefined || value === "") throw new Error(`check: --at needs a value. ${USAGE}`);
  const result = SgtTimestamp.safeParse(value);
  if (!result.success) {
    throw new Error(`check: --at "${value}" is not a valid +08:00 timestamp. ${USAGE}`);
  }
  return result.data;
}

/**
 * Parses the check arguments: none, `--at <ISO>` or `--at=<ISO>`. Throws on a
 * missing or invalid `--at` value, a repeated `--at`, or any other argument.
 */
export function parseCheckArgs(argv: string[]): CheckArgs {
  let at: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let value: string | undefined;
    if (arg === "--at") {
      value = argv[i + 1];
      i++;
    } else if (arg?.startsWith("--at=")) {
      value = arg.slice("--at=".length);
    } else {
      throw new Error(`check: unknown argument "${arg}". ${USAGE}`);
    }
    if (at !== null) throw new Error(`check: --at given more than once. ${USAGE}`);
    at = parseAt(value);
  }
  return { at };
}

/** One line for one block's run, e.g. `H-001 v1: checked (ok), read M02; alerts value_changed`. */
export function summaryLine(summary: CheckSummary): string {
  const status = summary.status !== undefined ? ` (${summary.status})` : "";
  const read = summary.read.length > 0 ? summary.read.join(", ") : "nothing";
  const blocked = summary.blocked.length > 0 ? `, blocked ${summary.blocked.join(", ")}` : "";
  const alerts = summary.alerts.length > 0 ? summary.alerts.join(", ") : "none";
  return `${summary.block_id} v${summary.version}: ${summary.outcome}${status}, read ${read}${blocked}; alerts ${alerts}`;
}

/**
 * Runs the check command and returns the lines to print. Everything that can
 * be rejected (arguments, reader choice, fixtures) is checked before the
 * clock is written. With `--at` the clock is set to it; without, the current
 * clock is used and left unchanged. A reader with usage (the real one) adds
 * an `AI: ...` line last.
 */
export async function runCheckCli({ argv, seedDir, stateDir, fixturesPath, env }: CheckCliOptions): Promise<string[]> {
  const { at } = parseCheckArgs(argv);
  const reader = selectReader(env, loadFixtures(fixturesPath));

  if (at !== null) writeClock(stateDir, new Date(at));
  const now = readClock(stateDir);

  const summaries = await runCheck({ seedDir, stateDir, now, reader });
  const lines =
    summaries.length === 0 ? [`check at ${toSgtIso(now)}: no live blocks, nothing ran`] : summaries.map(summaryLine);
  const usage = usageLine(reader);
  return usage === null ? lines : [...lines, usage];
}
