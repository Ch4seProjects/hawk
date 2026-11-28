import { viewerFrom } from "@/lib/actions";
import { appDirs, isDemo } from "@/lib/app-env";
import { readBlocks, readRawBlock } from "@/lib/blocks";
import { readClock } from "@/lib/clock";
import { buildDashboard, type DashboardBlockEntry, type DashboardView } from "@/lib/dashboard";
import { upcomingSlots } from "@/lib/dev";
import { readHistory } from "@/lib/history";
import type { Block, History, Person } from "@/lib/schemas";
import { loadPeople } from "@/lib/worker";

// The dashboard's page loader (spec §11, ADR 0035): the one place the page
// reads files. It reads the clock for `now` (ADR 0009) and hands everything to
// the pure `buildDashboard`. Server only; call it on every request.

/** One "Viewing as" choice: a person who uses Hawk. */
export type ViewerOption = { id: string; label: string };

export type DashboardPageData = {
  view: DashboardView;
  demo: boolean;
  viewers: ViewerOption[];
  /** The upcoming check slots (+08:00), for "Run until…" and the empty state's "Next check". */
  slots: string[];
};

const FILE_NAME = /^(.+)\.v([1-9]\d*)\.json$/;

/** A block file's raw JSON, or undefined when its name or JSON can't be read (lint then can't name it). */
function rawOf(stateDir: string, file: string): unknown {
  const match = FILE_NAME.exec(file);
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  try {
    return readRawBlock(stateDir, match[1], Number(match[2]));
  } catch {
    return undefined;
  }
}

/** Every block file in state with its parse (or null) and raw JSON, as the view-models take them. */
export function readBlockEntries(stateDir: string): DashboardBlockEntry[] {
  return readBlocks(stateDir).map(({ file, block }) => ({ file, block, raw: rawOf(stateDir, file) }));
}

/** One history per block id, read against that id's highest parsed version (R14). */
export function readHistories(stateDir: string, blocks: Block[]): Record<string, History> {
  const highest = new Map<string, Block>();
  for (const block of blocks) {
    const current = highest.get(block.id);
    if (current === undefined || block.version > current.version) highest.set(block.id, block);
  }
  const histories: Record<string, History> = {};
  for (const [id, block] of highest) histories[id] = readHistory(stateDir, block);
  return histories;
}

/** "Maya Tan" with role manager → "Maya (manager)" (spec §3). */
const viewerLabel = (name: string, role: string): string => `${name.split(" ")[0] ?? name} (${role})`;

/** The "Viewing as" choices: the people who use Hawk. */
export function viewerOptions(people: Person[]): ViewerOption[] {
  return people.filter((p) => p.uses_hawk).map((p) => ({ id: p.id, label: viewerLabel(p.name, p.role) }));
}

/** Reads the state and builds the dashboard for the viewer in `viewerCookie` (missing or unknown means Maya). */
export function loadDashboard(
  env: Record<string, string | undefined>,
  cwd: string,
  viewerCookie: string | undefined,
): DashboardPageData {
  const { seedDir, stateDir } = appDirs(env, cwd);
  const people = loadPeople(seedDir);
  const viewer = viewerFrom(viewerCookie, people);
  const now = readClock(stateDir);
  const demo = isDemo(env);

  const entries = readBlockEntries(stateDir);
  const parsed = entries.map((e) => e.block).filter((b): b is Block => b !== null);

  const view = buildDashboard({
    blocks: entries,
    histories: readHistories(stateDir, parsed),
    people,
    now,
    viewerId: viewer.id,
    demo,
  });

  return {
    view,
    demo,
    viewers: viewerOptions(people),
    slots: upcomingSlots({ stateDir }),
  };
}
