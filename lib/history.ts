import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { emptyItems } from "@/lib/apply";
import { HistorySchema, type Block, type History } from "@/lib/schemas";

// File I/O for `<stateDir>/history/<blockId>.json` (spec §7, ADR 0033 §7).
// One history per block ID, across versions (R14). Append-only: an existing
// observation, check, missed check or alert is never changed or removed;
// `last_seen` and `items` may change freely.

const HISTORY_DIR = "history";

/** The lists whose existing entries may never change or disappear. */
const APPEND_ONLY = ["observations", "checks", "missed_checks", "alerts"] as const;

/** Short reason text for an unknown thrown value. */
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `<stateDir>/history/<blockId>.json` (R14). */
export function historyPath(stateDir: string, blockId: string): string {
  return path.join(stateDir, HISTORY_DIR, `${blockId}.json`);
}

/** Reads and validates a history file; throws an Error naming the file on any failure. */
function parseHistoryFile(file: string): History {
  try {
    return HistorySchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (error) {
    throw new Error(`Could not read history at ${file}: ${reason(error)}`, { cause: error });
  }
}

/**
 * Returns the block's history. A missing file gives a fresh history (every
 * item `not_recorded`, `since` null, empty lists, `last_seen` `{}`) and
 * nothing is written (R34). A present file must match `HistorySchema` and be
 * for this block ID. Items the block now has but the history lacks are added
 * as `not_recorded` (R14 carry-over); items the block no longer has are kept.
 * Never writes.
 */
export function readHistory(stateDir: string, block: Block): History {
  const file = historyPath(stateDir, block.id);
  if (!fs.existsSync(file)) {
    return {
      block_id: block.id,
      last_seen: {},
      items: emptyItems(block),
      observations: [],
      checks: [],
      missed_checks: [],
      alerts: [],
    };
  }

  const history = parseHistoryFile(file);
  if (history.block_id !== block.id) {
    throw new Error(`History at ${file} is for block ${history.block_id}, not ${block.id}.`);
  }
  // Stored items first, in their stored order; new block items appended.
  const items = { ...history.items };
  for (const [name, state] of Object.entries(emptyItems(block))) {
    if (!Object.hasOwn(items, name)) items[name] = state;
  }
  return { ...history, items };
}

/**
 * Validates `history` and writes it to `history/<block_id>.json` as 2-space
 * JSON plus a newline, creating `history/` if needed. Throws and writes
 * nothing if the history is invalid, or if an existing file has an
 * `observations`, `checks`, `missed_checks` or `alerts` entry that the new
 * history changes or removes (append-only, R14).
 */
export function writeHistory(stateDir: string, history: History): void {
  const next = HistorySchema.parse(history);
  const file = historyPath(stateDir, next.block_id);

  if (fs.existsSync(file)) {
    const current = parseHistoryFile(file);
    for (const key of APPEND_ONLY) {
      const before: readonly unknown[] = current[key];
      const after: readonly unknown[] = next[key];
      if (after.length < before.length) {
        throw new Error(`History at ${file}: ${key} would lose entries (append-only).`);
      }
      before.forEach((entry, index) => {
        if (!isDeepStrictEqual(entry, after[index])) {
          throw new Error(`History at ${file}: ${key}[${index}] would change (append-only).`);
        }
      });
    }
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
}
