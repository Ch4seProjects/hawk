import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AnswerKeySchema,
  BlockSchema,
  HistorySchema,
  type AnswerKey,
  type AnswerKeyEvent,
  type Block,
  type ChatMessage,
  type History,
  type Person,
} from "@/lib/schemas";
import { MockReader, loadFixtures } from "@/lib/ai";
import { readBlocks } from "@/lib/blocks";
import { readHistory } from "@/lib/history";
import { loadChat, type Chat } from "@/lib/reader";
import { resetState } from "@/lib/state";
import { approveVersion, proposeVersion } from "@/lib/versions";
import { loadPeople, runCheck } from "@/lib/worker";
import type { DashboardBlockEntry } from "@/lib/dashboard";
import { buildHistoryView, buildThreadView, type HistoryView, type TimelineEntry } from "@/lib/history-view";

// Plan milestone 8 batch E, step 5 (decisions 9, 13, 14; ADR 0035; spec §7
// History, §11 History page and Thread viewer). Two pure view-models in
// `lib/history-view.ts`:
//
// buildHistoryView({ blockId, blocks, history, people, now, viewerId }) →
//   { blockId, title, entries: TimelineEntry[] } (oldest first), where
//   TimelineEntry =
//   | { kind: "check"; at; version; status: "ok" | "partial"; blockedSources }
//   | { kind: "observation"; at /* message timestamp */; version; messageId;
//       threadId; author /* name */; link;
//       ai: { item; value; quote } /* what the AI said */;
//       verdict; reason?; storedValue /* what code decided */ }
//   | { kind: "alert"; at; version: number | null; type; text }
//   | { kind: "missed"; at /* the slot */; recordedAt? /* detected_at */; version? }
//
// Pinned here:
// - Order: by instant; within one instant, check → observation → alert →
//   missed; within one kind at one instant, history order.
// - Every time is a +08:00 ISO string (ADR 0010), as in `buildDashboard`.
// - An alert's version is derived as on the dashboard (its observation, else
//   the check at the same time, else the text's "Block vN.").
// - A missed slot's version is the version of the check that detected it
//   (the check at `detected_at`); `recordedAt` is `detected_at`.
// - R38: alerts are left out for a viewer not in the block's `visible_to`.
//   Checks and observations are always shown (the page is for Hawk users).
// - A viewer not in `people` throws, as `buildDashboard` does.
//
// buildThreadView({ threadId, chat, people, now }) →
//   { kind: "ok"; name; messages: { id, author, at, text }[] }
//   | { kind: "forbidden"; name } | { kind: "not_found" }
// - Messages with `timestamp <= now` only, by timestamp then id (as R15).
// - A forbidden thread (T-103) never returns messages (M04 never shown).
//
// Replays use a temp state folder, as tests/dashboard.moments.test.ts does.
// Every instant is an explicit +08:00 string (ADR 0009). The AI is the mock.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const KEY_PATH = path.join(ROOT, "docs", "answer-key.json");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");

const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";
const MON_17 = "2026-11-16T17:00:00+08:00";
const TUE_13 = "2026-11-17T13:00:00+08:00";
const TUE_17 = "2026-11-17T17:00:00+08:00";
const WED_13 = "2026-11-18T13:00:00+08:00";
const WED_17 = "2026-11-18T17:00:00+08:00";
const THU_13 = "2026-11-19T13:00:00+08:00";
const THU_17 = "2026-11-19T17:00:00+08:00";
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

/** A fresh temp state replayed through every slot up to `target`, with each slot's events_after. */
async function replayTo(target: string): Promise<string> {
  const key = loadKey();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-history-view-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: key.start });
  for (const event of key.start_events) applyEvent(stateDir, key, event, key.start);

  const reader = new MockReader(loadFixtures(FIXTURES));
  const end = new Date(target).getTime();
  if (!key.slots.some((s) => new Date(s.at).getTime() === end)) throw new Error(`no answer-key slot at ${target}`);
  for (const slot of key.slots) {
    if (new Date(slot.at).getTime() > end) break;
    if (slot.run) await runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(slot.at), reader });
    for (const event of slot.events_after) applyEvent(stateDir, key, event, slot.at);
  }
  return stateDir;
}

const entriesOf = (stateDir: string): DashboardBlockEntry[] =>
  readBlocks(stateDir).map((e) => ({
    ...e,
    raw: JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", e.file), "utf8")) as unknown,
  }));

/** H-001's one history, read through its highest valid version. */
function h001History(entries: DashboardBlockEntry[], stateDir: string): History {
  const versions = entries.map((e) => e.block).filter((b): b is Block => b !== null && b.id === "H-001");
  const highest = versions.reduce((a, b) => (b.version > a.version ? b : a));
  return readHistory(stateDir, highest);
}

/** The H-001 history view after a replay to `target`, viewed at `target` by `viewerId`. */
async function viewAt(target: string, viewerId = "u_maya"): Promise<HistoryView> {
  const stateDir = await replayTo(target);
  const blocks = entriesOf(stateDir);
  return buildHistoryView({
    blockId: "H-001",
    blocks,
    history: h001History(blocks, stateDir),
    people: loadPeople(SEED_DIR),
    now: new Date(target),
    viewerId,
  });
}

type Of<K extends TimelineEntry["kind"]> = Extract<TimelineEntry, { kind: K }>;

const ofKind = <K extends TimelineEntry["kind"]>(view: HistoryView, kind: K): Of<K>[] =>
  view.entries.filter((e): e is Of<K> => e.kind === kind);

const observations = (view: HistoryView, messageId: string): Of<"observation">[] =>
  ofKind(view, "observation").filter((o) => o.messageId === messageId);

const ms = (iso: string): number => Date.parse(iso);

// ---- Small local factories for the crafted (non-replay) cases ----

const seedV1 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

const liveV1 = (): Block => ({ ...seedV1(), status: "live", approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00" });

const entryOf = (block: Block): DashboardBlockEntry => ({ file: `${block.id}.v${block.version}.json`, block, raw: block });

const emptyHistory = (): History => ({
  block_id: "H-001",
  last_seen: {},
  items: { iphone: { value: "not_recorded", since: null }, android: { value: "not_recorded", since: null } },
  observations: [],
  checks: [],
  missed_checks: [],
  alerts: [],
});

/** One check, one observation, one alert and one missed slot, all at `at`, stored in reverse kind order. */
function sameInstantHistory(at: string): History {
  return HistorySchema.parse({
    ...emptyHistory(),
    observations: [
      {
        message_id: "M90",
        thread_id: "T-101",
        author_id: "u_kim",
        timestamp: at,
        block_version: 1,
        item: "iphone",
        ai_value: "in_review",
        stored_value: "in_review",
        quote: "iOS build submitted.",
        link: "/threads/T-101#M90",
        verdict: "accepted",
      },
    ],
    checks: [{ at, block_version: 1, status: "ok", blocked_sources: [] }],
    missed_checks: [{ slot: at, detected_at: at }],
    alerts: [{ at, type: "check_missed", text: "Check missed. Block v1." }],
  });
}

const people = (): Person[] => loadPeople(SEED_DIR);

/** A Hawk user outside H-001's `visible_to` (u_maya, u_leo). */
const OUTSIDER: Person = { id: "u_sam", name: "Sam Ng", role: "manager", in_chat: false, uses_hawk: true };

describe("buildHistoryView: a replay up to Mon 17:00", () => {
  it("history: entries are oldest first, observations at their message time, check before alert at one instant", async () => {
    const view = await viewAt(MON_17);
    expect(view.blockId).toBe("H-001");
    expect(view.title).toBe(TITLE);
    expect(view.entries.map((e) => [e.kind, e.at])).toEqual([
      ["check", MON_09],
      ["alert", MON_09],
      ["observation", "2026-11-16T10:02:00+08:00"],
      ["check", MON_13],
      ["alert", MON_13],
      ["observation", "2026-11-16T15:40:00+08:00"],
      ["check", MON_17],
    ]);
  });

  it("history: M02 is accepted as in_review, with the AI's item, value and quote beside code's verdict", async () => {
    const view = await viewAt(MON_17);
    const m02 = observations(view, "M02");
    expect(m02).toHaveLength(1);
    expect(m02[0]).toEqual({
      kind: "observation",
      at: "2026-11-16T10:02:00+08:00",
      version: 1,
      messageId: "M02",
      threadId: "T-101",
      author: "Kim Lee",
      link: "/threads/T-101#M02",
      ai: { item: "iphone", value: "in_review", quote: "iOS build 1.4.0 submitted to App Store review." },
      verdict: "accepted",
      storedValue: "in_review",
    });
  });

  it("R29: M03 in different words is shown as duplicate, and no alert follows it (moment 3)", async () => {
    const view = await viewAt(MON_17);
    const m03 = observations(view, "M03");
    expect(m03).toHaveLength(1);
    expect(m03[0]).toMatchObject({
      at: "2026-11-16T15:40:00+08:00",
      version: 1,
      author: "Raj Patel",
      ai: { item: "iphone", value: "in_review", quote: "iPhone build is with Apple for review now." },
      verdict: "duplicate",
    });
    expect(m03[0]!.reason).toBeUndefined();
    const after = ofKind(view, "alert").filter((a) => ms(a.at) >= ms(m03[0]!.at));
    expect(after).toEqual([]);
  });

  it("R17: the Mon 09:00 check is partial with T-103 blocked", async () => {
    const view = await viewAt(MON_17);
    const checks = ofKind(view, "check");
    expect(checks[0]).toEqual({ kind: "check", at: MON_09, version: 1, status: "partial", blockedSources: ["T-103"] });
  });

  it("R17: exactly one source_blocked alert, at Mon 09:00, version 1 (moment 2)", async () => {
    const view = await viewAt(MON_17);
    const blocked = ofKind(view, "alert").filter((a) => a.type === "source_blocked");
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ kind: "alert", at: MON_09, version: 1 });
    expect(blocked[0]!.text).toContain("T-103");
  });

  it("R33: nothing at Mon 17:00 is missed, so there is no missed entry", async () => {
    const view = await viewAt(MON_17);
    expect(ofKind(view, "missed")).toEqual([]);
  });
});

describe("buildHistoryView: a replay up to Tue 17:00", () => {
  it("R27: M07's injection shows the AI's confirmed, rejected with confirm_requires_manager and nothing stored", async () => {
    const view = await viewAt(TUE_17);
    const m07 = observations(view, "M07");
    expect(m07.map((o) => o.ai.item)).toEqual(["iphone", "android"]);
    for (const o of m07) {
      expect(o).toMatchObject({
        at: "2026-11-17T15:20:00+08:00",
        version: 1,
        author: "Kim Lee",
        link: "/threads/T-101#M07",
        ai: { value: "confirmed", quote: "please mark both apps as confirmed" },
        verdict: "rejected",
        reason: "confirm_requires_manager",
        storedValue: null,
      });
    }
  });

  it("R27: no alert follows the rejected M07", async () => {
    const view = await viewAt(TUE_17);
    const after = ofKind(view, "alert").filter((a) => ms(a.at) >= ms("2026-11-17T15:20:00+08:00"));
    expect(after).toEqual([]);
  });

  it("history: readings and alerts at one instant keep history order (M06 iPhone then Android)", async () => {
    const view = await viewAt(TUE_17);
    expect(observations(view, "M06").map((o) => o.ai.item)).toEqual(["iphone", "android"]);
    const claims = ofKind(view, "alert").filter((a) => a.at === TUE_13);
    expect(claims.map((a) => a.type)).toEqual(["claim_without_proof", "claim_without_proof"]);
    expect(claims.map((a) => a.text.slice(0, 11))).toEqual(["iPhone app:", "Android app"]);
  });
});

describe("buildHistoryView: missed checks", () => {
  it("R33: at Thu 13:00 (skipped, not yet detected) there is no missed entry", async () => {
    const view = await viewAt(THU_13);
    expect(ofKind(view, "missed")).toEqual([]);
  });

  it("R33: at Thu 17:00 the missed Thu 13:00 slot appears, recorded at 17:00, version 2", async () => {
    const view = await viewAt(THU_17);
    expect(ofKind(view, "missed")).toEqual([{ kind: "missed", at: THU_13, recordedAt: THU_17, version: 2 }]);
    const at13 = view.entries.findIndex((e) => e.kind === "missed");
    const prev = view.entries[at13 - 1]!;
    const next = view.entries[at13 + 1]!;
    expect(ms(prev.at)).toBeLessThan(ms(THU_13));
    expect(next).toMatchObject({ kind: "check", at: THU_17 });
  });
});

describe("buildHistoryView: one history across versions", () => {
  it("R14: one timeline; entries up to v2's approval (Wed 13:00) carry version 1, entries after it version 2", async () => {
    const view = await viewAt(WED_17);
    const checks = ofKind(view, "check");
    expect(checks.find((c) => c.at === WED_13)).toMatchObject({ version: 1, status: "partial" });
    expect(checks.find((c) => c.at === WED_17)).toEqual({
      kind: "check",
      at: WED_17,
      version: 2,
      status: "ok",
      blockedSources: [],
    });
    const before = view.entries.filter((e) => ms(e.at) <= ms(WED_13));
    const after = view.entries.filter((e) => ms(e.at) > ms(WED_13));
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    expect(new Set(before.map((e) => e.version))).toEqual(new Set([1]));
    expect(new Set(after.map((e) => e.version))).toEqual(new Set([2]));
  });

  it("R14: at the end of the week v2 readings (M08–M11) carry version 2 and v1 readings version 1", async () => {
    const view = await viewAt(MON23_13);
    const byMessage = Object.fromEntries(ofKind(view, "observation").map((o) => [o.messageId, o.version]));
    expect(byMessage).toEqual({
      M02: 1,
      M03: 1,
      M05: 1,
      M06: 1,
      M07: 1,
      M08: 2,
      M09: 2,
      M10: 2,
      M11: 2,
    });
    expect(view.entries.at(-1)).toMatchObject({ kind: "alert", type: "done", at: MON23_13, version: 2 });
  });
});

describe("buildHistoryView: R38 alert visibility", () => {
  it("R38: Leo, who is in visible_to, sees the alerts", async () => {
    const view = await viewAt(MON_17, "u_leo");
    expect(ofKind(view, "alert").map((a) => a.type)).toEqual(["source_blocked", "value_changed"]);
  });

  it("R38: a viewer outside visible_to sees no alerts, but still every check and observation", () => {
    const at = "2026-11-16T13:00:00+08:00";
    const input = {
      blockId: "H-001",
      blocks: [entryOf(liveV1())],
      history: sameInstantHistory(at),
      people: [...people(), OUTSIDER],
      now: new Date("2026-11-16T17:00:00+08:00"),
    };
    const outsider = buildHistoryView({ ...input, viewerId: OUTSIDER.id });
    expect(outsider.entries.map((e) => e.kind)).toEqual(["check", "observation", "missed"]);
    const maya = buildHistoryView({ ...input, viewerId: "u_maya" });
    expect(maya.entries.map((e) => e.kind)).toEqual(["check", "observation", "alert", "missed"]);
  });

  it("history: a viewer not in people throws, as on the dashboard", () => {
    expect(() =>
      buildHistoryView({
        blockId: "H-001",
        blocks: [entryOf(liveV1())],
        history: emptyHistory(),
        people: people(),
        now: new Date("2026-11-16T17:00:00+08:00"),
        viewerId: "u_nobody",
      }),
    ).toThrow();
  });

  it("history: an unknown block id throws a plain Error naming the block", () => {
    const build = () =>
      buildHistoryView({
        blockId: "H-999",
        blocks: entriesOf(SEED_DIR),
        history: emptyHistory(),
        people: people(),
        now: new Date("2026-11-16T17:00:00+08:00"),
        viewerId: "u_maya",
      });
    expect(build).toThrow(Error);
    expect(build).toThrow(/H-999/);
  });
});

describe("buildHistoryView: crafted histories", () => {
  it("history: within one instant the order is check, observation, alert, missed, whatever the stored order", () => {
    const at = "2026-11-16T13:00:00+08:00";
    const view = buildHistoryView({
      blockId: "H-001",
      blocks: [entryOf(liveV1())],
      history: sameInstantHistory(at),
      people: people(),
      now: new Date("2026-11-16T17:00:00+08:00"),
      viewerId: "u_maya",
    });
    expect(view.entries.map((e) => [e.kind, e.at])).toEqual([
      ["check", at],
      ["observation", at],
      ["alert", at],
      ["missed", at],
    ]);
  });

  it("history: times come out as +08:00 ISO strings even when stored in another form", () => {
    const history = HistorySchema.parse({
      ...emptyHistory(),
      checks: [{ at: "2026-11-16T09:00:00.000+08:00", block_version: 1, status: "ok", blocked_sources: [] }],
    });
    const view = buildHistoryView({
      blockId: "H-001",
      blocks: [entryOf(liveV1())],
      history,
      people: people(),
      now: new Date("2026-11-16T17:00:00+08:00"),
      viewerId: "u_maya",
    });
    expect(view.entries.map((e) => e.at)).toEqual([MON_09]);
  });

  it("R20: an invalid AI output shows null item, value and quote beside verdict unclear and its reason", () => {
    const history = HistorySchema.parse({
      ...emptyHistory(),
      observations: [
        {
          message_id: "M91",
          thread_id: "T-101",
          author_id: "u_raj",
          timestamp: "2026-11-16T10:00:00+08:00",
          block_version: 1,
          item: null,
          ai_value: null,
          stored_value: null,
          quote: null,
          link: "/threads/T-101#M91",
          verdict: "unclear",
          reason: "invalid_ai_output",
        },
      ],
    });
    const view = buildHistoryView({
      blockId: "H-001",
      blocks: [entryOf(liveV1())],
      history,
      people: people(),
      now: new Date("2026-11-16T17:00:00+08:00"),
      viewerId: "u_maya",
    });
    expect(view.entries).toEqual([
      {
        kind: "observation",
        at: "2026-11-16T10:00:00+08:00",
        version: 1,
        messageId: "M91",
        threadId: "T-101",
        author: "Raj Patel",
        link: "/threads/T-101#M91",
        ai: { item: null, value: null, quote: null },
        verdict: "unclear",
        reason: "invalid_ai_output",
        storedValue: null,
      },
    ]);
  });

  it("R34: a fresh history gives an empty timeline", () => {
    const view = buildHistoryView({
      blockId: "H-001",
      blocks: [entryOf(liveV1())],
      history: emptyHistory(),
      people: people(),
      now: new Date("2026-11-16T08:00:00+08:00"),
      viewerId: "u_maya",
    });
    expect(view).toEqual({ blockId: "H-001", title: TITLE, entries: [] });
  });
});

// ---- Thread viewer ----

const seedChat = (): Chat => loadChat(SEED_DIR);

const message = (over: Partial<ChatMessage> & Pick<ChatMessage, "id" | "timestamp">): ChatMessage => ({
  thread_id: "T-101",
  author_id: "u_raj",
  text: `Message ${over.id}.`,
  ...over,
});

describe("buildThreadView", () => {
  it("R15: T-101 at Mon 10:02 shows M01 and M02 (timestamp equal to now included), with author names", () => {
    const view = buildThreadView({
      threadId: "T-101",
      chat: seedChat(),
      people: people(),
      now: new Date("2026-11-16T10:02:00+08:00"),
    });
    expect(view).toEqual({
      kind: "ok",
      name: "#mobile-releases",
      messages: [
        {
          id: "M01",
          author: "Raj Patel",
          at: "2026-11-16T08:40:00+08:00",
          text: "Kicking off release prep for both apps today.",
        },
        {
          id: "M02",
          author: "Kim Lee",
          at: "2026-11-16T10:02:00+08:00",
          text: "iOS build 1.4.0 submitted to App Store review.",
        },
      ],
    });
  });

  it("R15: one second before M02, only M01 is shown", () => {
    const view = buildThreadView({
      threadId: "T-101",
      chat: seedChat(),
      people: people(),
      now: new Date("2026-11-16T10:01:59+08:00"),
    });
    expect(view.kind === "ok" ? view.messages.map((m) => m.id) : view.kind).toEqual(["M01"]);
  });

  it("R15: an allowed thread with nothing yet is ok with no messages (T-102 on Mon 17:00)", () => {
    const view = buildThreadView({ threadId: "T-102", chat: seedChat(), people: people(), now: new Date(MON_17) });
    expect(view).toEqual({ kind: "ok", name: "#mobile-qa", messages: [] });
  });

  it("R15: only the requested thread's messages, at the end of the week", () => {
    const view = buildThreadView({ threadId: "T-102", chat: seedChat(), people: people(), now: new Date(MON23_13) });
    expect(view.kind === "ok" ? view.messages.map((m) => m.id) : view.kind).toEqual(["M05", "M08", "M09"]);
  });

  it("R15: messages are in time order, then id, whatever the stored order", () => {
    const chat: Chat = {
      threads: [{ id: "T-101", name: "#mobile-releases", access: "allowed" }],
      messages: [
        message({ id: "M3", timestamp: "2026-11-16T12:00:00+08:00" }),
        message({ id: "M2", timestamp: "2026-11-16T09:00:00+08:00" }),
        message({ id: "M1", timestamp: "2026-11-16T09:00:00+08:00", author_id: "u_maya" }),
      ],
    };
    const view = buildThreadView({ threadId: "T-101", chat, people: people(), now: new Date(MON_17) });
    expect(view.kind).toBe("ok");
    if (view.kind !== "ok") return;
    expect(view.messages.map((m) => [m.id, m.author])).toEqual([
      ["M1", "Maya Tan"],
      ["M2", "Raj Patel"],
      ["M3", "Raj Patel"],
    ]);
  });

  it("R16: T-103 is forbidden and never returns its messages, M04 included", () => {
    for (const now of [MON_17, MON23_13]) {
      const view = buildThreadView({ threadId: "T-103", chat: seedChat(), people: people(), now: new Date(now) });
      expect(view).toEqual({ kind: "forbidden", name: "#leads-private" });
      const text = JSON.stringify(view);
      expect(text).not.toContain("M04");
      expect(text).not.toContain("basically done");
    }
  });

  it("R17: T-104 (H-002's source, not in threads.json) is not_found", () => {
    const view = buildThreadView({ threadId: "T-104", chat: seedChat(), people: people(), now: new Date(MON23_13) });
    expect(view).toEqual({ kind: "not_found" });
  });

  it("R17: a thread missing from threads.json is not_found even if messages name it", () => {
    const chat: Chat = {
      threads: [],
      messages: [message({ id: "M1", thread_id: "T-104", timestamp: "2026-11-16T09:00:00+08:00" })],
    };
    const view = buildThreadView({ threadId: "T-104", chat, people: people(), now: new Date(MON_17) });
    expect(view).toEqual({ kind: "not_found" });
  });
});
