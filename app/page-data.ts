import { loadWednesdayEdit, viewerFrom } from "@/lib/actions";
import { appDirs } from "@/lib/app-env";
import { blockVersions, readRawBlock } from "@/lib/blocks";
import { readClock } from "@/lib/clock";
import { rejectionOf, type DraftRejection } from "@/lib/dashboard";
import { diffBlocks, type FieldChange } from "@/lib/diff";
import { readHistory } from "@/lib/history";
import { buildHistoryView, buildThreadView, type HistoryView, type ThreadView } from "@/lib/history-view";
import { lintBlock, type LintReason } from "@/lib/lint";
import { loadChat } from "@/lib/reader";
import type { Block, Person, Thread } from "@/lib/schemas";
import { loadPeople } from "@/lib/worker";
import { readBlockEntries, viewerOptions, type ViewerOption } from "@/app/dashboard-data";

// Page loaders for the history, thread, edit and review pages (spec §11, ADR
// 0035): the one place those pages read files. Each reads the clock for `now`
// (ADR 0009) and hands the data to the pure view-models in lib/. Server only;
// call them on every request.

type Env = Record<string, string | undefined>;

/** What every page needs: the folders, the people, the viewer, the simulated time. */
export type PageContext = {
  seedDir: string;
  stateDir: string;
  people: Person[];
  viewer: Person;
  viewers: ViewerOption[];
  now: Date;
};

/** The folders, people, viewer (missing or unknown cookie means Maya) and `now` from the clock. */
export function loadPageContext(env: Env, cwd: string, viewerCookie: string | undefined): PageContext {
  const { seedDir, stateDir } = appDirs(env, cwd);
  const people = loadPeople(seedDir);
  return {
    seedDir,
    stateDir,
    people,
    viewer: viewerFrom(viewerCookie, people),
    viewers: viewerOptions(people),
    now: readClock(stateDir),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The parsed versions of `blockId` in state, ascending by version. */
function parsedVersions(stateDir: string, blockId: string): Block[] {
  return readBlockEntries(stateDir)
    .map((entry) => entry.block)
    .filter((block): block is Block => block !== null && block.id === blockId)
    .sort((a, b) => a.version - b.version);
}

/**
 * The history page's view, or null when no version of `blockId` parses (an
 * unknown id, or only an invalid draft such as H-002): the page then 404s.
 */
export function loadHistoryPage(ctx: PageContext, blockId: string): HistoryView | null {
  const versions = parsedVersions(ctx.stateDir, blockId);
  const highest = versions.at(-1);
  if (highest === undefined) return null;
  return buildHistoryView({
    blockId,
    blocks: readBlockEntries(ctx.stateDir),
    history: readHistory(ctx.stateDir, highest),
    people: ctx.people,
    now: ctx.now,
    viewerId: ctx.viewer.id,
  });
}

/** The chat's threads (names and access), for the edit form's "Where Hawk looks". */
export function loadThreads(ctx: PageContext): Thread[] {
  return loadChat(ctx.seedDir).threads;
}

/** The thread viewer's view: messages up to `now`, or forbidden, or not found. */
export function loadThreadPage(ctx: PageContext, threadId: string): ThreadView {
  return buildThreadView({ threadId, chat: loadChat(ctx.seedDir), people: ctx.people, now: ctx.now });
}

export type EditPageData = {
  blockId: string;
  latest: number;
  /** The latest version's title, or null if it has none. */
  title: string | null;
  /** The edit form's starting draft, as JSON. */
  json: string;
  /** Where `json` came from. */
  source: "latest" | "wednesday";
  /** The seed has a prepared Wednesday edit for this block. */
  hasWednesday: boolean;
  /** R39: the latest version is a draft a manager sent back: which version, who (name), when and why; else null. */
  rejection: (DraftRejection & { version: number }) | null;
};

/**
 * The latest version's raw JSON made into the next draft: version latest + 1,
 * status `in_review`, approval and stop reason cleared, any `rejection`
 * dropped (it never carries over, R39). Key order is kept. Only a starting
 * point; `proposeVersion` still checks everything on save.
 */
function nextDraftJson(raw: unknown, latest: number): string {
  if (!isObject(raw)) return JSON.stringify(raw ?? null, null, 2);
  const rest: Record<string, unknown> = { ...raw };
  delete rest.rejection;
  const draft = { ...rest, version: latest + 1, status: "in_review", approved_by: null, approved_at: null, stop_reason: null };
  return JSON.stringify(draft, null, 2);
}

/** True when `json`'s `version` is a number greater than `latest`; anything else is not ahead. */
function isAhead(json: string, latest: number): boolean {
  try {
    const parsed: unknown = JSON.parse(json);
    return isObject(parsed) && typeof parsed.version === "number" && parsed.version > latest;
  } catch {
    return false;
  }
}

/**
 * The edit page's data, or null for a block with no version in state. With
 * `load` = "wednesday" and a prepared edit in the seed that is ahead of state, the form starts
 * from it (`loadWednesdayEdit`); otherwise from the latest version as the next draft.
 */
export function loadEditPage(ctx: PageContext, blockId: string, load: string | undefined): EditPageData | null {
  const latest = blockVersions(ctx.stateDir, blockId).at(-1);
  if (latest === undefined) return null;

  let wednesday: string | null = null;
  try {
    wednesday = loadWednesdayEdit(ctx.seedDir, blockId);
  } catch {
    wednesday = null;
  }

  // The prepared edit counts only while it is ahead of state (once v2 is saved it is spent).
  if (wednesday !== null && !isAhead(wednesday, latest)) wednesday = null;

  const raw = readRawBlock(ctx.stateDir, blockId, latest);
  const title = isObject(raw) ? stringOrNull(raw.title) : null;
  const sentBack = isObject(raw) && raw.status === "draft" ? rejectionOf(raw.rejection, ctx.people) : null;
  const rejection = sentBack === null ? null : { version: latest, ...sentBack };
  if (load === "wednesday" && wednesday !== null) {
    return { blockId, latest, title, json: wednesday, source: "wednesday", hasWednesday: true, rejection };
  }
  return {
    blockId,
    latest,
    title,
    json: nextDraftJson(raw, latest),
    source: "latest",
    hasWednesday: wednesday !== null,
    rejection,
  };
}

export type ReviewPageData = {
  blockId: string;
  version: number;
  title: string | null;
  /** The raw `status` (e.g. `in_review`), or null if the file has none. */
  status: string | null;
  stopReason: string | null;
  /** Lint at `now` on the raw JSON (R1–R9). */
  lint: LintReason[];
  /** The field diff against the version this one would replace; null when there is none (v1). */
  compare: { against: number; changes: FieldChange[] } | null;
  /** The version's JSON, behind "Technical details" (open only when the version does not parse). */
  json: string;
  /** The highest other live version: the one approval would stop. */
  liveVersion: number | null;
  /** Approval is on offer: the raw status is `in_review` and lint is clean (R11). */
  canApprove: boolean;
  /** Send-back is on offer: the raw status is `in_review`; lint does not matter (R39). */
  canReject: boolean;
  /** The version parsed, for the plain-language review sheet; null when it doesn't parse (then only JSON shows). */
  block: Block | null;
  /** The chat's threads, so the sheet names channels and flags ones Hawk can't read. */
  threads: Thread[];
};

/**
 * The review page's data, or null when `blockId` v`version` is not in state.
 * The diff is against the version it would replace: for a version in review,
 * the highest other live one; else (or with none live) the highest earlier one.
 */
export function loadReviewPage(ctx: PageContext, blockId: string, version: number): ReviewPageData | null {
  const raw = readRawBlock(ctx.stateDir, blockId, version);
  if (raw === undefined) return null;

  const versions = parsedVersions(ctx.stateDir, blockId);
  const self = versions.find((b) => b.version === version);
  const live = versions.filter((b) => b.status === "live" && b.version !== version).at(-1);
  const status = isObject(raw) ? stringOrNull(raw.status) : null;
  const previous = versions.filter((b) => b.version < version).at(-1);
  const against = (status === "in_review" ? live : undefined) ?? previous;

  const lint = lintBlock(raw, { now: ctx.now, people: ctx.people });

  return {
    blockId,
    version,
    title: isObject(raw) ? stringOrNull(raw.title) : null,
    status,
    stopReason: isObject(raw) ? stringOrNull(raw.stop_reason) : null,
    lint,
    compare:
      self !== undefined && against !== undefined
        ? { against: against.version, changes: diffBlocks(against, self) }
        : null,
    json: JSON.stringify(raw, null, 2),
    liveVersion: live?.version ?? null,
    canApprove: status === "in_review" && lint.length === 0,
    canReject: status === "in_review",
    block: self ?? null,
    threads: loadChat(ctx.seedDir).threads,
  };
}
