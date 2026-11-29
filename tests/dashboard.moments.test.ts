import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AnswerKeySchema, type AnswerKey, type AnswerKeyEvent, type Block, type History } from "@/lib/schemas";
import { MockReader, loadFixtures } from "@/lib/ai";
import { readBlocks } from "@/lib/blocks";
import { readHistory } from "@/lib/history";
import { resetState } from "@/lib/state";
import { approveVersion, proposeVersion } from "@/lib/versions";
import { loadPeople, runCheck } from "@/lib/worker";
import { buildDashboard, type Card, type DashboardBlockEntry, type DashboardView } from "@/lib/dashboard";

// Plan milestone 8 batch B, step 2 (spec §11, §12, §13; ADR 0035): the
// dashboard at demo moments 2–7, from a replay of the week in a temporary
// state folder exactly as `lib/verify.ts` does it: reset from the seed, the
// key's start events (v1 approved Mon 08:00), then each slot's check with the
// mock reader and the real fixtures, then that slot's `events_after` (v2
// proposed Wed 09:00, approved Wed 13:00) through `proposeVersion` /
// `approveVersion`. Moment 1 (H-002 with seven reasons) is in
// tests/dashboard.test.ts. Every instant comes from the answer key or is an
// explicit +08:00 string (ADR 0009, 0010). The AI is always the mock.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const KEY_PATH = path.join(ROOT, "docs", "answer-key.json");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");

const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";
const MON_17 = "2026-11-16T17:00:00+08:00";
const TUE_13 = "2026-11-17T13:00:00+08:00";
const WED_09 = "2026-11-18T09:00:00+08:00";
const WED_13 = "2026-11-18T13:00:00+08:00";
const WED_17 = "2026-11-18T17:00:00+08:00";
const THU_09 = "2026-11-19T09:00:00+08:00";
const THU_13 = "2026-11-19T13:00:00+08:00";
const MON23_13 = "2026-11-23T13:00:00+08:00";

const TITLE = "Mobile apps test readiness";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const loadKey = (): AnswerKey => AnswerKeySchema.parse(JSON.parse(fs.readFileSync(KEY_PATH, "utf8")));

/** As `lib/verify.ts`: an event happens at its own `at`, or at the slot time. */
function applyEvent(stateDir: string, key: AnswerKey, event: AnswerKeyEvent, fallback: string): void {
  const now = new Date(event.at ?? fallback);
  if (event.type === "version_created") {
    const file = path.join(SEED_DIR, "versions", `${key.block_id}.v${event.version}.json`);
    proposeVersion(stateDir, JSON.parse(fs.readFileSync(file, "utf8")) as unknown, now);
    return;
  }
  approveVersion(stateDir, {
    blockId: key.block_id,
    version: event.version,
    by: event.by,
    people: loadPeople(SEED_DIR),
    now,
  });
}

/**
 * A fresh temp state replayed through every answer-key slot up to and
 * including `target`: each slot's check (unless `run: false`), then its
 * `events_after`, except the target slot's events unless `withEvents`.
 */
async function replayTo(target: string, { withEvents = false } = {}): Promise<string> {
  const key = loadKey();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-moments-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: key.start });
  for (const event of key.start_events) applyEvent(stateDir, key, event, key.start);

  const reader = new MockReader(loadFixtures(FIXTURES));
  const end = new Date(target).getTime();
  if (!key.slots.some((s) => new Date(s.at).getTime() === end)) throw new Error(`no answer-key slot at ${target}`);
  for (const slot of key.slots) {
    const at = new Date(slot.at).getTime();
    if (at > end) break;
    if (slot.run) await runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(slot.at), reader });
    if (at < end || withEvents) for (const event of slot.events_after) applyEvent(stateDir, key, event, slot.at);
  }
  return stateDir;
}

const entriesOf = (stateDir: string): DashboardBlockEntry[] =>
  readBlocks(stateDir).map((e) => ({
    ...e,
    raw: JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", e.file), "utf8")) as unknown,
  }));

/** One history per block id, read through the highest valid version of that id. */
function historiesOf(stateDir: string, entries: DashboardBlockEntry[]): Record<string, History> {
  const highest = new Map<string, Block>();
  for (const { block } of entries) {
    if (block === null) continue;
    const current = highest.get(block.id);
    if (current === undefined || block.version > current.version) highest.set(block.id, block);
  }
  return Object.fromEntries([...highest].map(([id, block]) => [id, readHistory(stateDir, block)]));
}

const dashboardAt = (stateDir: string, now: string, viewerId = "u_maya"): DashboardView => {
  const blocks = entriesOf(stateDir);
  return buildDashboard({
    blocks,
    histories: historiesOf(stateDir, blocks),
    people: loadPeople(SEED_DIR),
    now: new Date(now),
    viewerId,
    demo: true,
  });
};

const allCards = (view: DashboardView): Card[] => [
  ...view.lists.attention,
  ...view.lists.watching,
  ...view.lists.stopped,
];

const listsOf = (view: DashboardView, id = "H-001"): string[] =>
  (["attention", "watching", "stopped"] as const).filter((name) => view.lists[name].some((c) => c.id === id));

const h001 = (view: DashboardView): Card => {
  const cards = allCards(view).filter((c) => c.id === "H-001");
  expect(cards, "H-001 cards").toHaveLength(1);
  return cards[0]!;
};

const item = (card: Card, name: string) => {
  const found = card.items.find((i) => i.name === name);
  expect(found, `item ${name}`).toBeDefined();
  return found!;
};

describe("dashboard at the demo moments", () => {
  it("dashboard: Mon 09:00, H-001 v1 needs attention with a T-103 blocked badge and exactly one source_blocked alert", async () => {
    const view = dashboardAt(await replayTo(MON_09), MON_09);
    const card = h001(view);
    expect(listsOf(view)).toEqual(["attention"]);
    expect(card).toMatchObject({ id: "H-001", title: TITLE, version: 1, status: "live" });
    expect(card.badges).toEqual([{ kind: "blocked", source: "T-103" }]);
    expect(card.items.map((i) => i.display)).toEqual(["not recorded", "not recorded"]);
    expect(card.whatChanged).toBeNull();
    expect(card.lastChecked).toEqual({ at: MON_09, late: false });
    expect(view.alerts).toHaveLength(1);
    expect(view.alerts[0]).toMatchObject({ at: MON_09, blockId: "H-001", version: 1, type: "source_blocked" });
    expect(view.alerts[0]!.text).toContain("T-103");
  });

  it("dashboard: Mon 17:00, no new alert at that check, M03 is a duplicate in history and what changed is still M02", async () => {
    const stateDir = await replayTo(MON_17);
    const view = dashboardAt(stateDir, MON_17);
    expect(view.alerts.filter((a) => a.at === MON_17)).toEqual([]);
    expect(view.alerts.map((a) => [a.at, a.type])).toEqual([
      [MON_13, "value_changed"],
      [MON_09, "source_blocked"],
    ]);

    const block = readBlocks(stateDir).find((e) => e.block?.id === "H-001")!.block!;
    const m03 = readHistory(stateDir, block).observations.filter((o) => o.message_id === "M03");
    expect(m03.map((o) => o.verdict)).toEqual(["duplicate"]);

    expect(h001(view).whatChanged).toMatchObject({
      item: "iphone",
      from: "not recorded",
      to: "in_review",
      quote: "iOS build 1.4.0 submitted to App Store review.",
      author: "Kim Lee",
      at: "2026-11-16T10:02:00+08:00",
      link: "/threads/T-101#M02",
    });
  });

  it("dashboard: Tue 13:00, both items are claimed with no proof and their last proven values", async () => {
    const view = dashboardAt(await replayTo(TUE_13), TUE_13);
    const card = h001(view);
    expect(listsOf(view)).toEqual(["attention"]);
    expect(item(card, "iphone")).toMatchObject({ value: "claimed", noProof: true, lastProven: "in_review" });
    expect(item(card, "android")).toMatchObject({ value: "claimed", noProof: true, lastProven: "link_only" });
  });

  // Alerts redesign (2026-11-29): each alert carries its block title; a value change or claim carries its change.
  it("dashboard: Tue 13:00, every alert has the block title, and each change or claim alert has its change", async () => {
    const view = dashboardAt(await replayTo(TUE_13), TUE_13);
    expect(view.alerts.map((a) => a.title)).toEqual(Array(5).fill(TITLE));
    expect(
      view.alerts.map((a) =>
        a.change === undefined ? [a.type] : [a.type, a.change.label, a.change.from, a.change.to, a.change.link],
      ),
    ).toEqual([
      ["claim_without_proof", "iPhone app", "in_review", "claimed", "/threads/T-101#M06"],
      ["claim_without_proof", "Android app", "link_only", "claimed", "/threads/T-101#M06"],
      ["value_changed", "Android app", "not recorded", "link_only", "/threads/T-102#M05"],
      ["value_changed", "iPhone app", "not recorded", "in_review", "/threads/T-101#M02"],
      ["source_blocked"],
    ]);
    expect(view.alerts[0]!.change).toMatchObject({ quote: "Both apps are done!", author: "Kim Lee" });
  });

  it("dashboard: Wed 09:00 after the edit, the card is still v1 with a \"v2 waiting\" badge and Maya may approve v2", async () => {
    const stateDir = await replayTo(WED_09, { withEvents: true });
    const maya = dashboardAt(stateDir, WED_09, "u_maya");
    const card = h001(maya);
    expect(card.version).toBe(1);
    expect(card.status).toBe("live");
    expect(card.badges).toContainEqual({ kind: "waiting", version: 2 });
    expect(card.badges).toContainEqual({ kind: "blocked", source: "T-103" });
    expect(card.actions.approve).toEqual({ version: 2 });
    expect(listsOf(maya)).toEqual(["attention"]);

    const leo = h001(dashboardAt(stateDir, WED_09, "u_leo"));
    expect(leo.actions.approve).toBeUndefined();
    expect(leo.actions.edit).toBe(true);
  });

  it("R17: Wed 13:00 right after v2 is approved, the card is v2 and T-103's blocked badge is gone", async () => {
    const view = dashboardAt(await replayTo(WED_13, { withEvents: true }), WED_13);
    const card = h001(view);
    expect(card.version).toBe(2);
    expect(card.status).toBe("live");
    expect(card.badges).toEqual([]);
    expect(card.actions.approve).toBeUndefined();
  });

  it("dashboard: Wed 17:00, the one H-001 card is v2, live, with no blocked or waiting badge", async () => {
    const view = dashboardAt(await replayTo(WED_17), WED_17);
    const card = h001(view);
    expect(card).toMatchObject({ title: TITLE, version: 2, status: "live", stopReason: null });
    expect(card.badges).toEqual([]);
    expect(card.lastChecked).toEqual({ at: WED_17, late: false });
    expect(listsOf(view)).not.toContain("stopped");
  });

  it("dashboard: Thu 13:00 skipped, last checked is late at 13:15:01 and not at 13:15:00", async () => {
    const stateDir = await replayTo(THU_13);
    const onTime = h001(dashboardAt(stateDir, "2026-11-19T13:15:00+08:00"));
    expect(onTime.lastChecked).toEqual({ at: THU_09, late: false });
    const late = dashboardAt(stateDir, "2026-11-19T13:15:01+08:00");
    expect(h001(late).lastChecked).toEqual({ at: THU_09, late: true });
    expect(listsOf(late)).toEqual(["attention"]);
  });

  it("dashboard: Mon 23 13:00, H-001 v2 is in Stopped with stop reason done and both items confirmed", async () => {
    const view = dashboardAt(await replayTo(MON23_13), MON23_13);
    const card = h001(view);
    expect(listsOf(view)).toEqual(["stopped"]);
    expect(card).toMatchObject({ version: 2, status: "stopped", stopReason: "done" });
    expect(card.items.map((i) => i.value)).toEqual(["confirmed", "confirmed"]);
    expect(card.whatChanged).toMatchObject({ item: "iphone", from: "access_ready", to: "confirmed", author: "Maya Tan" });
    expect(view.alerts).toHaveLength(5);
    expect(view.alerts.map((a) => a.version)).toEqual([2, 2, 2, 2, 2]);
    expect(view.alerts.slice(0, 2).map((a) => a.type).sort()).toEqual(["done", "value_changed"]);
  });
});
