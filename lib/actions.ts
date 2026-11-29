import fs from "node:fs";
import path from "node:path";
import { lintBlock, type LintReason } from "@/lib/lint";
import type { Person } from "@/lib/schemas";
import { approveVersion, proposeVersion, rejectVersion } from "@/lib/versions";
import { loadPeople } from "@/lib/worker";

// The plain functions behind the edit, approve and send-back Server Actions
// (spec §3, §11; R11, R12, R39; ADR 0034, 0035). Each checks the viewer's role
// first, then calls `proposeVersion` / `approveVersion` / `rejectVersion`. A user error never throws: it
// returns `{ ok: false, error }` with a plain message and nothing is written.
// Time comes in as `now` (ADR 0009).

/** The cookie the "Viewing as" switcher sets (ADR 0035). */
export const VIEWER_COOKIE = "hawk_viewer";

/** Who a missing, unknown or invalid viewer cookie means (ADR 0035). */
export const DEFAULT_VIEWER_ID = "u_maya";

export type SaveEditInput = {
  stateDir: string;
  /** Where `people.json` is read from, for the role check and lint. */
  seedDir: string;
  viewerId: string;
  /** The block being edited; the draft's `id` must match it. */
  blockId: string;
  /** The draft JSON the edit form posts. */
  json: string;
  now: Date;
};

export type SaveEditResult = { ok: true; version: number; lint: LintReason[] } | { ok: false; error: string };

export type ApproveActionInput = {
  stateDir: string;
  viewerId: string;
  blockId: string;
  version: number;
  people: Person[];
  now: Date;
};

export type ApproveResult = { ok: true; version: number } | { ok: false; error: string };

export type RejectActionInput = {
  stateDir: string;
  viewerId: string;
  blockId: string;
  version: number;
  /** The manager's reason, as typed; `rejectVersion` trims and checks it. */
  reason: string;
  people: Person[];
  now: Date;
};

export type RejectResult = { ok: true; version: number } | { ok: false; error: string };

/** Short reason text for an unknown thrown value. */
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const roleOf = (people: Person[], id: string): Person["role"] | undefined => people.find((p) => p.id === id)?.role;

/**
 * R12: saves the draft `json` as the next version of `blockId` through
 * `proposeVersion`, and returns its version and its lint reasons (shown, not
 * required). Refused, with nothing written, if the viewer is not a
 * coordinator, the text is not JSON, its `id` is not `blockId`, or
 * `proposeVersion` refuses it.
 */
export function saveEdit({ stateDir, seedDir, viewerId, blockId, json, now }: SaveEditInput): SaveEditResult {
  const people = loadPeople(seedDir);
  if (roleOf(people, viewerId) !== "coordinator") {
    return { ok: false, error: `Only a coordinator can save a change; ${viewerId} is not one.` };
  }

  let draft: unknown;
  try {
    draft = JSON.parse(json);
  } catch (error) {
    return { ok: false, error: `The draft is not valid JSON: ${reason(error)}` };
  }

  const id = isObject(draft) ? draft.id : undefined;
  if (id !== blockId) {
    const found = id === undefined ? "missing" : JSON.stringify(id);
    return { ok: false, error: `The draft's id is ${found}, but this page edits ${blockId}.` };
  }

  try {
    const block = proposeVersion(stateDir, draft, now);
    return { ok: true, version: block.version, lint: lintBlock(draft, { now, people }) };
  } catch (error) {
    return { ok: false, error: reason(error) };
  }
}

/**
 * R11: takes `blockId` v`version` live through `approveVersion`. Refused,
 * with nothing written, if the viewer is not a manager or `approveVersion`
 * refuses it (missing, not in review, lint failed).
 */
export function approve({ stateDir, viewerId, blockId, version, people, now }: ApproveActionInput): ApproveResult {
  if (roleOf(people, viewerId) !== "manager") {
    return { ok: false, error: `Only a manager can approve a version; ${viewerId} is not one.` };
  }
  try {
    const block = approveVersion(stateDir, { blockId, version, by: viewerId, people, now });
    return { ok: true, version: block.version };
  } catch (error) {
    return { ok: false, error: reason(error) };
  }
}

/**
 * R39: sends `blockId` v`version` back to draft through `rejectVersion`.
 * Refused, with nothing written, if the viewer is not a manager or
 * `rejectVersion` refuses it (missing, not in review, reason empty or too long).
 */
export function reject({ stateDir, viewerId, blockId, version, reason: why, people, now }: RejectActionInput): RejectResult {
  if (roleOf(people, viewerId) !== "manager") {
    return { ok: false, error: `Only a manager can send a version back; ${viewerId} is not one.` };
  }
  try {
    const block = rejectVersion(stateDir, { blockId, version, by: viewerId, people, reason: why, now });
    return { ok: true, version: block.version };
  } catch (error) {
    return { ok: false, error: reason(error) };
  }
}

/**
 * The viewer for a `hawk_viewer` cookie value: the person with that id who
 * uses Hawk; otherwise (missing, empty, unknown, not a Hawk user) Maya.
 * Throws only if `people` has no Maya.
 */
export function viewerFrom(cookie: string | undefined, people: Person[]): Person {
  const chosen = people.find((p) => p.id === cookie && p.uses_hawk);
  if (chosen !== undefined) return chosen;
  const fallback = people.find((p) => p.id === DEFAULT_VIEWER_ID);
  if (fallback === undefined) throw new Error(`viewerFrom: people has no ${DEFAULT_VIEWER_ID}, the default viewer.`);
  return fallback;
}

/** The value of cookie `name` in a `Cookie` request header, or undefined. */
export function cookieValue(header: string | null, name: string): string | undefined {
  if (header === null) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1 || part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

const SEED_VERSIONS = "versions";
const VERSION_FILE = /^(.+)\.v([1-9]\d*)\.json$/;

/**
 * The prepared Wednesday edit for `blockId`: the highest
 * `<seedDir>/versions/<blockId>.v<N>.json`, as 2-space JSON text for the edit
 * form. Throws a plain Error if the block has none or it is not JSON.
 */
export function loadWednesdayEdit(seedDir: string, blockId: string): string {
  const dir = path.join(seedDir, SEED_VERSIONS);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  let best: { file: string; version: number } | undefined;
  for (const file of files) {
    const match = VERSION_FILE.exec(file);
    if (match?.[1] !== blockId || match[2] === undefined) continue;
    const version = Number(match[2]);
    if (best === undefined || version > best.version) best = { file, version };
  }
  if (best === undefined) throw new Error(`No Wednesday edit for ${blockId} in the seed.`);

  const file = path.join(dir, best.file);
  try {
    const json: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return JSON.stringify(json, null, 2);
  } catch (error) {
    throw new Error(`The Wednesday edit ${best.file} is not valid JSON: ${reason(error)}`, { cause: error });
  }
}
