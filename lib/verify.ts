import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadFixtures, selectReader, usageLine, type MessageReader } from "@/lib/ai";
import { readBlocks } from "@/lib/blocks";
import { readHistory } from "@/lib/history";
import { isStuck } from "@/lib/schedule";
import {
  AnswerKeySchema,
  type AnswerKey,
  type AnswerKeyEvent,
  type AnswerKeySlot,
  type Block,
  type ExpectedObservation,
  type History,
  type Observation,
  type Person,
} from "@/lib/schemas";
import { resetState } from "@/lib/state";
import { approveVersion, proposeVersion } from "@/lib/versions";
import { loadPeople, runCheck, type CheckSummary } from "@/lib/worker";

// `npm run verify` (spec §10, §12, §14 row 6; ADR 0025, 0034). Replays every
// answer-key slot in a fresh temporary state folder, reset from the seed, and
// compares each slot's outcome with the key. Version events go through
// `proposeVersion` / `approveVersion`, exactly as a person would. Every instant
// comes from the key as a +08:00 string (ADR 0009, 0010); `data/state` and its
// clock are never touched (decision 6).

/** One answer-key slot after the replay: `pass` is true when `mismatches` is empty. */
export type SlotReport = {
  at: string;
  /** The key's `run` flag; a `run: false` slot runs no check. */
  run: boolean;
  pass: boolean;
  /** One line per field that differs, each starting with the key field name. */
  mismatches: string[];
};

export type ReplayOptions = {
  seedDir: string;
  key: AnswerKey;
  reader: MessageReader;
};

export type VerifyCliOptions = {
  seedDir: string;
  keyPath: string;
  fixturesPath: string;
  env: Record<string, string | undefined>;
};

/** Where the proposed versions live in the seed (ADR 0034 decision 1). */
const VERSIONS_DIR = "versions";

type Context = { seedDir: string; stateDir: string; key: AnswerKey; people: Person[] };

/** The versions file for `<blockId> v<version>`, e.g. `versions/H-001.v2.json`. */
const draftPath = (seedDir: string, blockId: string, version: number): string =>
  path.join(seedDir, VERSIONS_DIR, `${blockId}.v${version}.json`);

/** Decision 8: an event happens at its own `at`, or at `fallback` (the slot time) when the key has none. */
function applyEvent(ctx: Context, event: AnswerKeyEvent, fallback: string): void {
  const now = new Date(event.at ?? fallback);
  const blockId = ctx.key.block_id;
  if (event.type === "version_created") {
    const draft: unknown = JSON.parse(fs.readFileSync(draftPath(ctx.seedDir, blockId, event.version), "utf8"));
    proposeVersion(ctx.stateDir, draft, now);
    return;
  }
  approveVersion(ctx.stateDir, { blockId, version: event.version, by: event.by, people: ctx.people, now });
}

/**
 * The block the watcher sees as current: the highest approved version of the
 * key's block (live, or stopped after done/expiry). A version still in review
 * is not current yet.
 */
function currentBlock(stateDir: string, blockId: string): Block | undefined {
  return readBlocks(stateDir)
    .map((entry) => entry.block)
    .filter((block): block is Block => block?.id === blockId && block.approved_by !== null)
    .reduce<Block | undefined>((best, block) => (best === undefined || block.version > best.version ? block : best), undefined);
}

const EMPTY_HISTORY: Pick<History, "items" | "observations" | "checks" | "missed_checks" | "alerts"> = {
  items: {},
  observations: [],
  checks: [],
  missed_checks: [],
  alerts: [],
};

type HistoryView = typeof EMPTY_HISTORY;

const historyOf = (stateDir: string, block: Block | undefined): HistoryView =>
  block === undefined ? EMPTY_HISTORY : readHistory(stateDir, block);

/** R35: latest item `since`, or the current version's `approved_at` if no item has changed. */
function lastChangeAt(history: HistoryView, block: Block): Date | undefined {
  const times = Object.values(history.items)
    .map((state) => state.since)
    .filter((since): since is string => since !== null)
    .map((since) => new Date(since));
  if (times.length > 0) return new Date(Math.max(...times.map((t) => t.getTime())));
  return block.approved_at === null ? undefined : new Date(block.approved_at);
}

const show = (value: unknown): string => JSON.stringify(value);

/** Adds `<field>: expected …, got …` when the two differ. */
function compare(out: string[], field: string, expected: unknown, actual: unknown): void {
  if (!isDeepStrictEqual(expected, actual)) out.push(`${field}: expected ${show(expected)}, got ${show(actual)}`);
}

const sorted = (values: readonly string[]): string[] => [...values].sort();

/** `M02/iphone accepted -> in_review (reason)`; the reason only when the key names one. */
function observationRow(
  o: { message_id: string; item: string | null; verdict: string; stored_value?: string | null | undefined },
  reason: string | undefined,
): string {
  const stored = o.stored_value ?? null;
  return `${o.message_id}/${o.item ?? "-"} ${o.verdict}${stored === null ? "" : ` -> ${stored}`}${reason === undefined ? "" : ` (${reason})`}`;
}

/**
 * Observations in order, by message, item, verdict and stored value (and the
 * reason where the key gives one). An `or_no_readings` entry (M07) may be
 * absent when its message gave no observation at all.
 */
function compareObservations(out: string[], expectedAll: ExpectedObservation[], actual: Observation[]): void {
  const produced = (id: string): boolean => actual.some((o) => o.message_id === id);
  const expected = expectedAll.filter((e) => !(e.or_no_readings === true && !produced(e.message_id)));
  const expectedRows = expected.map((e) => observationRow(e, e.reason));
  const actualRows = actual.map((o, i) => observationRow(o, expected[i]?.reason === undefined ? undefined : (o.reason ?? "no reason")));
  compare(out, "observations", expectedRows, actualRows);
}

/**
 * Messages read that gave no observation. A message whose key entries are all
 * `or_no_readings` may land here or in observations, so it is left out.
 */
function compareNoReadings(out: string[], slot: AnswerKeySlot, read: string[], actual: Observation[]): void {
  const optional = (id: string): boolean => {
    const entries = slot.observations.filter((e) => e.message_id === id);
    return entries.length > 0 && entries.every((e) => e.or_no_readings === true);
  };
  const none = read.filter((id) => !actual.some((o) => o.message_id === id) && !optional(id));
  compare(out, "no_reading_messages", sorted(slot.no_reading_messages), sorted(none));
}

/** One `items_after` mismatch per item that differs (or is missing on either side). */
function compareItems(out: string[], expected: Record<string, string>, history: HistoryView): void {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(history.items)])];
  for (const name of names) {
    const want = expected[name] ?? "(absent)";
    const got = history.items[name]?.value ?? "(absent)";
    if (want !== got) out.push(`items_after: ${name} expected ${want}, got ${got}`);
  }
}

const alertKey = (a: { type: string; item?: string | undefined }): string =>
  a.item === undefined ? a.type : `${a.type}:${a.item}`;

/** Every key field of one slot against what the slot's check (if any) left behind. */
function compareSlot(
  slot: AnswerKeySlot,
  summary: CheckSummary | undefined,
  before: HistoryView,
  after: HistoryView,
  block: Block | undefined,
): string[] {
  const out: string[] = [];
  const observations = after.observations.slice(before.observations.length);
  const checks = after.checks.slice(before.checks.length);
  const check = checks[0];
  const read = summary?.read ?? [];

  if (slot.run && summary === undefined) out.push("run: expected a check to run, none did");
  if (!slot.run && checks.length > 0) out.push("run: expected no check, one ran");
  compare(out, "block_version", slot.block_version, check?.block_version ?? null);
  compare(out, "messages_read", slot.messages_read, read);
  compareObservations(out, slot.observations, observations);
  compareNoReadings(out, slot, read, observations);
  compareItems(out, slot.items_after, after);
  compare(
    out,
    "alerts",
    sorted(slot.alerts.map(alertKey)),
    sorted(after.alerts.slice(before.alerts.length).map(alertKey)),
  );
  compare(out, "blocked_sources", sorted(slot.blocked_sources), sorted(check?.blocked_sources ?? []));
  compare(out, "check_status", slot.check_status, check?.status ?? null);
  compare(
    out,
    "missed_checks_new",
    slot.missed_checks_new,
    after.missed_checks.slice(before.missed_checks.length).map((m) => m.slot),
  );
  compare(out, "status_after", slot.status_after, block?.status ?? null);

  if (slot.stuck !== null) {
    const since = block === undefined ? undefined : lastChangeAt(after, block);
    if (block === undefined || since === undefined) out.push(`stuck: expected ${show(slot.stuck)}, got no baseline`);
    else compare(out, "stuck", slot.stuck, isStuck(block, since, new Date(slot.at)));
  }
  return out;
}

/** Runs one slot (a check unless `run: false`) and compares it, then applies its `events_after`. */
async function replaySlot(ctx: Context, slot: AnswerKeySlot, reader: MessageReader): Promise<SlotReport> {
  const { seedDir, stateDir, key } = ctx;
  const before = historyOf(stateDir, currentBlock(stateDir, key.block_id));
  const summary = slot.run
    ? (await runCheck({ seedDir, stateDir, now: new Date(slot.at), reader })).find((s) => s.block_id === key.block_id)
    : undefined;
  // Every field is read after the check and before the slot's events (decision 8).
  const block = currentBlock(stateDir, key.block_id);
  const mismatches = compareSlot(slot, summary, before, historyOf(stateDir, block), block);
  for (const event of slot.events_after) applyEvent(ctx, event, slot.at);
  return { at: slot.at, run: slot.run, pass: mismatches.length === 0, mismatches };
}

/**
 * Replays every slot of `key`, in key order, in a new temporary state folder
 * reset from `seedDir` at `key.start`; `start_events` are applied first. The
 * folder is removed afterwards; `seedDir` is only read. Returns one report
 * per slot. Throws if a version event is refused or the worker throws.
 */
export async function replayAnswerKey({ seedDir, key, reader }: ReplayOptions): Promise<SlotReport[]> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-verify-"));
  try {
    const stateDir = path.join(tempDir, "state");
    resetState({ seedDir, stateDir, start: key.start });
    const ctx: Context = { seedDir, stateDir, key, people: loadPeople(seedDir) };
    for (const event of key.start_events) applyEvent(ctx, event, key.start);

    const reports: SlotReport[] = [];
    for (const slot of key.slots) reports.push(await replaySlot(ctx, slot, reader));
    return reports;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

/**
 * One line per slot (`<at>  PASS`, `<at>  PASS  (skipped)` or
 * `<at>  FAIL  <mismatch>; <mismatch>`) and a summary line
 * `<passed>/<total> slots match the answer key`. With a `reader` that has
 * usage (the real one), an `AI: ...` line comes last.
 */
export function formatReport(reports: SlotReport[], reader?: MessageReader): string[] {
  const rows = reports.map((r) => {
    if (!r.pass) return `${r.at}  FAIL  ${r.mismatches.join("; ")}`;
    return r.run ? `${r.at}  PASS` : `${r.at}  PASS  (skipped)`;
  });
  const passed = reports.filter((r) => r.pass).length;
  const lines = [...rows, `${passed}/${reports.length} slots match the answer key`];
  const usage = reader === undefined ? null : usageLine(reader);
  return usage === null ? lines : [...lines, usage];
}

/**
 * The testable part of `scripts/verify.ts`: loads the key and fixtures, picks
 * the reader from `env` (`HAWK_AI=real` throws without `ANTHROPIC_API_KEY`),
 * replays, and returns the lines to print with exit code 1 if any slot failed.
 */
export async function runVerifyCli({
  seedDir,
  keyPath,
  fixturesPath,
  env,
}: VerifyCliOptions): Promise<{ lines: string[]; exitCode: number }> {
  const key = AnswerKeySchema.parse(JSON.parse(fs.readFileSync(keyPath, "utf8")));
  const reader = selectReader(env, loadFixtures(fixturesPath));
  const reports = await replayAnswerKey({ seedDir, key, reader });
  return { lines: formatReport(reports, reader), exitCode: reports.every((r) => r.pass) ? 0 : 1 };
}
