import { blockVersions, readBlocks, readRawBlock, writeBlock } from "@/lib/blocks";
import { lintBlock } from "@/lib/lint";
import { BlockSchema, REJECTION_REASON_MAX, type Block, type Person } from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// Block versions, approval and send-back (spec §8 R10–R13, R39; ADR 0023,
// 0034). A change is a new `in_review` version; only a manager takes a version
// live, and only if it lints clean and parses. Approval supersedes every other
// live version of the block. A manager can instead send a version in review
// back to `draft` with a reason (R39). Every check runs before any write, so a
// refusal writes nothing.
// Time comes in as `now` (ADR 0009).

export type ApproveInput = {
  blockId: string;
  version: number;
  /** The person ID approving; must have role `manager` (R11). */
  by: string;
  people: Person[];
  now: Date;
};

export type RejectInput = {
  blockId: string;
  version: number;
  /** The person ID sending the version back; must have role `manager` (R39). */
  by: string;
  people: Person[];
  /** Why; stored trimmed, 1–280 characters after trimming. */
  reason: string;
  now: Date;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parses with `BlockSchema`, throwing a plain Error that names `what` and the first problem. */
function parseBlock(raw: unknown, what: string): Block {
  const result = BlockSchema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue === undefined || issue.path.length === 0 ? "" : ` at ${issue.path.join(".")}`;
  throw new Error(`${what} does not match the block schema${where}: ${issue?.message ?? "invalid"}.`);
}

/**
 * R12: saves `draft` as the next version of an existing block, `in_review`
 * with no approval, and returns it. Refused (plain Error, nothing written) if
 * the draft fails `BlockSchema`, its id matches no block, its version is not
 * highest + 1, its `request` differs from the latest version's, its status is
 * not `in_review`, it carries an approval, or its `stop_reason` is not null.
 * Lint is not required here; the
 * gate is at approval (ADR 0034). `now` is reserved for audit; not read yet.
 */
export function proposeVersion(stateDir: string, draft: unknown, now: Date): Block {
  void now;
  const block = parseBlock(draft, "The draft");
  const versions = blockVersions(stateDir, block.id);
  const latest = versions.at(-1);
  if (latest === undefined) throw new Error(`No block ${block.id} exists to change.`);
  if (block.version !== latest + 1) {
    throw new Error(`Wrong version: ${block.id} is at v${latest}, so the change must be v${latest + 1}, not v${block.version}.`);
  }
  const latestRaw = readRawBlock(stateDir, block.id, latest);
  const latestRequest = isObject(latestRaw) ? latestRaw.request : undefined;
  if (block.request !== latestRequest) {
    throw new Error(`Request changed: a new version keeps ${block.id}'s request as written.`);
  }
  if (block.status !== "in_review") {
    throw new Error(`A new version must be in_review, not ${block.status}.`);
  }
  if (block.approved_by !== null || block.approved_at !== null) {
    throw new Error("Approval set: a new version carries no approval until a manager approves it.");
  }
  if (block.stop_reason !== null) {
    throw new Error(`Stop reason set: a new version must have stop_reason null, not ${block.stop_reason}.`);
  }
  writeBlock(stateDir, block);
  return block;
}

/**
 * R11, R13 and the approval gate: `by` must be a manager; the version must
 * exist and be `in_review`; its raw JSON must lint clean at `now` and parse
 * with `BlockSchema`. Then it goes `live` with `approved_by` and `approved_at`
 * (`+08:00`), and every other live version of the same block becomes
 * `stopped` / `superseded` (approval fields kept). Returns the approved block.
 * A refusal throws a plain Error (`not a manager`, `not in review`,
 * `lint failed: R…`) and writes nothing.
 */
export function approveVersion(stateDir: string, input: ApproveInput): Block {
  const { blockId, version, by, people, now } = input;
  const label = `${blockId} v${version}`;

  const approver = people.find((person) => person.id === by);
  if (approver?.role !== "manager") throw new Error(`${by} is not a manager, so cannot approve ${label}.`);

  const raw = readRawBlock(stateDir, blockId, version);
  if (raw === undefined) throw new Error(`No version ${label} exists.`);
  const status = isObject(raw) ? raw.status : undefined;
  if (status !== "in_review") throw new Error(`${label} is not in review (status ${String(status)}).`);

  const reasons = lintBlock(raw, { now, people });
  if (reasons.length > 0) {
    const rules = [...new Set(reasons.map((reason) => reason.rule))].join(", ");
    throw new Error(`lint failed: ${rules} (${label}).`);
  }
  const block = parseBlock(raw, label);
  if (block.id !== blockId || block.version !== version) {
    throw new Error(`The file for ${label} holds ${block.id} v${block.version}.`);
  }

  const approved = parseBlock({ ...block, status: "live", approved_by: by, approved_at: toSgtIso(now) }, label);
  const superseded = readBlocks(stateDir)
    .map((entry) => entry.block)
    .filter((other): other is Block => other?.id === blockId && other.version !== version && other.status === "live")
    .map((other) => parseBlock({ ...other, status: "stopped", stop_reason: "superseded" }, `${blockId} v${other.version}`));

  writeBlock(stateDir, approved);
  for (const other of superseded) writeBlock(stateDir, other);
  return approved;
}

/**
 * R39: `by` must be a manager; the version must exist and be `in_review`; the
 * trimmed `reason` must be 1–280 characters; the file must parse with
 * `BlockSchema`. Lint is not required. Then the same version becomes `draft`
 * with `rejection: { by, at (+08:00), reason }`; no other file changes, so a
 * live version keeps running. Returns the sent-back block. A refusal throws a
 * plain Error and writes nothing.
 */
export function rejectVersion(stateDir: string, input: RejectInput): Block {
  const { blockId, version, by, people, reason, now } = input;
  const label = `${blockId} v${version}`;

  const manager = people.find((person) => person.id === by);
  if (manager?.role !== "manager") throw new Error(`${by} is not a manager, so cannot send ${label} back.`);

  const raw = readRawBlock(stateDir, blockId, version);
  if (raw === undefined) throw new Error(`No version ${label} exists.`);
  const status = isObject(raw) ? raw.status : undefined;
  if (status !== "in_review") throw new Error(`${label} is not in review (status ${String(status)}).`);

  const trimmed = reason.trim();
  if (trimmed === "") throw new Error(`A reason is required to send ${label} back.`);
  if (trimmed.length > REJECTION_REASON_MAX) {
    throw new Error(`The reason is ${trimmed.length} characters; at most ${REJECTION_REASON_MAX} are allowed.`);
  }

  const block = parseBlock(raw, label);
  if (block.id !== blockId || block.version !== version) {
    throw new Error(`The file for ${label} holds ${block.id} v${block.version}.`);
  }

  const rejected = parseBlock(
    { ...block, status: "draft", rejection: { by, at: toSgtIso(now), reason: trimmed } },
    label,
  );
  writeBlock(stateDir, rejected);
  return rejected;
}
