import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, HistorySchema, type Block, type History } from "@/lib/schemas";
import { MockReader, loadFixtures, type MessageReader } from "@/lib/ai";
import { writeBlock } from "@/lib/blocks";
import { historyPath } from "@/lib/history";
import { resetState, SIM_START } from "@/lib/state";
import { loadPeople, runCheck, type CheckSummary } from "@/lib/worker";
import { approveVersion, proposeVersion } from "@/lib/versions";

// Plan milestone 6 batch B (ADR 0034; spec §8 R10–R13). `proposeVersion(stateDir,
// draft, now)` writes a new `in_review` version; `approveVersion(stateDir, { blockId,
// version, by, people, now })` lets a manager take a version that lints clean
// live, and supersedes the old live one. The worker runs only the highest live
// version per block ID. Every test builds its own temp state from the seed at
// SIM_START; every instant is an explicit +08:00 string (ADR 0009, 0010). AI
// readings come only from mock fixtures.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const FIXTURES = path.join(ROOT, "fixtures", "readings.json");
const SEED_V2 = path.join(SEED_DIR, "versions", "H-001.v2.json");

const MON_0800 = "2026-11-16T08:00:00+08:00";
const WED_0900 = "2026-11-18T09:00:00+08:00";
const WED_1300 = "2026-11-18T13:00:00+08:00";
const WED_1700 = "2026-11-18T17:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

/** A fresh reset state: H-001 v1 in_review, H-002 v1 draft, no history. */
const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-versions-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** H-001 v1 exactly as seeded (in_review, not approved), parsed fresh. */
const seedH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

/** A v2 draft built from v1 (in_review, approval null, T-103 dropped). `overrides` change it. */
const draftV2 = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...seedH001(),
  version: 2,
  sources: ["T-101", "T-102"],
  ...overrides,
});

/** H-001 v1 approved by Maya at Mon 08:00, written straight to state (bypasses approveVersion). */
const liveV1 = (): Block => ({
  ...seedH001(),
  status: "live",
  approved_by: "u_maya",
  approved_at: MON_0800,
});

const people = () => loadPeople(SEED_DIR);

const approve = (stateDir: string, input: { blockId?: string; version: number; by: string; now: string }) =>
  approveVersion(stateDir, {
    blockId: input.blockId ?? "H-001",
    version: input.version,
    by: input.by,
    people: people(),
    now: new Date(input.now),
  });

const blockFile = (stateDir: string, name: string): string => path.join(stateDir, "blocks", name);

const readBlockFile = (stateDir: string, name: string): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(blockFile(stateDir, name), "utf8")));

/** Every file under `root`, keyed by POSIX relative path, as base64 bytes. */
const snapshot = (root: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(root, full).split(path.sep).join("/")] = fs.readFileSync(full).toString("base64");
    }
  };
  walk(root);
  return out;
};

/** `snap` without the given keys (files a step is allowed to change). */
const without = (snap: Record<string, string>, ...keys: string[]): Record<string, string> =>
  Object.fromEntries(Object.entries(snap).filter(([key]) => !keys.includes(key)));

const mockReader = (): MessageReader => new MockReader(loadFixtures(FIXTURES));

const run = (stateDir: string, at: string, reader: MessageReader = mockReader()): Promise<CheckSummary[]> =>
  runCheck({ seedDir: SEED_DIR, stateDir, now: new Date(at), reader });

const summariesFor = (summaries: CheckSummary[], blockId = "H-001"): CheckSummary[] =>
  summaries.filter((s) => s.block_id === blockId);

const loadHistory = (stateDir: string, blockId = "H-001"): History =>
  HistorySchema.parse(JSON.parse(fs.readFileSync(historyPath(stateDir, blockId), "utf8")));

// --- R11: only a manager approves ---------------------------------------------

describe("lib/versions approveVersion: who may approve (R11)", () => {
  it.each([
    ["u_leo (the coordinator)", "u_leo"],
    ["u_kim (a developer)", "u_kim"],
    ["u_raj (the dev lead)", "u_raj"],
    ["an unknown id (e.g. the AI)", "u_ai"],
  ])("R11: approval by %s is refused as not a manager and the file is left byte for byte", (_label, by) => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 1, by, now: MON_0800 })).toThrow(/not a manager/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R11: Maya (the manager) approves v1 at Mon 08:00: live, approved_by u_maya, approved_at in +08:00", () => {
    const stateDir = resetOnly();

    const approved = approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });

    expect(approved.status).toBe("live");
    expect(approved.approved_by).toBe("u_maya");
    expect(approved.approved_at).toBe("2026-11-16T08:00:00+08:00");
    expect(approved.stop_reason).toBeNull();
  });

  it("R11: the approved v1 file on disk is the seed v1 with only status and approval changed", () => {
    const stateDir = resetOnly();

    const approved = approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });

    const onDisk = readBlockFile(stateDir, "H-001.v1.json");
    expect(onDisk).toStrictEqual(approved);
    expect(onDisk).toStrictEqual({ ...seedH001(), status: "live", approved_by: "u_maya", approved_at: MON_0800 });
  });

  it("R11: approving v1 changes no other file (H-002, clock, history)", () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });

    expect(without(snapshot(stateDir), "blocks/H-001.v1.json")).toEqual(without(before, "blocks/H-001.v1.json"));
  });
});

// --- R12: a change is a new in_review version ------------------------------------

describe("lib/versions proposeVersion (R12)", () => {
  it("R12: the seed v2 draft proposed at Wed 09:00 is returned in_review as version 2 with no approval", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    const draft: unknown = JSON.parse(fs.readFileSync(SEED_V2, "utf8"));

    const proposed = proposeVersion(stateDir, draft, new Date(WED_0900));

    expect(proposed.id).toBe("H-001");
    expect(proposed.version).toBe(2);
    expect(proposed.status).toBe("in_review");
    expect(proposed.approved_by).toBeNull();
    expect(proposed.approved_at).toBeNull();
    expect(proposed).toStrictEqual(BlockSchema.parse(draft));
  });

  it("R12: proposing v2 writes blocks/H-001.v2.json and leaves v1 (still live) byte for byte", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    const before = snapshot(stateDir);
    const draft: unknown = JSON.parse(fs.readFileSync(SEED_V2, "utf8"));

    const proposed = proposeVersion(stateDir, draft, new Date(WED_0900));

    expect(readBlockFile(stateDir, "H-001.v2.json")).toStrictEqual(proposed);
    const after = snapshot(stateDir);
    expect(after["blocks/H-001.v2.json"]).toBeDefined();
    expect(without(after, "blocks/H-001.v2.json")).toEqual(before);
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });

  it("R12: the next version is the highest existing + 1 (v3 after v2)", () => {
    const stateDir = resetOnly();
    proposeVersion(stateDir, draftV2(), new Date(WED_0900));

    const v3 = proposeVersion(stateDir, draftV2({ version: 3 }), new Date(WED_0900));

    expect(v3.version).toBe(3);
    expect(fs.existsSync(blockFile(stateDir, "H-001.v3.json"))).toBe(true);
  });

  it.each([
    ["version 3 when the next is 2 (skips a number)", { version: 3 }],
    ["version 1 when v1 exists (would overwrite it)", { version: 1 }],
    ["a changed request (the request is never edited)", { request: "Tell me when the iPhone app is ready." }],
    ["status live (a new version waits for approval)", { status: "live" }],
    ["approved_by and approved_at set (a draft carries no approval)", { approved_by: "u_maya", approved_at: WED_0900 }],
  ])("R12: refuses a draft with %s and writes nothing", (_label, overrides) => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    const before = snapshot(stateDir);

    expect(() => proposeVersion(stateDir, draftV2(overrides), new Date(WED_0900))).toThrow();

    expect(snapshot(stateDir)).toEqual(before);
  });

  it.each(["done", "expired", "superseded", "manual"])(
    "R12: a draft with a stop_reason (%s) is refused and nothing is written",
    (reason) => {
      const stateDir = resetOnly();
      approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
      const before = snapshot(stateDir);

      let error: unknown;
      try {
        proposeVersion(stateDir, draftV2({ stop_reason: reason }), new Date(WED_0900));
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).constructor).toBe(Error);
      expect((error as Error).message).toMatch(/stop.?reason/i);
      expect(fs.existsSync(blockFile(stateDir, "H-001.v2.json"))).toBe(false);
      expect(snapshot(stateDir)).toEqual(before);
    },
  );

  it("R12: refuses a draft whose id matches no existing block and writes nothing", () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    expect(() => proposeVersion(stateDir, draftV2({ id: "H-009", version: 1 }), new Date(WED_0900))).toThrow();
    expect(() => proposeVersion(stateDir, draftV2({ id: "H-009", version: 2 }), new Date(WED_0900))).toThrow();

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: refuses a draft that fails BlockSchema (no goal) and writes nothing", () => {
    const stateDir = resetOnly();
    const noGoal = draftV2();
    delete noGoal.goal;
    const before = snapshot(stateDir);

    expect(() => proposeVersion(stateDir, noGoal, new Date(WED_0900))).toThrow();

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: proposing does not require lint to pass (a vague goal is saved in_review)", () => {
    const stateDir = resetOnly();

    const proposed = proposeVersion(stateDir, draftV2({ goal: "Keep an eye on the apps soon." }), new Date(WED_0900));

    expect(proposed.status).toBe("in_review");
    expect(fs.existsSync(blockFile(stateDir, "H-001.v2.json"))).toBe(true);
  });
});

// --- R13: old version keeps running; approval supersedes it -----------------------

describe("lib/versions and lib/worker: versions while a change waits (R13)", () => {
  it("R13: while v2 waits in_review, the Wed 13:00 check runs v1 only (T-103 still blocked)", async () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    proposeVersion(stateDir, draftV2(), new Date(WED_0900));

    const h001 = summariesFor(await run(stateDir, WED_1300));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(1);
    expect(h001[0]?.blocked).toEqual(["T-103"]);
    expect(readBlockFile(stateDir, "H-001.v2.json").status).toBe("in_review");
  });

  it("R13: approving v2 at Wed 13:00 makes v2 live and v1 stopped with reason superseded", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    proposeVersion(stateDir, draftV2(), new Date(WED_0900));

    const v2 = approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 });

    expect(v2.status).toBe("live");
    expect(v2.approved_by).toBe("u_maya");
    expect(v2.approved_at).toBe("2026-11-18T13:00:00+08:00");
    expect(readBlockFile(stateDir, "H-001.v2.json")).toStrictEqual(v2);
    expect(readBlockFile(stateDir, "H-001.v1.json")).toStrictEqual({
      ...liveV1(),
      status: "stopped",
      stop_reason: "superseded",
    });
  });

  it("R13: approving v2 does not touch another block (H-002) or the history", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    proposeVersion(stateDir, draftV2(), new Date(WED_0900));
    const before = snapshot(stateDir);

    approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 });

    const changed = ["blocks/H-001.v1.json", "blocks/H-001.v2.json"];
    expect(without(snapshot(stateDir), ...changed)).toEqual(without(before, ...changed));
  });

  it("R13: after v2 is approved at Wed 13:00, the Wed 17:00 check runs v2 only, with nothing blocked", async () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    proposeVersion(stateDir, draftV2(), new Date(WED_0900));
    await run(stateDir, WED_1300);
    approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 });

    const h001 = summariesFor(await run(stateDir, WED_1700));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(2);
    expect(h001[0]?.blocked).toEqual([]);
    expect(loadHistory(stateDir).checks.map((c) => c.block_version)).toEqual([1, 2]);
  });
});

// --- Approval gate (ADR 0023, 0034) ----------------------------------------------------

describe("lib/versions approveVersion: the gate", () => {
  it("gate: approving an in_review version that fails lint (vague goal) is refused naming R4; nothing written", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    proposeVersion(stateDir, draftV2({ goal: "Keep an eye on the apps soon." }), new Date(WED_0900));
    const before = snapshot(stateDir);

    let error: unknown;
    try {
      approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 });
    } catch (e) {
      error = e;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/lint failed/);
    expect((error as Error).message).toMatch(/R4/);
    expect(snapshot(stateDir)).toEqual(before);
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });

  it("gate: an in_review file that fails BlockSchema (unknown key) is refused; nothing written", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    fs.writeFileSync(
      blockFile(stateDir, "H-001.v2.json"),
      `${JSON.stringify({ ...draftV2(), owner: "u_leo" }, null, 2)}\n`,
    );
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 })).toThrow();

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("gate: approving a version that is already live is refused as not in review", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 1, by: "u_maya", now: WED_1300 })).toThrow(/not in review/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("gate: approving a stopped version is refused as not in review", () => {
    const stateDir = resetOnly();
    writeBlock(stateDir, { ...liveV1(), status: "stopped", stop_reason: "manual" });
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 1, by: "u_maya", now: WED_1300 })).toThrow(/not in review/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("gate: approving a version that does not exist is refused; nothing written", () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 5, by: "u_maya", now: MON_0800 })).toThrow();
    expect(() => approve(stateDir, { blockId: "H-009", version: 1, by: "u_maya", now: MON_0800 })).toThrow();

    expect(snapshot(stateDir)).toEqual(before);
  });
});
