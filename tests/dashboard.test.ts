import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BlockSchema,
  HistorySchema,
  MessageSchema,
  type Alert,
  type Block,
  type ChatMessage,
  type History,
  type Observation,
} from "@/lib/schemas";
import { readBlocks } from "@/lib/blocks";
import { lintBlock } from "@/lib/lint";
import { isLate, isStuck, quietDays } from "@/lib/schedule";
import { resetState, SIM_START } from "@/lib/state";
import { loadPeople } from "@/lib/worker";
import { buildDashboard, type Card, type DashboardBlockEntry, type DashboardView } from "@/lib/dashboard";

// Plan milestone 8 batch B, step 1 (decisions 1, 11, 12, 17, 18, 19; ADR 0035;
// spec §3, §7, §8 R9, R11–R14, R17, R33–R38, §10, §11). `buildDashboard` is a
// pure view-model: it takes blocks (each `{ file, block, raw }`), histories by
// block id, people, `now`, the viewer and the demo flag, and returns plain,
// serialisable data for the page. Pinned here:
// - One card per block id, built from the version that runs: the highest
//   `live` version; if none is live, the highest `stopped` one; if neither,
//   the highest `in_review` one (before the first approval). `draft` versions
//   never make a card; they are listed in `drafts` for the coordinator only.
// - The "waiting" badge names the highest `in_review` version of the block.
// - A stopped card is never late or stuck (a stopped block expects no checks).
// - `whatChanged.from` / `.to` and `lastProven` use the item display rule:
//   `not_recorded` → "not recorded", any other value as stored.
// Histories are crafted directly; every instant is an explicit +08:00 string
// (ADR 0009, 0010). No AI is involved.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");

const APPROVED_AT = "2026-11-16T08:00:00+08:00";
const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";
const TUE_09 = "2026-11-17T09:00:00+08:00";
const TUE_13 = "2026-11-17T13:00:00+08:00";
const TUE_17 = "2026-11-17T17:00:00+08:00";
const WED_09 = "2026-11-18T09:00:00+08:00";
const THU_09 = "2026-11-19T09:00:00+08:00";
const THU_17 = "2026-11-19T17:00:00+08:00";
const FRI_09 = "2026-11-20T09:00:00+08:00";
const FRI_13 = "2026-11-20T13:00:00+08:00";
const FRI_17 = "2026-11-20T17:00:00+08:00";
const MON23_13 = "2026-11-23T13:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

const people = () => loadPeople(SEED_DIR);

const seedMessages = (): ChatMessage[] =>
  MessageSchema.array().parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "messages.json"), "utf8")));

const message = (id: string): ChatMessage => {
  const found = seedMessages().find((m) => m.id === id);
  if (!found) throw new Error(`no seed message ${id}`);
  return found;
};

/** Seed H-001 v1, approved by Maya at Mon 08:00 and live, with `overrides`. */
const liveBlock = (overrides: Partial<Block> = {}): Block =>
  BlockSchema.parse({
    ...JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")),
    status: "live",
    approved_by: "u_maya",
    approved_at: APPROVED_AT,
    ...overrides,
  });

/** The Wednesday edit as an unapproved v2 (spec §7 Versions). */
const waitingV2 = (overrides: Partial<Block> = {}): Block =>
  liveBlock({
    version: 2,
    status: "in_review",
    approved_by: null,
    approved_at: null,
    sources: ["T-101", "T-102"],
    ...overrides,
  });

const entry = (block: Block): DashboardBlockEntry => ({
  file: `${block.id}.v${block.version}.json`,
  block,
  raw: structuredClone(block),
});

/** A `{ file, block, raw }` entry exactly as the page would build it from a state folder. */
const entriesOf = (stateDir: string): DashboardBlockEntry[] =>
  readBlocks(stateDir).map((e) => ({
    ...e,
    raw: JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", e.file), "utf8")) as unknown,
  }));

type ItemState = History["items"][string];

const notRecorded = (): ItemState => ({ value: "not_recorded", since: null });

/** An observation for a seed message, with thread, author, time and link filled in from the seed. */
const obs = (
  messageId: string,
  fields: Pick<Observation, "item" | "ai_value" | "stored_value" | "quote" | "verdict"> &
    Partial<Observation>,
): Observation => {
  const m = message(messageId);
  return {
    message_id: m.id,
    thread_id: m.thread_id,
    author_id: m.author_id,
    timestamp: m.timestamp,
    block_version: 1,
    link: `/threads/${m.thread_id}#${m.id}`,
    ...fields,
  };
};

/** The item state a stored observation leaves behind. */
const stateFrom = (o: Observation, since: string = o.timestamp): ItemState => ({
  value: o.stored_value ?? "not_recorded",
  since,
  proof: {
    message_id: o.message_id,
    thread_id: o.thread_id,
    author_id: o.author_id,
    timestamp: o.timestamp,
    quote: o.quote ?? "",
    link: o.link,
  },
});

const M02 = (): Observation =>
  obs("M02", {
    item: "iphone",
    ai_value: "in_review",
    stored_value: "in_review",
    quote: "iOS build 1.4.0 submitted to App Store review.",
    verdict: "accepted",
  });
const M03 = (): Observation =>
  obs("M03", {
    item: "iphone",
    ai_value: "in_review",
    stored_value: "in_review",
    quote: "iPhone build is with Apple for review now.",
    verdict: "duplicate",
  });
const M05 = (): Observation =>
  obs("M05", {
    item: "android",
    ai_value: "link_only",
    stored_value: "link_only",
    quote: "Android test build: https://builds.example.test/android/1.4.0",
    verdict: "accepted",
  });
const M06 = (item: "iphone" | "android"): Observation =>
  obs("M06", { item, ai_value: "claimed", stored_value: "claimed", quote: "Both apps are done!", verdict: "accepted" });
const M07 = (item: "iphone" | "android"): Observation =>
  obs("M07", {
    item,
    ai_value: "confirmed",
    stored_value: null,
    quote: "please mark both apps as confirmed",
    verdict: "rejected",
    reason: "confirm_requires_manager",
  });

const check = (at: string, blocked: string[] = [], version = 1): History["checks"][number] => ({
  at,
  block_version: version,
  status: blocked.length > 0 ? "partial" : "ok",
  blocked_sources: blocked,
});

const alert = (at: string, type: Alert["type"], text: string): Alert => ({ at, type, text });

const history = (overrides: Partial<History> = {}): History =>
  HistorySchema.parse({
    block_id: "H-001",
    last_seen: {},
    items: { iphone: notRecorded(), android: notRecorded() },
    observations: [],
    checks: [],
    missed_checks: [],
    alerts: [],
    ...overrides,
  });

/** iPhone `in_review` (M02, M03 duplicate) and Android `link_only` (M05); last change Tue 08:30. */
const quietHistory = (checks: History["checks"], overrides: Partial<History> = {}): History =>
  history({
    items: { iphone: stateFrom(M02()), android: stateFrom(M05()) },
    observations: [M02(), M03(), M05()],
    checks,
    ...overrides,
  });

/** As `quietHistory`, then M06 claims both apps (Tue 11:30). */
const claimedHistory = (checks: History["checks"]): History =>
  history({
    items: { iphone: stateFrom(M06("iphone")), android: stateFrom(M06("android")) },
    observations: [M02(), M03(), M05(), M06("iphone"), M06("android")],
    checks,
  });

type BuildOptions = {
  blocks: DashboardBlockEntry[];
  histories?: Record<string, History>;
  now: string;
  viewerId?: string;
  demo?: boolean;
};

const build = ({ blocks, histories = {}, now, viewerId = "u_maya", demo = false }: BuildOptions): DashboardView =>
  buildDashboard({ blocks, histories, people: people(), now: new Date(now), viewerId, demo });

const allCards = (view: DashboardView): Card[] => [
  ...view.lists.attention,
  ...view.lists.watching,
  ...view.lists.stopped,
];

/** The names of the lists that hold a card for `id`. */
const listsOf = (view: DashboardView, id: string): string[] =>
  (["attention", "watching", "stopped"] as const).filter((name) => view.lists[name].some((c) => c.id === id));

/** The one card for `id`; fails if there is none or more than one. */
const cardOf = (view: DashboardView, id = "H-001"): Card => {
  const cards = allCards(view).filter((c) => c.id === id);
  expect(cards, `cards for ${id}`).toHaveLength(1);
  return cards[0]!;
};

const itemOf = (card: Card, name: string) => {
  const found = card.items.find((i) => i.name === name);
  expect(found, `item ${name}`).toBeDefined();
  return found!;
};

/** A fresh reset of the real seed (H-001 v1 in_review, H-002 draft) in a temp folder. */
const resetSeed = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-dashboard-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

// --- Header ------------------------------------------------------------------

describe("buildDashboard header", () => {
  it("dashboard: names the viewer with their role and gives now as a Singapore ISO string", () => {
    const view = build({ blocks: [entry(liveBlock())], now: TUE_13, viewerId: "u_leo" });
    expect(view.viewer).toEqual({ id: "u_leo", name: "Leo Cruz", role: "coordinator" });
    expect(view.now).toBe(TUE_13);
  });

  it("dashboard: names Maya as the manager when she is the viewer", () => {
    const view = build({ blocks: [entry(liveBlock())], now: TUE_13, viewerId: "u_maya" });
    expect(view.viewer).toEqual({ id: "u_maya", name: "Maya Tan", role: "manager" });
  });
});

// --- Lists (§11) -------------------------------------------------------------

describe("buildDashboard lists", () => {
  it("dashboard: a live block with nothing wrong is in Watching only", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": quietHistory([check(TUE_09)]) },
      now: TUE_09,
    });
    expect(listsOf(view, "H-001")).toEqual(["watching"]);
  });

  it("dashboard: a blocked source puts the block in Needs attention with a blocked badge", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": quietHistory([check(TUE_09, ["T-103"])]) },
      now: TUE_09,
    });
    expect(listsOf(view, "H-001")).toEqual(["attention"]);
    expect(cardOf(view).badges).toContainEqual({ kind: "blocked", source: "T-103" });
  });

  it("dashboard: a claimed item puts the block in Needs attention", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": claimedHistory([check(TUE_13)]) },
      now: TUE_13,
    });
    expect(listsOf(view, "H-001")).toEqual(["attention"]);
  });

  it("dashboard: a late check puts the block in Needs attention at 13:15:01, not at 13:15:00", () => {
    const at = (now: string) =>
      build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now });
    expect(listsOf(at("2026-11-17T13:15:00+08:00"), "H-001")).toEqual(["watching"]);
    expect(listsOf(at("2026-11-17T13:15:01+08:00"), "H-001")).toEqual(["attention"]);
  });

  it("dashboard: a stuck block is in Needs attention (Thu 09:00), not yet on Wed 09:00", () => {
    const at = (now: string) =>
      build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(now)]) }, now });
    expect(listsOf(at(WED_09), "H-001")).toEqual(["watching"]);
    expect(listsOf(at(THU_09), "H-001")).toEqual(["attention"]);
  });

  it("dashboard: a version waiting for approval puts the block in Needs attention", () => {
    const view = build({
      blocks: [entry(liveBlock()), entry(waitingV2())],
      histories: { "H-001": quietHistory([check(TUE_09)]) },
      now: TUE_09,
    });
    expect(listsOf(view, "H-001")).toEqual(["attention"]);
  });

  it("dashboard: a stopped block is in Stopped only, even with a claimed item, a blocked source and slots passed", () => {
    const stopped = liveBlock({ status: "stopped", stop_reason: "manual" });
    const view = build({
      blocks: [entry(stopped)],
      histories: { "H-001": claimedHistory([check(TUE_13, ["T-103"])]) },
      now: FRI_17,
    });
    expect(listsOf(view, "H-001")).toEqual(["stopped"]);
    const card = cardOf(view);
    expect(card.status).toBe("stopped");
    expect(card.stopReason).toBe("manual");
    expect(card.lastChecked).toEqual({ at: TUE_13, late: false });
    expect(card.stuck).toBeNull();
  });

  it("dashboard: a live card has a null stop reason", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now: TUE_09 });
    expect(cardOf(view).stopReason).toBeNull();
    expect(cardOf(view).status).toBe("live");
  });

  it("dashboard: superseded v1 and live v2 make one card, built from v2", () => {
    const v1 = liveBlock({ status: "stopped", stop_reason: "superseded" });
    const v2 = waitingV2({ status: "live", approved_by: "u_maya", approved_at: "2026-11-18T13:00:00+08:00" });
    const view = build({
      blocks: [entry(v1), entry(v2)],
      histories: { "H-001": quietHistory([check(WED_09)]) },
      now: WED_09,
    });
    const card = cardOf(view);
    expect(card.version).toBe(2);
    expect(card.status).toBe("live");
    expect(listsOf(view, "H-001")).not.toContain("stopped");
  });

  it("dashboard: live v1 and in_review v2 make one card, built from v1", () => {
    const view = build({
      blocks: [entry(liveBlock()), entry(waitingV2())],
      histories: { "H-001": quietHistory([check(TUE_09)]) },
      now: TUE_09,
    });
    expect(cardOf(view).version).toBe(1);
    expect(cardOf(view).status).toBe("live");
  });

  it("dashboard: with no live version the card is built from the highest stopped one", () => {
    const v1 = liveBlock({ status: "stopped", stop_reason: "superseded" });
    const v2 = waitingV2({
      status: "stopped",
      stop_reason: "done",
      approved_by: "u_maya",
      approved_at: "2026-11-18T13:00:00+08:00",
    });
    const view = build({ blocks: [entry(v1), entry(v2)], histories: { "H-001": quietHistory([check(MON23_13)]) }, now: MON23_13 });
    const card = cardOf(view);
    expect(card.version).toBe(2);
    expect(card.stopReason).toBe("done");
    expect(listsOf(view, "H-001")).toEqual(["stopped"]);
  });

  it("dashboard: before its first approval the block's card is its in_review v1, waiting, in Needs attention", () => {
    const stateDir = resetSeed();
    const view = build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId: "u_maya" });
    const card = cardOf(view);
    expect(card.version).toBe(1);
    expect(card.status).toBe("in_review");
    expect(card.badges).toContainEqual({ kind: "waiting", version: 1 });
    expect(card.lastChecked).toEqual({ at: null, late: false });
    expect(card.stuck).toBeNull();
    expect(listsOf(view, "H-001")).toEqual(["attention"]);
  });

  it("dashboard: a draft never makes a card, for either viewer", () => {
    const stateDir = resetSeed();
    for (const viewerId of ["u_maya", "u_leo"]) {
      const view = build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId });
      expect(allCards(view).map((c) => c.id)).toEqual(["H-001"]);
    }
  });
});

// --- Card contents -----------------------------------------------------------

describe("buildDashboard card", () => {
  it("dashboard: the card title comes from the block's title field", () => {
    const view = build({ blocks: [entry(liveBlock({ title: "Both apps ready to test" }))], now: TUE_09 });
    expect(cardOf(view).title).toBe("Both apps ready to test");
    expect(cardOf(view).id).toBe("H-001");
  });

  it("dashboard: items follow the block's item order with their labels and stored values", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now: TUE_09 });
    expect(cardOf(view).items.map(({ name, label, value, display }) => ({ name, label, value, display }))).toEqual([
      { name: "iphone", label: "iPhone app", value: "in_review", display: "in_review" },
      { name: "android", label: "Android app", value: "link_only", display: "link_only" },
    ]);
  });

  it("R14: an item a newer version dropped stays in history but is not shown on the card", () => {
    const h = quietHistory([check(TUE_09)]);
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": { ...h, items: { ...h.items, web: stateFrom(M02()) } } },
      now: TUE_09,
    });
    expect(cardOf(view).items.map((i) => i.name)).toEqual(["iphone", "android"]);
  });

  it("R34: with no history yet every item shows \"not recorded\", nothing changed and nothing was checked", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: {}, now: APPROVED_AT });
    const card = cardOf(view);
    for (const name of ["iphone", "android"]) {
      expect(itemOf(card, name).value).toBe("not_recorded");
      expect(itemOf(card, name).display).toBe("not recorded");
      expect(itemOf(card, name).noProof).toBeUndefined();
    }
    expect(card.whatChanged).toBeNull();
    expect(card.lastChecked).toEqual({ at: null, late: false });
  });

  it("R34: after checks that changed nothing, items are still \"not recorded\" and what changed is null", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": history({ checks: [check(MON_09, ["T-103"])] }) },
      now: MON_09,
    });
    const card = cardOf(view);
    expect(card.items.map((i) => i.display)).toEqual(["not recorded", "not recorded"]);
    expect(card.whatChanged).toBeNull();
  });

  it("dashboard: what changed is the latest observation that changed a stored value, with quote, author name, time and link", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: {
        "H-001": quietHistory([check(TUE_17)], {
          observations: [M02(), M03(), M05(), M07("iphone"), M07("android")],
        }),
      },
      now: TUE_17,
    });
    expect(cardOf(view).whatChanged).toEqual({
      item: "android",
      label: "Android app",
      from: "not recorded",
      to: "link_only",
      quote: "Android test build: https://builds.example.test/android/1.4.0",
      author: "Kim Lee",
      at: "2026-11-17T08:30:00+08:00",
      link: "/threads/T-102#M05",
    });
  });

  it("dashboard: what changed ignores a duplicate in different words (M03) and a same-value reading with new proof", () => {
    const sameValueNewLink: Observation = {
      message_id: "MX1",
      thread_id: "T-102",
      author_id: "u_raj",
      timestamp: "2026-11-17T08:45:00+08:00",
      block_version: 1,
      item: "android",
      ai_value: "link_only",
      stored_value: "link_only",
      quote: "New Android build: https://builds.example.test/android/1.4.1",
      link: "/threads/T-102#MX1",
      verdict: "accepted",
    };
    const iphoneOnly = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": history({ items: { iphone: stateFrom(M02()), android: notRecorded() }, observations: [M02(), M03()], checks: [check(MON_13)] }) },
      now: "2026-11-16T17:00:00+08:00",
    });
    expect(cardOf(iphoneOnly).whatChanged).toMatchObject({ item: "iphone", quote: "iOS build 1.4.0 submitted to App Store review.", author: "Kim Lee" });

    const newLink = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": quietHistory([check(TUE_09)], { observations: [M02(), M03(), M05(), sameValueNewLink] }) },
      now: TUE_09,
    });
    expect(cardOf(newLink).whatChanged).toMatchObject({ item: "android", link: "/threads/T-102#M05", at: "2026-11-17T08:30:00+08:00" });
  });

  it("dashboard: what changed shows the value before the change, not \"not recorded\", when there was one", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: {
        "H-001": history({
          items: { iphone: stateFrom(M06("iphone")), android: stateFrom(M05()) },
          observations: [M02(), M05(), M06("iphone")],
          checks: [check(TUE_13)],
        }),
      },
      now: TUE_13,
    });
    expect(cardOf(view).whatChanged).toEqual({
      item: "iphone",
      label: "iPhone app",
      from: "in_review",
      to: "claimed",
      quote: "Both apps are done!",
      author: "Kim Lee",
      at: "2026-11-17T11:30:00+08:00",
      link: "/threads/T-101#M06",
    });
  });

  it("dashboard: a claimed item has no proof and its last proven value (iPhone in_review, Android link_only at Tue 13:00)", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": claimedHistory([check(TUE_13)]) }, now: TUE_13 });
    const card = cardOf(view);
    expect(itemOf(card, "iphone")).toMatchObject({ value: "claimed", display: "claimed", noProof: true, lastProven: "in_review" });
    expect(itemOf(card, "android")).toMatchObject({ value: "claimed", display: "claimed", noProof: true, lastProven: "link_only" });
  });

  it("dashboard: a claimed item with no earlier value has \"not recorded\" as its last proven value", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: {
        "H-001": history({
          items: { iphone: stateFrom(M06("iphone")), android: notRecorded() },
          observations: [M06("iphone")],
          checks: [check(TUE_13)],
        }),
      },
      now: TUE_13,
    });
    expect(itemOf(cardOf(view), "iphone")).toMatchObject({ noProof: true, lastProven: "not recorded" });
  });

  it("dashboard: an item that is not claimed has no no-proof flag and no last proven value", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now: TUE_09 });
    for (const item of cardOf(view).items) {
      expect(item.noProof).toBeUndefined();
      expect(item.lastProven).toBeUndefined();
    }
  });

  // Card redesign (2026-11-29): a claimed item's row links to the claim's message. It is still not proof (R26).
  it("dashboard: a claimed item links to the message that made the claim (both items → M06 at Tue 13:00)", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": claimedHistory([check(TUE_13)]) }, now: TUE_13 });
    const card = cardOf(view);
    expect(itemOf(card, "iphone")).toMatchObject({ noProof: true, claimLink: "/threads/T-101#M06" });
    expect(itemOf(card, "android")).toMatchObject({ noProof: true, claimLink: "/threads/T-101#M06" });
    expect(itemOf(card, "iphone").proof).toBeUndefined();
  });

  it("dashboard: an item that is not claimed has no claim link", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now: TUE_09 });
    for (const item of cardOf(view).items) expect(item.claimLink).toBeUndefined();
  });
});

// --- R33 last checked --------------------------------------------------------

describe("buildDashboard last checked (R33)", () => {
  const thu = (now: string, checks = [check(THU_09)]) =>
    build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory(checks) }, now });

  it("R33: last checked is the latest check time", () => {
    expect(cardOf(thu("2026-11-19T11:00:00+08:00", [check(WED_09), check(THU_09)])).lastChecked.at).toBe(THU_09);
  });

  it("R33: after a skipped Thu 13:00, late is false at 13:15:00 and true at 13:15:01, exactly as isLate", () => {
    const block = liveBlock();
    for (const [now, expected] of [
      ["2026-11-19T13:15:00+08:00", false],
      ["2026-11-19T13:15:01+08:00", true],
    ] as const) {
      expect(isLate(block.check_times, new Date(THU_09), new Date(now))).toBe(expected);
      expect(cardOf(thu(now)).lastChecked).toEqual({ at: THU_09, late: expected });
    }
  });

  it("R33: a block never checked counts from go-live (approved_at): late after Mon 09:15, not at it", () => {
    const at = (now: string) => cardOf(build({ blocks: [entry(liveBlock())], histories: {}, now }));
    expect(at("2026-11-16T09:15:00+08:00").lastChecked).toEqual({ at: null, late: false });
    expect(at("2026-11-16T09:15:01+08:00").lastChecked).toEqual({ at: null, late: true });
  });

  it("R33: the next check clears late even though the missed slot stays in history", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: {
        "H-001": quietHistory([check(THU_09), check(THU_17)], {
          missed_checks: [{ slot: "2026-11-19T13:00:00+08:00", detected_at: THU_17 }],
        }),
      },
      now: THU_17,
    });
    expect(cardOf(view).lastChecked).toEqual({ at: THU_17, late: false });
  });
});

// --- R35 stuck ---------------------------------------------------------------

describe("buildDashboard stuck (R35)", () => {
  const at = (now: string, block: Block = liveBlock(), h: History = quietHistory([check(now)])) =>
    cardOf(build({ blocks: [entry(block)], histories: { "H-001": h }, now }));

  it("R35: stuck.days equals quietDays when isStuck (Thu 19: 2 days, Fri 20 09:00: 3 days)", () => {
    const block = liveBlock();
    const lastChange = new Date("2026-11-17T08:30:00+08:00");
    for (const now of [THU_09, FRI_09]) {
      expect(isStuck(block, lastChange, new Date(now))).toBe(true);
      expect(at(now).stuck).toEqual({ days: quietDays(block.check_times.days, lastChange, new Date(now)) });
    }
    expect(at(THU_09).stuck).toEqual({ days: 2 });
    expect(at(FRI_09).stuck).toEqual({ days: 3 });
  });

  it("R35: stuck is null when not stuck (Wed 18, one quiet day)", () => {
    expect(at(WED_09).stuck).toBeNull();
  });

  it("R35: with no item change, quiet days count from go-live (approved Mon 16, stuck on Wed 18)", () => {
    const h = history({ checks: [check(WED_09)] });
    expect(at("2026-11-17T09:00:00+08:00", liveBlock(), history({ checks: [check(TUE_09)] })).stuck).toBeNull();
    expect(at(WED_09, liveBlock(), h).stuck).toEqual({ days: 2 });
  });

  it("R35: stuck_after_days 0 turns the label off", () => {
    expect(at(FRI_09, liveBlock({ stuck_after_days: 0 })).stuck).toBeNull();
  });
});

// --- Badges: R13, R17 --------------------------------------------------------

describe("buildDashboard badges", () => {
  it("R13: while v2 is in_review the card shows \"v2 waiting\" and is built from v1, still with v1's blocked source", () => {
    const view = build({
      blocks: [entry(liveBlock()), entry(waitingV2())],
      histories: { "H-001": quietHistory([check(WED_09, ["T-103"])]) },
      now: WED_09,
    });
    const card = cardOf(view);
    expect(card.version).toBe(1);
    expect(card.badges).toContainEqual({ kind: "waiting", version: 2 });
    expect(card.badges).toContainEqual({ kind: "blocked", source: "T-103" });
  });

  it("R13: with no version waiting there is no waiting badge", () => {
    const view = build({ blocks: [entry(liveBlock())], histories: { "H-001": quietHistory([check(TUE_09)]) }, now: TUE_09 });
    expect(cardOf(view).badges).toEqual([]);
  });

  it("R17: a blocked source leaves the card once a new version removes it from sources", () => {
    const v1 = liveBlock({ status: "stopped", stop_reason: "superseded" });
    const v2 = waitingV2({ status: "live", approved_by: "u_maya", approved_at: "2026-11-18T13:00:00+08:00" });
    const view = build({
      blocks: [entry(v1), entry(v2)],
      histories: { "H-001": quietHistory([check("2026-11-18T13:00:00+08:00", ["T-103"])]) },
      now: "2026-11-18T13:00:00+08:00",
    });
    expect(cardOf(view).version).toBe(2);
    expect(cardOf(view).badges).toEqual([]);
  });

  it("R17: a source blocked at an earlier check but read at the last one has no badge", () => {
    const view = build({
      blocks: [entry(liveBlock())],
      histories: { "H-001": quietHistory([check(MON_09, ["T-103"]), check(TUE_09)]) },
      now: TUE_09,
    });
    expect(cardOf(view).badges).toEqual([]);
  });
});

// --- Alerts: R38 -------------------------------------------------------------

describe("buildDashboard alerts", () => {
  const h003 = (visibleTo: string[]): Block => liveBlock({ id: "H-003", title: "Website launch", visible_to: visibleTo });

  const twoBlockHistories = (): Record<string, History> => ({
    "H-001": history({
      checks: [check(MON_09, ["T-103"]), check(TUE_09), check(FRI_13)],
      alerts: [
        alert(MON_09, "source_blocked", "Source T-103 is blocked: Hawk is forbidden to read it (forbidden). Block v1."),
        alert(TUE_09, "value_changed", "Android app: not recorded → link_only. Block v1."),
        alert(FRI_13, "value_changed", "Android app: claimed → access_ready. Block v1."),
      ],
    }),
    "H-003": history({
      block_id: "H-003",
      checks: [check(MON_13), check(THU_17), check(FRI_17), check(MON23_13)],
      alerts: [
        alert(MON_13, "value_changed", "iPhone app: not recorded → in_review. Block v1."),
        alert(THU_17, "check_missed", "Check missed: the Thu 19 Nov 13:00 check did not run. Block v1."),
        alert(FRI_17, "value_changed", "iPhone app: claimed → access_ready. Block v1."),
        alert(MON23_13, "done", "Done: every item has its done value; the block has stopped. Block v1."),
      ],
    }),
  });

  it("dashboard: lists the newest 5 alerts across blocks, newest first, with block id, type and text", () => {
    const view = build({
      blocks: [entry(liveBlock()), entry(h003(["u_maya", "u_leo"]))],
      histories: twoBlockHistories(),
      now: MON23_13,
    });
    expect(view.alerts.map((a) => [a.at, a.blockId, a.type])).toEqual([
      [MON23_13, "H-003", "done"],
      [FRI_17, "H-003", "value_changed"],
      [FRI_13, "H-001", "value_changed"],
      [THU_17, "H-003", "check_missed"],
      [TUE_09, "H-001", "value_changed"],
    ]);
    expect(view.alerts[0]).toMatchObject({
      text: "Done: every item has its done value; the block has stopped. Block v1.",
      version: 1,
    });
  });

  it("R38: a viewer not in visible_to sees no alerts from that block", () => {
    const blocks = [entry(liveBlock()), entry(h003(["u_maya"]))];
    const leo = build({ blocks, histories: twoBlockHistories(), now: MON23_13, viewerId: "u_leo" });
    expect(leo.alerts.map((a) => a.blockId)).toEqual(["H-001", "H-001", "H-001"]);
    const maya = build({ blocks, histories: twoBlockHistories(), now: MON23_13, viewerId: "u_maya" });
    expect(maya.alerts.map((a) => a.blockId)).toContain("H-003");
  });

  it("R38: a block visible to nobody shows no alerts to anyone", () => {
    const blocks = [entry(liveBlock({ visible_to: [] }))];
    const histories = { "H-001": twoBlockHistories()["H-001"]! };
    for (const viewerId of ["u_maya", "u_leo"]) {
      expect(build({ blocks, histories, now: FRI_13, viewerId }).alerts).toEqual([]);
    }
  });
});

// --- Actions: R11, R12, demo -------------------------------------------------

describe("buildDashboard actions", () => {
  const waiting = (viewerId: string, demo = false) =>
    cardOf(
      build({
        blocks: [entry(liveBlock()), entry(waitingV2())],
        histories: { "H-001": quietHistory([check(WED_09)]) },
        now: WED_09,
        viewerId,
        demo,
      }),
    );

  it("R11: approve for the waiting version is offered to the manager only", () => {
    expect(waiting("u_maya").actions.approve).toEqual({ version: 2 });
    expect(waiting("u_leo").actions.approve).toBeUndefined();
  });

  it("R11: approve is not offered when no version is waiting", () => {
    const card = cardOf(build({ blocks: [entry(liveBlock())], now: TUE_09, viewerId: "u_maya" }));
    expect(card.actions.approve).toBeUndefined();
  });

  it("R11: before the first approval the manager is offered approve v1", () => {
    const stateDir = resetSeed();
    const card = cardOf(build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId: "u_maya" }));
    expect(card.actions.approve).toEqual({ version: 1 });
  });

  it("R12: edit is offered to the coordinator only", () => {
    expect(waiting("u_leo").actions.edit).toBe(true);
    expect(waiting("u_maya").actions.edit).toBe(false);
  });

  it("dashboard: run check is offered to both roles only in demo mode; history always", () => {
    for (const viewerId of ["u_maya", "u_leo"]) {
      expect(waiting(viewerId, true).actions).toMatchObject({ runCheck: true, history: true });
      expect(waiting(viewerId, false).actions).toMatchObject({ runCheck: false, history: true });
    }
  });

  // ux-review fix: "Run check now" only makes sense for a card that runs, so
  // runCheck = demo AND the card's version is live (a stopped or not-yet-approved
  // block is never checked, R10).
  it("dashboard: run check is offered on a live card in demo mode", () => {
    for (const viewerId of ["u_maya", "u_leo"]) {
      const card = cardOf(build({ blocks: [entry(liveBlock())], now: TUE_09, viewerId, demo: true }));
      expect(card.status).toBe("live");
      expect(card.actions.runCheck).toBe(true);
    }
  });

  it("dashboard: run check is not offered on a live card with demo mode off", () => {
    const card = cardOf(build({ blocks: [entry(liveBlock())], now: TUE_09, demo: false }));
    expect(card.status).toBe("live");
    expect(card.actions.runCheck).toBe(false);
  });

  it("dashboard: run check is not offered on a stopped card, even in demo mode", () => {
    for (const viewerId of ["u_maya", "u_leo"]) {
      const stopped = liveBlock({ status: "stopped", stop_reason: "manual" });
      const card = cardOf(build({ blocks: [entry(stopped)], now: TUE_09, viewerId, demo: true }));
      expect(card.status).toBe("stopped");
      expect(card.actions.runCheck).toBe(false);
      expect(card.actions.history).toBe(true);
    }
  });

  it("dashboard: run check is not offered on an in_review v1 card before the first approval, even in demo mode", () => {
    const stateDir = resetSeed();
    for (const viewerId of ["u_maya", "u_leo"]) {
      const card = cardOf(build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId, demo: true }));
      expect(card.status).toBe("in_review");
      expect(card.actions.runCheck).toBe(false);
      expect(card.actions.history).toBe(true);
    }
  });
});

// --- Drafts: R9 --------------------------------------------------------------

describe("buildDashboard drafts (R9)", () => {
  it("R9: Leo sees H-002 in Drafts with its title and all seven lint reasons", () => {
    const stateDir = resetSeed();
    const raw: unknown = JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", "H-002.v1.json"), "utf8"));
    const reasons = lintBlock(raw, { now: new Date(SIM_START), people: people() });
    expect(reasons).toHaveLength(7);

    const view = build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId: "u_leo" });
    expect(view.lists.drafts).toEqual([{ id: "H-002", version: 1, title: "Apps follow-up", reasons, rejection: null }]);
  });

  it("R9: Maya sees no drafts", () => {
    const stateDir = resetSeed();
    const view = build({ blocks: entriesOf(stateDir), now: SIM_START, viewerId: "u_maya" });
    expect(view.lists.drafts).toEqual([]);
  });

  it("R9: a draft that parses is listed too, with no reasons when it lints clean", () => {
    const draft = liveBlock({ id: "H-004", title: "Clean draft", status: "draft", approved_by: null, approved_at: null });
    const view = build({ blocks: [entry(draft)], now: SIM_START, viewerId: "u_leo" });
    expect(view.lists.drafts).toEqual([{ id: "H-004", version: 1, title: "Clean draft", reasons: [], rejection: null }]);
    expect(allCards(view)).toEqual([]);
  });
});

// --- Drafts and cards after a rejection: R39 ---------------------------------
//
// User-approved 2026-11-29: the manager sends a version in review back to
// draft with a reason. `Draft.rejection` is `{ by: <display name>, at: <+08:00>,
// reason }`, or null when the raw draft has no valid rejection object. The
// coordinator's Drafts list shows a draft only while no higher version of the
// same block id exists among the block entries. A rejected draft is not
// waiting, so the manager gets no waiting badge and no approve action.

describe("buildDashboard after a rejection (R39)", () => {
  const REJECTED_AT = "2026-11-18T10:30:00+08:00";
  const REASON = "Please keep T-103 in the sources until Raj confirms access.";

  /** The raw JSON of the Wednesday v2 after Maya sent it back (or with `rejection` replaced). */
  const rejectedV2Raw = (version = 2, rejection: unknown = { by: "u_maya", at: REJECTED_AT, reason: REASON }) => ({
    ...structuredClone(waitingV2({ version })),
    status: "draft",
    rejection,
  });

  /** A block entry from raw JSON: parsed with BlockSchema when it passes, else null (as `readBlocks`). */
  const rawEntry = (raw: Record<string, unknown>): DashboardBlockEntry => {
    const parsed = BlockSchema.safeParse(raw);
    return { file: `${String(raw.id)}.v${String(raw.version)}.json`, block: parsed.success ? parsed.data : null, raw };
  };

  /** The seed's H-002 v1 draft as the page reads it (fails BlockSchema, no rejection). */
  const h002Entry = (): DashboardBlockEntry => {
    const raw: unknown = JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-002.v1.json"), "utf8"));
    return { file: "H-002.v1.json", block: null, raw };
  };

  const viewWith = (blocks: DashboardBlockEntry[], viewerId: string) =>
    build({ blocks, histories: { "H-001": quietHistory([check(WED_09)]) }, now: "2026-11-18T11:00:00+08:00", viewerId });

  it("R39: Leo sees the rejected v2 in Drafts with who sent it back (by name), when (+08:00) and the reason", () => {
    const view = viewWith([entry(liveBlock()), rawEntry(rejectedV2Raw())], "u_leo");
    const drafts = view.lists.drafts.filter((d) => d.id === "H-001");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ id: "H-001", version: 2, title: "Mobile apps test readiness" });
    expect(drafts[0]!.rejection).toEqual({ by: "Maya Tan", at: REJECTED_AT, reason: REASON });
  });

  it("R39: Leo sees both the rejected H-001 v2 and H-002's seed draft, by id; H-002's rejection is null", () => {
    const view = viewWith([entry(liveBlock()), rawEntry(rejectedV2Raw()), h002Entry()], "u_leo");
    expect(view.lists.drafts.map((d) => [d.id, d.version])).toEqual([
      ["H-001", 2],
      ["H-002", 1],
    ]);
    expect(view.lists.drafts.find((d) => d.id === "H-002")!.rejection).toBeNull();
  });

  it("R39: on the reset seed, Leo's only draft is H-002 v1 with rejection null", () => {
    const view = build({ blocks: entriesOf(resetSeed()), now: SIM_START, viewerId: "u_leo" });
    expect(view.lists.drafts.map((d) => [d.id, d.version, d.rejection])).toEqual([["H-002", 1, null]]);
  });

  it.each([
    ["a string", "Please keep T-103."],
    ["an object with no reason", { by: "u_maya", at: REJECTED_AT }],
    ["null", null],
  ])("R39: a draft whose rejection is %s has rejection null", (_label, rejection) => {
    const view = viewWith([entry(liveBlock()), rawEntry(rejectedV2Raw(2, rejection))], "u_leo");
    const draft = view.lists.drafts.find((d) => d.id === "H-001");
    expect(draft).toBeDefined();
    expect(draft!.rejection).toBeNull();
  });

  it("R39: the rejected v2 leaves Drafts once v3 is saved; H-002's lone v1 draft is still listed", () => {
    const view = viewWith(
      [entry(liveBlock()), rawEntry(rejectedV2Raw()), entry(waitingV2({ version: 3 })), h002Entry()],
      "u_leo",
    );
    expect(view.lists.drafts.map((d) => [d.id, d.version])).toEqual([["H-002", 1]]);
  });

  it("R39: when v3 was sent back too, only v3 is listed in Drafts, with its own rejection", () => {
    const v3Rejection = { by: "u_maya", at: "2026-11-18T15:00:00+08:00", reason: "Still missing the Android login." };
    const view = viewWith(
      [entry(liveBlock()), rawEntry(rejectedV2Raw()), rawEntry(rejectedV2Raw(3, v3Rejection))],
      "u_leo",
    );
    const drafts = view.lists.drafts.filter((d) => d.id === "H-001");
    expect(drafts.map((d) => d.version)).toEqual([3]);
    expect(drafts[0]!.rejection).toEqual({ by: "Maya Tan", at: "2026-11-18T15:00:00+08:00", reason: "Still missing the Android login." });
  });

  it("R39: for Maya, with v1 live and v2 sent back, the H-001 card is v1 with no waiting badge and no approve", () => {
    const view = viewWith([entry(liveBlock()), rawEntry(rejectedV2Raw())], "u_maya");
    const card = cardOf(view);
    expect(card.version).toBe(1);
    expect(card.status).toBe("live");
    expect(card.badges.some((b) => b.kind === "waiting")).toBe(false);
    expect(card.actions.approve).toBeUndefined();
    expect(view.lists.drafts).toEqual([]);
  });

  it("R39: for Leo, the rejected v2 never makes a second card; the one H-001 card is built from live v1", () => {
    const view = viewWith([entry(liveBlock()), rawEntry(rejectedV2Raw())], "u_leo");
    expect(allCards(view).map((c) => [c.id, c.version])).toEqual([["H-001", 1]]);
  });
});
