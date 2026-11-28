import { z } from "zod";
import type { MessageReader } from "@/lib/ai";
import { readClock, writeClock } from "@/lib/clock";
import { readHistory } from "@/lib/history";
import { nextSlot } from "@/lib/schedule";
import { SgtTimestamp, type AlertType, type Block } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";
import { resetState, SIM_START } from "@/lib/state";
import { alertChange, type AlertChange } from "@/lib/dashboard";
import { liveBlocks, loadPeople, runCheck, type CheckSummary } from "@/lib/worker";

// The dev panel steps (spec §10 Dev panel, §8 R33, R36–R38; ADR 0035). The
// Server Actions and the `/api/dev/*` Route Handlers both call these. Each step
// reads `now` from the clock file only (ADR 0009), moves it, and returns the
// clock after the step, the worker's run summaries and the alerts this step
// appended that the viewer may see (R38), for the toasts.

export type DevContext = {
  seedDir: string;
  stateDir: string;
  reader: MessageReader;
  /** The person viewing; alerts are kept only for blocks whose `visible_to` includes them (R38). */
  viewerId: string;
};

/** One alert a step appended, as a toast shows it. */
export type StepAlert = {
  at: string;
  blockId: string;
  type: AlertType;
  text: string;
  /** For a value change or claim: the change behind it (for the toast's message and "Link to thread"). */
  change?: AlertChange;
};

export type StepResult = {
  /** The clock after the step, `+08:00`. */
  now: string;
  /** One summary per block run, per slot, in run order. */
  ran: CheckSummary[];
  /** Only the alerts this step appended, in history order, only those the viewer may see (R38). */
  newAlerts: StepAlert[];
};

/** Skip moves the clock this far past the next slot, so the slot is past grace (spec §10, R33). */
export const SKIP_MINUTES = 30;

/** How many slots `upcomingSlots` lists by default: one week of H-001 slots (spec §10). */
export const UPCOMING_SLOTS = 15;

/** A step refused because nothing is live; the step changed nothing. */
export class NoLiveBlockError extends Error {
  constructor() {
    super("No live block: approve a block first; there is nothing to check.");
    this.name = "NoLiveBlockError";
  }
}

/** The earliest `nextSlot` strictly after `after` across `blocks`; undefined when there are none. */
function earliestNextSlot(blocks: Block[], after: Date): Date | undefined {
  let earliest: Date | undefined;
  for (const block of blocks) {
    const slot = nextSlot(block.check_times, after);
    if (earliest === undefined || slot.getTime() < earliest.getTime()) earliest = slot;
  }
  return earliest;
}

/** The live blocks, or a refusal when there are none. */
function requireLive(stateDir: string): Block[] {
  const blocks = liveBlocks(stateDir);
  if (blocks.length === 0) throw new NoLiveBlockError();
  return blocks;
}

/** Sets the clock to `slot`, runs the worker there, and returns what ran and the viewer's new alerts. */
async function runSlot(
  ctx: DevContext,
  blocks: Block[],
  slot: Date,
): Promise<{ ran: CheckSummary[]; newAlerts: StepAlert[] }> {
  const { seedDir, stateDir, reader, viewerId } = ctx;
  const before = new Map(blocks.map((block) => [block.id, readHistory(stateDir, block).alerts.length]));

  writeClock(stateDir, slot);
  const ran = await runCheck({ seedDir, stateDir, now: slot, reader });

  const newAlerts: StepAlert[] = [];
  const people = loadPeople(seedDir);
  for (const summary of ran) {
    const block = blocks.find((b) => b.id === summary.block_id && b.version === summary.version);
    if (block === undefined || !block.visible_to.includes(viewerId)) continue;
    const history = readHistory(stateDir, block);
    const appended = history.alerts.slice(before.get(block.id) ?? 0);
    for (const alert of appended) {
      // The same change lookup as the notifications panel, so the toast and the panel agree.
      const change = alertChange(alert, block, history, people);
      newAlerts.push({
        at: alert.at,
        blockId: block.id,
        type: alert.type,
        text: alert.text,
        ...(change === undefined ? {} : { change }),
      });
    }
  }
  return { ran, newAlerts };
}

/**
 * Run next check: moves the clock to the earliest next slot strictly after it
 * across live blocks and runs the worker there. Throws `NoLiveBlockError`
 * ("No live block …") and changes nothing when nothing is live.
 */
export async function runNext(ctx: DevContext): Promise<StepResult> {
  const blocks = requireLive(ctx.stateDir);
  const slot = earliestNextSlot(blocks, readClock(ctx.stateDir));
  if (slot === undefined) throw new NoLiveBlockError();
  const { ran, newAlerts } = await runSlot(ctx, blocks, slot);
  return { now: toSgtIso(slot), ran, newAlerts };
}

/**
 * Skip next check: moves the clock to the next slot + `SKIP_MINUTES` and runs
 * nothing; only the clock is written. Refuses like `runNext` when nothing is live.
 */
export async function skipNext(ctx: DevContext): Promise<StepResult> {
  const blocks = requireLive(ctx.stateDir);
  const slot = earliestNextSlot(blocks, readClock(ctx.stateDir));
  if (slot === undefined) throw new NoLiveBlockError();
  const now = new Date(slot.getTime() + SKIP_MINUTES * 60_000);
  writeClock(ctx.stateDir, now);
  return { now: toSgtIso(now), ran: [], newAlerts: [] };
}

/**
 * Run until: runs each next slot `<= until` in turn and leaves the clock at
 * the last slot run (unchanged if none). Stops quietly when no block is live
 * any more (e.g. done). Refuses like `runNext` when nothing is live at the start.
 */
export async function runUntil(ctx: DevContext, until: Date): Promise<StepResult> {
  let blocks = requireLive(ctx.stateDir);
  let clock = readClock(ctx.stateDir);
  const ran: CheckSummary[] = [];
  const newAlerts: StepAlert[] = [];

  for (;;) {
    const slot = earliestNextSlot(blocks, clock);
    if (slot === undefined || slot.getTime() > until.getTime()) break;
    const step = await runSlot(ctx, blocks, slot);
    ran.push(...step.ran);
    newAlerts.push(...step.newAlerts);
    clock = slot;
    blocks = liveBlocks(ctx.stateDir);
  }
  return { now: toSgtIso(clock), ran, newAlerts };
}

/** Reset: restores the state folder from the seed and sets the clock to `SIM_START`. */
export async function reset(ctx: Pick<DevContext, "seedDir" | "stateDir">): Promise<StepResult> {
  resetState({ seedDir: ctx.seedDir, stateDir: ctx.stateDir, start: SIM_START });
  return { now: SIM_START, ran: [], newAlerts: [] };
}

/**
 * The next `count` slots strictly after the clock across live blocks,
 * ascending, as `+08:00` strings: the Run until select. `[]` when nothing is
 * live. Never writes.
 */
export function upcomingSlots(ctx: Pick<DevContext, "stateDir">, count = UPCOMING_SLOTS): string[] {
  const blocks = liveBlocks(ctx.stateDir);
  const slots: string[] = [];
  let cursor = readClock(ctx.stateDir);
  while (slots.length < count) {
    const slot = earliestNextSlot(blocks, cursor);
    if (slot === undefined) break;
    slots.push(toSgtIso(slot));
    cursor = slot;
  }
  return slots;
}

/** The `POST /api/dev/step` body (spec §10): `until` is required for, and only allowed with, "until". */
export const DevStepRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("run") }),
  z.strictObject({ action: z.literal("skip") }),
  z.strictObject({ action: z.literal("until"), until: SgtTimestamp }),
]);
export type DevStepRequest = z.infer<typeof DevStepRequestSchema>;

/** Runs the step a `POST /api/dev/step` body asks for. */
export function runStep(ctx: DevContext, request: DevStepRequest): Promise<StepResult> {
  switch (request.action) {
    case "run":
      return runNext(ctx);
    case "skip":
      return skipNext(ctx);
    case "until":
      return runUntil(ctx, new Date(request.until));
  }
}
