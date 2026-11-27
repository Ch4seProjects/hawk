import fs from "node:fs";
import path from "node:path";
import { ClockSchema } from "@/lib/schemas";

/** Spec §7 Clock: the simulated week starts Mon 16 Nov, 08:00 Singapore time (ADR 0009, 0010). */
export const SIM_START = "2026-11-16T08:00:00+08:00";

/** Kept in `stateDir` so the Docker bind mount folder survives a reset (ADR 0012). */
const KEEP = ".gitkeep";

export interface ResetStateOptions {
  /** Folder holding the seed data; only `blocks/*.json` is copied. */
  seedDir: string;
  /** Runtime state folder to restore. Created if missing. */
  stateDir: string;
  /** Simulated start time, a `+08:00` timestamp. */
  start: string;
}

/**
 * Restore `stateDir` from `seedDir`: clear it (keeping `.gitkeep`), copy the
 * seed blocks byte for byte, write `clock.json` at `start`, and create an
 * empty `history/`. Block contents are not validated (lint reads them raw).
 * Throws before touching anything if `start` is not a valid clock value.
 */
export function resetState({ seedDir, stateDir, start }: ResetStateOptions): void {
  const clock = ClockSchema.parse({ now: start });

  fs.mkdirSync(stateDir, { recursive: true });
  for (const entry of fs.readdirSync(stateDir)) {
    if (entry === KEEP) continue;
    fs.rmSync(path.join(stateDir, entry), { recursive: true, force: true });
  }

  const seedBlocks = path.join(seedDir, "blocks");
  const stateBlocks = path.join(stateDir, "blocks");
  fs.mkdirSync(stateBlocks, { recursive: true });
  for (const entry of fs.readdirSync(seedBlocks, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    fs.copyFileSync(path.join(seedBlocks, entry.name), path.join(stateBlocks, entry.name));
  }

  fs.writeFileSync(path.join(stateDir, "clock.json"), `${JSON.stringify(clock, null, 2)}\n`);
  fs.mkdirSync(path.join(stateDir, "history"), { recursive: true });
}
