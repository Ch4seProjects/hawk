import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { AnswerKeySchema, BlockSchema, type AnswerKey, type Block, type ChatMessage } from "@/lib/schemas";
import { loadChat, readSources, type SourceResult } from "@/lib/reader";
import { blockedSourceChanges, checkStatus } from "@/lib/blocked";

// Plan milestone 4 batch E (ADRs 0025, 0030, spec §8 R15–R17, §12): replay
// docs/answer-key.json slot by slot against lib/reader.ts and lib/blocked.ts,
// with the real seed chat and H-001 v1. Every instant comes from the answer
// key (explicit +08:00 strings); real time is never read (ADR 0009, 0010).
//
// The walk mimics the M5 worker, which does not exist yet:
// - sources: H-001 v1 `sources` while the slot's block_version is 1. While it
//   is 2, v1 sources minus "T-103": the v2 block file is M6, so v2 is derived
//   here from the Wed edit in spec §12 (v2 sources are ["T-101", "T-102"]).
// - lastSeen: after each run slot, the walk advances each ok thread's lastSeen
//   to the last message returned. The reader never does this (R16, ADR 0030
//   decision 5); the M5 worker will, and only past messages whose AI step
//   succeeded (R21). Here every read succeeds.
// - previousBlocked: the last run slot's blocked list (no history yet).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const readJson = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

// Fresh reads on every call, so tests stay independent.
const loadKey = (): AnswerKey => AnswerKeySchema.parse(readJson("docs", "answer-key.json"));
const loadH001 = (): Block => BlockSchema.parse(readJson("data", "seed", "blocks", "H-001.v1.json"));

type Slot = AnswerKey["slots"][number];

/** Sources for a slot's block version (v2 = v1 minus T-103; the v2 file is M6). */
const sourcesFor = (block: Block, version: number | null): string[] => {
  if (version === 1) return [...block.sources];
  if (version === 2) return block.sources.filter((id) => id !== "T-103");
  throw new Error(`no sources for block_version ${version}`);
};

/** Ascending by instant, then by id (R15, ADR 0030 decision 4). */
const byTimestampThenId = (a: ChatMessage, b: ChatMessage): number => {
  const diff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
  if (diff !== 0) return diff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** What the walk computes at one answer-key slot. */
type Step = {
  at: string;
  run: boolean;
  /** Run slots only; null when skipped. */
  sources: string[] | null;
  results: SourceResult[] | null;
  /** Message IDs from all ok results, sorted by timestamp then id. */
  readIds: string[] | null;
  blocked: string[] | null;
  newlyBlocked: string[] | null;
  cleared: string[] | null;
  status: "ok" | "partial" | null;
};

/** Walks the answer key in slot order, as the M5 worker would (R15, R17). */
function walk(key: AnswerKey, block: Block): Step[] {
  const chat = loadChat(SEED_DIR);
  const lastSeen: Record<string, string | null> = {};
  let previousBlocked: string[] = [];
  const ordered = [...key.slots].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return ordered.map((slot: Slot): Step => {
    if (!slot.run) {
      return {
        at: slot.at,
        run: false,
        sources: null,
        results: null,
        readIds: null,
        blocked: null,
        newlyBlocked: null,
        cleared: null,
        status: null,
      };
    }
    const sources = sourcesFor(block, slot.block_version);
    // Pass a copy so the walk's own state cannot be changed by the reader.
    const results = readSources(chat, { sources, lastSeen: { ...lastSeen }, now: new Date(slot.at) });
    const readIds = results
      .flatMap((r) => (r.status === "ok" ? r.messages : []))
      .sort(byTimestampThenId)
      .map((m) => m.id);
    const changes = blockedSourceChanges(previousBlocked, results);

    // Worker's job, not the reader's: advance lastSeen per ok thread.
    for (const r of results) {
      if (r.status !== "ok") continue;
      const last = r.messages.at(-1);
      if (last !== undefined) lastSeen[r.thread_id] = last.id;
    }
    previousBlocked = changes.blocked;

    return {
      at: slot.at,
      run: true,
      sources,
      results,
      readIds,
      blocked: changes.blocked,
      newlyBlocked: changes.newlyBlocked,
      cleared: changes.cleared,
      status: checkStatus({ blockedSources: changes.blocked, aiFailed: false }),
    };
  });
}

const keySlot = (key: AnswerKey, at: string): Slot => {
  const slot = key.slots.find((s) => s.at === at);
  if (!slot) throw new Error(`no answer-key slot at ${at}`);
  return slot;
};

const stepAt = (at: string): Step => {
  const step = walk(loadKey(), loadH001()).find((s) => s.at === at);
  if (!step) throw new Error(`no answer-key slot at ${at}`);
  return step;
};

// Slot list for test titles only; each test re-reads the files.
const SLOTS = loadKey().slots.map((s) => ({ at: s.at, run: s.run, ids: s.messages_read.join(", ") || "nothing" }));
const RUN_SLOTS = SLOTS.filter((s) => s.run);
const SKIPPED_SLOTS = SLOTS.filter((s) => !s.run);

const MON_09 = "2026-11-16T09:00:00+08:00";
const WED_17 = "2026-11-18T17:00:00+08:00";

describe("reader vs answer key: R15 messages read", () => {
  it.each(RUN_SLOTS)("R15: run slot $at reads $ids", ({ at }) => {
    const expected = keySlot(loadKey(), at).messages_read;
    const step = stepAt(at);
    expect(step.readIds, `slot ${at}: sources ${step.sources?.join(", ")}; returned ids vs messages_read`).toEqual(
      expected,
    );
  });

  it("R15: the walk returns each seed message except M04 exactly once across all slots", () => {
    const steps = walk(loadKey(), loadH001());
    const all = steps.flatMap((s) => s.readIds ?? []);
    expect(new Set(all).size, "no message is returned twice").toBe(all.length);
    const seedIds = loadChat(SEED_DIR).messages.map((m) => m.id).filter((id) => id !== "M04");
    expect([...all].sort()).toEqual([...seedIds].sort());
  });
});

describe("reader vs answer key: R17 blocked sources", () => {
  it.each(RUN_SLOTS)("R17: run slot $at: blocked sources equal blocked_sources", ({ at }) => {
    const expected = keySlot(loadKey(), at).blocked_sources;
    expect(stepAt(at).blocked, `slot ${at}: computed blocked vs answer-key blocked_sources`).toEqual(expected);
  });

  it.each(RUN_SLOTS)(
    "R17: run slot $at: newly blocked sources match the slot's source_blocked alerts (alert once)",
    ({ at }) => {
      const slot = keySlot(loadKey(), at);
      const alerts = slot.alerts.filter((a) => a.type === "source_blocked");
      const step = stepAt(at);
      expect(step.newlyBlocked, `slot ${at}: newlyBlocked`).not.toBeNull();
      const newly = step.newlyBlocked ?? [];
      expect(newly.length > 0, `slot ${at}: newlyBlocked non-empty vs a source_blocked alert`).toBe(
        alerts.length > 0,
      );
      expect(alerts.length, `slot ${at}: source_blocked alert count vs newlyBlocked`).toBe(newly.length);
    },
  );

  it.each(RUN_SLOTS)("R17: run slot $at: checkStatus equals check_status", ({ at }) => {
    const slot = keySlot(loadKey(), at);
    const step = stepAt(at);
    expect(step.status, `slot ${at}: blocked ${step.blocked?.join(", ")}; computed vs answer-key check_status`).toBe(
      slot.check_status,
    );
  });

  it.each(SKIPPED_SLOTS)("R17: skipped slot $at: check_status is null and the walk reads nothing", ({ at }) => {
    expect(keySlot(loadKey(), at).check_status).toBeNull();
    const step = stepAt(at);
    expect(step.results).toBeNull();
    expect(step.status).toBeNull();
  });

  it("R17: M04 (forbidden thread T-103) is never returned in any slot", () => {
    for (const step of walk(loadKey(), loadH001())) {
      const ids = (step.results ?? []).flatMap((r) => (r.status === "ok" ? r.messages.map((m) => m.id) : []));
      expect(ids, step.at).not.toContain("M04");
    }
  });

  it("R17: T-103 is blocked as forbidden in every v1 slot and not read at all under v2", () => {
    const key = loadKey();
    for (const step of walk(key, loadH001()).filter((s) => s.run)) {
      const t103 = (step.results ?? []).filter((r) => r.thread_id === "T-103");
      if (keySlot(key, step.at).block_version === 1) {
        expect(t103, step.at).toEqual([{ thread_id: "T-103", status: "blocked", reason: "forbidden" }]);
      } else {
        expect(t103, step.at).toEqual([]);
      }
    }
  });

  it("R17: the whole key has exactly one source_blocked alert, at Mon 16 09:00, and the walk is newly blocked only there", () => {
    const key = loadKey();
    const alertSlots = key.slots.flatMap((s) =>
      s.alerts.filter((a) => a.type === "source_blocked").map(() => s.at),
    );
    expect(alertSlots).toEqual([MON_09]);
    const newlySlots = walk(key, loadH001())
      .filter((s) => (s.newlyBlocked ?? []).length > 0)
      .map((s) => ({ at: s.at, newlyBlocked: s.newlyBlocked }));
    expect(newlySlots).toEqual([{ at: MON_09, newlyBlocked: ["T-103"] }]);
  });

  it("R17: Wed 18 17:00 (first v2 slot) clears T-103, and no other slot clears anything", () => {
    const steps = walk(loadKey(), loadH001()).filter((s) => s.run);
    for (const step of steps) {
      expect(step.cleared, step.at).toEqual(step.at === WED_17 ? ["T-103"] : []);
    }
  });
});
