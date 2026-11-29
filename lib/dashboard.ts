import { emptyItems } from "@/lib/apply";
import { lintBlock, type LintReason } from "@/lib/lint";
import { isLate, isStuck, quietDays } from "@/lib/schedule";
import {
  RejectionSchema,
  type Alert,
  type AlertType,
  type Block,
  type BlockStatus,
  type History,
  type ItemState,
  type Observation,
  type Person,
  type StopReason,
} from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// The dashboard view-model (spec §3, §11; R9, R11–R14, R17, R33–R38; ADR 0035).
// Pure: no file reads and no real time; `now` comes in (ADR 0009). Every time
// out is a +08:00 ISO string (ADR 0010). The page only renders the result.

const NOT_RECORDED = "not_recorded";
const CLAIMED = "claimed";

/** How many alerts the "Latest alerts" list shows (ADR 0035 §11). */
export const LATEST_ALERTS = 5;

/** One block file as the page reads it: the schema parse (or null) and the raw JSON for lint. */
export type DashboardBlockEntry = {
  /** The file's base name, e.g. `H-001.v1.json`. */
  file: string;
  /** The `BlockSchema` parse, or null if the file fails it. */
  block: Block | null;
  /** The file's JSON, unvalidated (lint reads raw, ADR 0023). */
  raw: unknown;
};

export type DashboardInput = {
  blocks: DashboardBlockEntry[];
  /** One history per block id (R14); a missing one counts as fresh (R34). */
  histories: Record<string, History>;
  people: Person[];
  now: Date;
  viewerId: string;
  /** `HAWK_DEMO=true`: offers "Run check now". */
  demo: boolean;
};

/** Where a stored value came from. */
export type CardProof = { quote: string; author: string; at: string; link: string };

export type CardItem = {
  name: string;
  label: string;
  /** The stored value, e.g. `not_recorded`, `claimed`. */
  value: string;
  /** `value` for the screen: `not_recorded` → "not recorded" (R34). */
  display: string;
  since: string | null;
  /** Present only when the item has proof and is not `claimed`. */
  proof?: CardProof;
  /** Present (true) only for `claimed`. */
  noProof?: true;
  /** For `claimed` only: the latest stored value that wasn't `claimed`, displayed. */
  lastProven?: string;
  /** For `claimed` only: the link to the message that made the claim. It is not proof (R26). */
  claimLink?: string;
};

export type WhatChanged = {
  item: string;
  label: string;
  from: string;
  to: string;
  quote: string;
  author: string;
  at: string;
  link: string;
};

export type Badge = { kind: "blocked"; source: string } | { kind: "waiting"; version: number };

export type CardStatus = Extract<BlockStatus, "live" | "stopped" | "in_review">;

export type Card = {
  id: string;
  title: string;
  version: number;
  status: CardStatus;
  stopReason: StopReason | null;
  items: CardItem[];
  whatChanged: WhatChanged | null;
  lastChecked: { at: string | null; late: boolean };
  stuck: { days: number } | null;
  badges: Badge[];
  actions: {
    /** Manager only, when a version is waiting (R11). */
    approve?: { version: number };
    /** Coordinator only (R12). */
    edit: boolean;
    /** Both roles, demo only. */
    runCheck: boolean;
    history: boolean;
  };
};

/** R39: who sent a draft back (display name), when (+08:00) and why. */
export type DraftRejection = { by: string; at: string; reason: string };

export type Draft = {
  id: string;
  version: number;
  title: string | null;
  reasons: LintReason[];
  /** R39: set when a manager sent this version back; null otherwise (or if the raw rejection is invalid). */
  rejection: DraftRejection | null;
};

/** The value change behind a `value_changed` or `claim_without_proof` alert, for the Latest alerts layout. */
export type AlertChange = {
  item: string;
  label: string;
  /** Displayed values: `not_recorded` → "not recorded" (R34). */
  from: string;
  to: string;
  quote: string;
  author: string;
  at: string;
  link: string;
};

export type DashboardAlert = {
  at: string;
  blockId: string;
  /** The card's block title. */
  title: string;
  /** The block version that raised it; null only if it can't be derived. */
  version: number | null;
  type: AlertType;
  text: string;
  /** Present for a value change or claim when its observation is found in history. */
  change?: AlertChange;
};

export type DashboardView = {
  viewer: { id: string; name: string; role: Person["role"] };
  now: string;
  alerts: DashboardAlert[];
  lists: { attention: Card[]; watching: Card[]; stopped: Card[]; drafts: Draft[] };
};

/** `not_recorded` → "not recorded"; any other value as stored (R34). */
const display = (value: string): string => (value === NOT_RECORDED ? "not recorded" : value);

const sgt = (iso: string): string => toSgtIso(new Date(iso));

/** A person's display name, or the id itself if unknown. */
export const nameOf = (people: Person[], id: string): string => people.find((p) => p.id === id)?.name ?? id;

const highest = (blocks: Block[]): Block | undefined =>
  blocks.reduce<Block | undefined>((best, b) => (best === undefined || b.version > best.version ? b : best), undefined);

/** The version a card is built from: highest live, else highest stopped, else highest in_review. Drafts never. */
export function cardVersion(versions: Block[]): { block: Block; status: CardStatus } | undefined {
  for (const status of ["live", "stopped", "in_review"] as const) {
    const block = highest(versions.filter((b) => b.status === status));
    if (block) return { block, status };
  }
  return undefined;
}

/** Observations that stored a value (accepted or downgraded to claimed). */
const storing = (o: Observation): o is Observation & { item: string; stored_value: string } =>
  (o.verdict === "accepted" || o.verdict === "downgraded_to_claimed") && o.item !== null && o.stored_value !== null;

/** The latest stored-value change among the shown items (ADR 0035 §15); items start at not_recorded. */
function whatChanged(block: Block, history: History, people: Person[]): WhatChanged | null {
  const previous = new Map<string, string>();
  let latest: WhatChanged | null = null;
  for (const o of history.observations) {
    if (!storing(o)) continue;
    const from = previous.get(o.item) ?? NOT_RECORDED;
    previous.set(o.item, o.stored_value);
    if (o.stored_value === from) continue;
    const item = block.items[o.item];
    if (item === undefined) continue;
    latest = {
      item: o.item,
      label: item.label,
      from: display(from),
      to: display(o.stored_value),
      quote: o.quote ?? "",
      author: nameOf(people, o.author_id),
      at: sgt(o.timestamp),
      link: o.link,
    };
  }
  return latest;
}

/**
 * The change behind a value-change or claim alert: the storing observation it
 * refers to (`observation_ref` + `item`), with the item's value before it.
 * Undefined for any other alert type, or when the observation isn't found.
 */
export function alertChange(alert: Alert, block: Block, history: History, people: Person[]): AlertChange | undefined {
  if (alert.type !== "value_changed" && alert.type !== "claim_without_proof") return undefined;
  if (alert.observation_ref === undefined) return undefined;
  const previous = new Map<string, string>();
  for (const o of history.observations) {
    if (!storing(o)) continue;
    const from = previous.get(o.item) ?? NOT_RECORDED;
    previous.set(o.item, o.stored_value);
    if (o.message_id !== alert.observation_ref || (alert.item !== undefined && o.item !== alert.item)) continue;
    return {
      item: o.item,
      label: block.items[o.item]?.label ?? o.item,
      from: display(from),
      to: display(o.stored_value),
      quote: o.quote ?? "",
      author: nameOf(people, o.author_id),
      at: sgt(o.timestamp),
      link: o.link,
    };
  }
  return undefined;
}

/** For a `claimed` item: the link of the latest observation that stored `claimed`, if any. */
function claimLink(history: History, name: string): string | undefined {
  let link: string | undefined;
  for (const o of history.observations) {
    if (storing(o) && o.item === name && o.stored_value === CLAIMED) link = o.link;
  }
  return link;
}

/** For a `claimed` item: its latest stored value that wasn't `claimed`, or not_recorded. */
function lastProven(history: History, name: string): string {
  let value = NOT_RECORDED;
  for (const o of history.observations) {
    if (storing(o) && o.item === name && o.stored_value !== CLAIMED) value = o.stored_value;
  }
  return value;
}

function cardItems(block: Block, history: History, people: Person[]): CardItem[] {
  return Object.entries(block.items).map(([name, item]) => {
    const state: ItemState = history.items[name] ?? { value: NOT_RECORDED, since: null };
    const base: CardItem = {
      name,
      label: item.label,
      value: state.value,
      display: display(state.value),
      since: state.since === null ? null : sgt(state.since),
    };
    if (state.value === CLAIMED) {
      const link = claimLink(history, name);
      return {
        ...base,
        noProof: true,
        lastProven: display(lastProven(history, name)),
        ...(link === undefined ? {} : { claimLink: link }),
      };
    }
    if (state.proof === undefined) return base;
    const { quote, author_id, timestamp, link } = state.proof;
    return { ...base, proof: { quote, author: nameOf(people, author_id), at: sgt(timestamp), link } };
  });
}

/** The latest check by time; the later one in history order on a tie. */
function lastCheck(history: History): History["checks"][number] | undefined {
  return history.checks.reduce<History["checks"][number] | undefined>(
    (last, c) => (last === undefined || Date.parse(c.at) >= Date.parse(last.at) ? c : last),
    undefined,
  );
}

/** R35: the latest item `since`, else go-live; undefined if neither. */
function lastChangeAt(history: History, block: Block): Date | undefined {
  const times = Object.values(history.items)
    .map((s) => s.since)
    .filter((since): since is string => since !== null)
    .map((since) => Date.parse(since));
  if (times.length > 0) return new Date(Math.max(...times));
  return block.approved_at === null ? undefined : new Date(block.approved_at);
}

/** A block with no history yet: every item not_recorded, empty lists (R34; as `readHistory`). */
const freshHistory = (block: Block): History => ({
  block_id: block.id,
  last_seen: {},
  items: emptyItems(block),
  observations: [],
  checks: [],
  missed_checks: [],
  alerts: [],
});

type BuiltCard = { card: Card; block: Block; history: History; attention: boolean };

function buildCard(
  block: Block,
  status: CardStatus,
  waiting: Block | undefined,
  history: History,
  people: Person[],
  now: Date,
  role: Person["role"],
  demo: boolean,
): BuiltCard {
  // A stopped block expects no checks and an unapproved one has none yet: never late or stuck.
  const running = status === "live" && block.approved_at !== null;
  const last = lastCheck(history);

  const since = last?.at ?? block.approved_at;
  const late = running && since !== null && isLate(block.check_times, new Date(since), now);

  const changedAt = lastChangeAt(history, block);
  const stuck =
    running && changedAt !== undefined && isStuck(block, changedAt, now)
      ? { days: quietDays(block.check_times.days, changedAt, now) }
      : null;

  const badges: Badge[] = [];
  if (status !== "stopped" && last !== undefined) {
    for (const source of last.blocked_sources) {
      if (block.sources.includes(source)) badges.push({ kind: "blocked", source });
    }
  }
  if (waiting !== undefined) badges.push({ kind: "waiting", version: waiting.version });

  const items = cardItems(block, history, people);
  const actions: Card["actions"] = {
    edit: role === "coordinator",
    // Only a live card is checked (R10): a stopped or not-yet-approved one has nothing to run.
    runCheck: demo && status === "live",
    history: true,
  };
  if (role === "manager" && waiting !== undefined) actions.approve = { version: waiting.version };

  const card: Card = {
    id: block.id,
    title: block.title,
    version: block.version,
    status,
    stopReason: block.stop_reason,
    items,
    whatChanged: whatChanged(block, history, people),
    lastChecked: { at: last === undefined ? null : sgt(last.at), late },
    stuck,
    badges,
    actions,
  };
  const attention =
    status !== "stopped" && (badges.length > 0 || items.some((i) => i.value === CLAIMED) || late || stuck !== null);
  return { card, block, history, attention };
}

/** Every R37 alert text ends with "Block vN." */
const BLOCK_SUFFIX = /Block v(\d+)\.$/;

/** The alert's block version: its observation's, else its check's, else the R37 text's "Block vN." */
export function alertVersion(alert: Alert, history: History): number | null {
  if (alert.observation_ref !== undefined) {
    const matches = history.observations.filter((o) => o.message_id === alert.observation_ref);
    const found = matches.find((o) => o.item === alert.item) ?? matches[0];
    if (found) return found.block_version;
  }
  const check = history.checks.find((c) => Date.parse(c.at) === Date.parse(alert.at));
  if (check) return check.block_version;
  const match = BLOCK_SUFFIX.exec(alert.text);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const FILE_NAME = /^(.+)\.v([1-9]\d*)\.json$/;

/** An entry's id and version from its raw JSON, falling back to the file name (so a broken file still counts). */
function entryKey(entry: DashboardBlockEntry): { id: string; version: number } {
  const raw = isObject(entry.raw) ? entry.raw : {};
  const fromFile = FILE_NAME.exec(entry.file);
  const id = typeof raw.id === "string" && raw.id !== "" ? raw.id : (fromFile?.[1] ?? entry.file);
  const version =
    typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version > 0
      ? raw.version
      : Number(fromFile?.[2] ?? 0);
  return { id, version };
}

/** R39: a raw rejection that passes `RejectionSchema`, with the manager's name and the time as +08:00; else null. */
export function rejectionOf(value: unknown, people: Person[]): DraftRejection | null {
  const parsed = RejectionSchema.safeParse(value);
  if (!parsed.success) return null;
  const { by, at, reason } = parsed.data;
  return { by: nameOf(people, by), at: sgt(at), reason };
}

/** A draft entry's id, version, title, lint reasons and rejection from its raw JSON (id and version per `entryKey`). */
function draftOf(entry: DashboardBlockEntry, ctx: { now: Date; people: Person[] }): Draft | undefined {
  const raw = entry.raw;
  if (!isObject(raw) || raw.status !== "draft") return undefined;
  const { id, version } = entryKey(entry);
  const title = typeof raw.title === "string" && raw.title !== "" ? raw.title : null;
  return { id, version, title, reasons: lintBlock(raw, ctx), rejection: rejectionOf(raw.rejection, ctx.people) };
}

const byIdThenVersion = (a: { id: string; version: number }, b: { id: string; version: number }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version;

/** The viewer in `people`; throws, naming `caller`, if there is none. */
export function findViewer(people: Person[], viewerId: string, caller: string): Person {
  const viewer = people.find((p) => p.id === viewerId);
  if (viewer === undefined) throw new Error(`${caller}: unknown viewer ${viewerId}.`);
  return viewer;
}

/** R38: the viewer sees a block's alerts only if listed in its `visible_to`. */
export const seesAlerts = (block: Block, viewerId: string): boolean => block.visible_to.includes(viewerId);

/** Builds the dashboard for `viewerId` at `now` (spec §11, ADR 0035). Pure. */
export function buildDashboard({ blocks, histories, people, now, viewerId, demo }: DashboardInput): DashboardView {
  const viewer = findViewer(people, viewerId, "buildDashboard");

  const byId = new Map<string, Block[]>();
  for (const { block } of blocks) {
    if (block === null) continue;
    byId.set(block.id, [...(byId.get(block.id) ?? []), block]);
  }

  const built: BuiltCard[] = [];
  for (const [id, versions] of [...byId].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const chosen = cardVersion(versions);
    if (chosen === undefined) continue;
    const waiting = highest(versions.filter((b) => b.status === "in_review"));
    const history = histories[id] ?? freshHistory(chosen.block);
    built.push(buildCard(chosen.block, chosen.status, waiting, history, people, now, viewer.role, demo));
  }

  const lists: DashboardView["lists"] = { attention: [], watching: [], stopped: [], drafts: [] };
  for (const { card, attention } of built) {
    if (card.status === "stopped") lists.stopped.push(card);
    else if (attention || card.status !== "live") lists.attention.push(card);
    else lists.watching.push(card);
  }

  if (viewer.role === "coordinator") {
    // R39: a draft is listed only while it is its block's highest version.
    const latest = new Map<string, number>();
    for (const { id, version } of blocks.map(entryKey)) latest.set(id, Math.max(latest.get(id) ?? 0, version));
    lists.drafts = blocks
      .map((entry) => draftOf(entry, { now, people }))
      .filter((d): d is Draft => d !== undefined && d.version >= (latest.get(d.id) ?? 0))
      .sort(byIdThenVersion);
  }

  const alerts = built
    .filter(({ block }) => seesAlerts(block, viewer.id))
    .flatMap(({ block, history }) =>
      history.alerts.map((a): DashboardAlert => {
        const change = alertChange(a, block, history, people);
        return {
          at: sgt(a.at),
          blockId: block.id,
          title: block.title,
          version: alertVersion(a, history),
          type: a.type,
          text: a.text,
          ...(change === undefined ? {} : { change }),
        };
      }),
    )
    .map((alert, index) => ({ alert, index }))
    .sort((a, b) => Date.parse(b.alert.at) - Date.parse(a.alert.at) || a.index - b.index)
    .slice(0, LATEST_ALERTS)
    .map(({ alert }) => alert);

  return {
    viewer: { id: viewer.id, name: viewer.name, role: viewer.role },
    now: toSgtIso(now),
    alerts,
    lists,
  };
}
