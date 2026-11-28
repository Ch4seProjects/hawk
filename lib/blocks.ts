import fs from "node:fs";
import path from "node:path";
import { BlockSchema, type Block } from "@/lib/schemas";

// File I/O for `<stateDir>/blocks/*.json` (spec §7, ADR 0033). A block file
// that does not parse (e.g. the H-002 invalid draft) is listed with `block`
// null rather than throwing; lint reports why (R10).

const BLOCKS_DIR = "blocks";

export type BlockEntry = {
  /** The file's base name, e.g. `H-001.v1.json`. */
  file: string;
  /** The `BlockSchema` parse, or null if the file is not valid JSON or fails the schema. */
  block: Block | null;
};

/** Parses one block file's text; null on a JSON or schema failure. */
function parseBlock(text: string): Block | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const result = BlockSchema.safeParse(json);
  return result.success ? result.data : null;
}

/**
 * Lists every `*.json` file in `<stateDir>/blocks`, sorted by file name, with
 * its parsed block or null. A missing folder gives an empty list. Never writes.
 */
export function readBlocks(stateDir: string): BlockEntry[] {
  const dir = path.join(stateDir, BLOCKS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort()
    .map((file) => ({ file, block: parseBlock(fs.readFileSync(path.join(dir, file), "utf8")) }));
}

/**
 * Validates `block` and writes it to `blocks/<id>.v<version>.json` as 2-space
 * JSON plus a newline. Throws before touching anything if the block is
 * invalid. No other file is touched.
 */
export function writeBlock(stateDir: string, block: Block): void {
  const valid = BlockSchema.parse(block);
  const file = path.join(stateDir, BLOCKS_DIR, `${valid.id}.v${valid.version}.json`);
  fs.writeFileSync(file, `${JSON.stringify(valid, null, 2)}\n`);
}
