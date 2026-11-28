import { describe, it, expect } from "vitest";
import { blockedSourceChanges, checkStatus } from "@/lib/blocked";

// Plan milestone 4 batch D (ADR 0030, spec §8 R17, §9 "Chat reader"): plain
// code decides what a blocked source means. `previousBlocked` is the last
// check's `blocked_sources`. Newly blocked → alert once; still blocked → no
// alert; read ok again or no longer listed → cleared. A source that recovers
// and fails again is a new episode. A check with any blocked source, or a
// failed AI call, is `partial`.
//
// SourceResult literals are built directly; the reader is not used here.

type SourceResult = Parameters<typeof blockedSourceChanges>[1][number];

// --- Small local factories, fresh per call ------------------------------------

const ok = (thread_id: string): SourceResult => ({ thread_id, status: "ok", messages: [] });

const blocked = (
  thread_id: string,
  reason: "forbidden" | "not_found" = "forbidden",
): SourceResult => ({ thread_id, status: "blocked", reason });

// --- blockedSourceChanges ------------------------------------------------------

describe("blockedSourceChanges (R17)", () => {
  it("R17: first failure → T-103 is blocked and newly blocked, nothing cleared", () => {
    expect(blockedSourceChanges([], [ok("T-101"), blocked("T-103")])).toEqual({
      blocked: ["T-103"],
      newlyBlocked: ["T-103"],
      cleared: [],
    });
  });

  it("R17: still blocked on the next check → blocked, but not newly blocked (no second alert)", () => {
    expect(blockedSourceChanges(["T-103"], [ok("T-101"), blocked("T-103")])).toEqual({
      blocked: ["T-103"],
      newlyBlocked: [],
      cleared: [],
    });
  });

  it("R17: a blocked source that reads ok again is cleared", () => {
    expect(blockedSourceChanges(["T-103"], [ok("T-101"), ok("T-103")])).toEqual({
      blocked: [],
      newlyBlocked: [],
      cleared: ["T-103"],
    });
  });

  it("R17: a blocked source no longer listed (v2 drops T-103) is cleared", () => {
    expect(blockedSourceChanges(["T-103"], [ok("T-101"), ok("T-102")])).toEqual({
      blocked: [],
      newlyBlocked: [],
      cleared: ["T-103"],
    });
  });

  it("R17: a source that was never blocked and reads ok is not cleared", () => {
    expect(blockedSourceChanges([], [ok("T-101"), ok("T-102")])).toEqual({
      blocked: [],
      newlyBlocked: [],
      cleared: [],
    });
  });

  it("R17: no previous and no results → all empty", () => {
    expect(blockedSourceChanges([], [])).toEqual({ blocked: [], newlyBlocked: [], cleared: [] });
  });

  it("R17: recover then fail again is a new episode and is newly blocked again", () => {
    const first = blockedSourceChanges([], [ok("T-101"), blocked("T-103")]);
    expect(first.newlyBlocked).toEqual(["T-103"]);

    const second = blockedSourceChanges(first.blocked, [ok("T-101"), ok("T-103")]);
    expect(second).toEqual({ blocked: [], newlyBlocked: [], cleared: ["T-103"] });

    const third = blockedSourceChanges(second.blocked, [ok("T-101"), blocked("T-103")]);
    expect(third).toEqual({ blocked: ["T-103"], newlyBlocked: ["T-103"], cleared: [] });
  });

  it("R17: a not_found source counts as blocked, the same as forbidden", () => {
    const first = blockedSourceChanges([], [ok("T-101"), blocked("T-104", "not_found")]);
    expect(first).toEqual({ blocked: ["T-104"], newlyBlocked: ["T-104"], cleared: [] });

    const second = blockedSourceChanges(first.blocked, [ok("T-101"), blocked("T-104", "not_found")]);
    expect(second).toEqual({ blocked: ["T-104"], newlyBlocked: [], cleared: [] });
  });

  it("R17: a source whose reason changes from forbidden to not_found stays blocked, not newly blocked", () => {
    expect(blockedSourceChanges(["T-103"], [blocked("T-103", "not_found")])).toEqual({
      blocked: ["T-103"],
      newlyBlocked: [],
      cleared: [],
    });
  });

  it("R17: blocked and newlyBlocked follow results order", () => {
    const results = [
      blocked("T-104", "not_found"),
      ok("T-101"),
      blocked("T-103"),
      blocked("T-102"),
    ];
    expect(blockedSourceChanges([], results)).toEqual({
      blocked: ["T-104", "T-103", "T-102"],
      newlyBlocked: ["T-104", "T-103", "T-102"],
      cleared: [],
    });
  });

  it("R17: results order wins over previousBlocked order, and only new ones are newly blocked", () => {
    const changes = blockedSourceChanges(["T-102", "T-103"], [
      blocked("T-103"),
      blocked("T-104", "not_found"),
      blocked("T-102"),
    ]);
    expect(changes).toEqual({
      blocked: ["T-103", "T-104", "T-102"],
      newlyBlocked: ["T-104"],
      cleared: [],
    });
  });

  it("R17: clears every previously blocked source that is now ok or gone (cleared order not asserted)", () => {
    const changes = blockedSourceChanges(["T-102", "T-103", "T-104"], [ok("T-102"), blocked("T-104", "not_found")]);
    expect(changes.blocked).toEqual(["T-104"]);
    expect(changes.newlyBlocked).toEqual([]);
    expect([...changes.cleared].sort()).toEqual(["T-102", "T-103"]);
  });

  it("R17: output has no duplicates, even with a repeated result or a repeated previous entry", () => {
    const repeatedResult = blockedSourceChanges([], [blocked("T-103"), ok("T-101"), blocked("T-103")]);
    expect(repeatedResult).toEqual({ blocked: ["T-103"], newlyBlocked: ["T-103"], cleared: [] });

    const repeatedPrevious = blockedSourceChanges(["T-103", "T-103"], [ok("T-103")]);
    expect(repeatedPrevious).toEqual({ blocked: [], newlyBlocked: [], cleared: ["T-103"] });
  });

  it("R17: does not change its inputs", () => {
    const previous = ["T-103", "T-102"];
    const results = [ok("T-101"), blocked("T-103"), blocked("T-104", "not_found"), ok("T-102")];
    const previousBefore = structuredClone(previous);
    const resultsBefore = structuredClone(results);
    blockedSourceChanges(previous, results);
    expect(previous).toEqual(previousBefore);
    expect(results).toEqual(resultsBefore);
  });
});

// --- checkStatus ---------------------------------------------------------------

describe("checkStatus (R17)", () => {
  it("R17: a check with a blocked source is partial", () => {
    expect(checkStatus({ blockedSources: ["T-103"], aiFailed: false })).toBe("partial");
  });

  it("R17: a check whose AI call failed is partial (R21 input)", () => {
    expect(checkStatus({ blockedSources: [], aiFailed: true })).toBe("partial");
  });

  it("R17: a check with a blocked source and a failed AI call is partial", () => {
    expect(checkStatus({ blockedSources: ["T-103"], aiFailed: true })).toBe("partial");
  });

  it("R17: a check with no blocked source and no AI failure is ok", () => {
    expect(checkStatus({ blockedSources: [], aiFailed: false })).toBe("ok");
  });
});

// --- Mini walk: H-001 Mon 16 09:00 → Wed 18 17:00 --------------------------------

describe("blockedSourceChanges across H-001 checks (R17)", () => {
  // Real answer-key run slots: v1 (T-101, T-102, T-103) from Mon 09:00 to
  // Wed 13:00, then v2 (T-101, T-102) at Wed 17:00. T-103 is forbidden.
  const V1 = ["T-101", "T-102", "T-103"];
  const V2 = ["T-101", "T-102"];
  const slots: { at: string; sources: string[] }[] = [
    { at: "2026-11-16T09:00:00+08:00", sources: V1 },
    { at: "2026-11-16T13:00:00+08:00", sources: V1 },
    { at: "2026-11-16T17:00:00+08:00", sources: V1 },
    { at: "2026-11-17T09:00:00+08:00", sources: V1 },
    { at: "2026-11-17T13:00:00+08:00", sources: V1 },
    { at: "2026-11-17T17:00:00+08:00", sources: V1 },
    { at: "2026-11-18T09:00:00+08:00", sources: V1 },
    { at: "2026-11-18T13:00:00+08:00", sources: V1 },
    { at: "2026-11-18T17:00:00+08:00", sources: V2 },
  ];

  const resultsFor = (sources: string[]): SourceResult[] =>
    sources.map((id) => (id === "T-103" ? blocked(id) : ok(id)));

  it("R17: exactly one newly blocked T-103 (at Mon 09:00), partial while listed, cleared and ok at the v2 check", () => {
    let previous: string[] = [];
    const newlyBlockedAt: { at: string; ids: string[] }[] = [];
    const clearedAt: { at: string; ids: string[] }[] = [];
    const statusAt: { at: string; status: string }[] = [];

    for (const slot of slots) {
      const changes = blockedSourceChanges(previous, resultsFor(slot.sources));
      if (changes.newlyBlocked.length > 0) newlyBlockedAt.push({ at: slot.at, ids: changes.newlyBlocked });
      if (changes.cleared.length > 0) clearedAt.push({ at: slot.at, ids: changes.cleared });
      statusAt.push({
        at: slot.at,
        status: checkStatus({ blockedSources: changes.blocked, aiFailed: false }),
      });
      previous = changes.blocked;
    }

    expect(newlyBlockedAt).toEqual([{ at: "2026-11-16T09:00:00+08:00", ids: ["T-103"] }]);
    expect(clearedAt).toEqual([{ at: "2026-11-18T17:00:00+08:00", ids: ["T-103"] }]);
    expect(statusAt.map((s) => s.status)).toEqual([
      "partial",
      "partial",
      "partial",
      "partial",
      "partial",
      "partial",
      "partial",
      "partial",
      "ok",
    ]);
    expect(previous).toEqual([]);
  });
});
