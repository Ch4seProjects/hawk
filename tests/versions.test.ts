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
import { approveVersion, proposeVersion, rejectVersion, type RejectInput } from "@/lib/versions";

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

// --- R39: the manager sends a version in review back to draft --------------------
//
// User-approved 2026-11-29. `rejectVersion(stateDir, { blockId, version, by,
// people, reason, now })` checks, in order: `by` is a manager; the version
// exists; its raw status is `in_review`; the trimmed reason is 1–280
// characters; the file parses with `BlockSchema`. Lint is not required. On
// success the same file becomes `draft` with `rejection: { by, at:
// toSgtIso(now), reason: <trimmed> }`, no approval, every other field as it
// was, and no other file changes. Every refusal is a plain Error and writes
// nothing.

const WED_1030 = "2026-11-18T10:30:00+08:00";
const REASON = "Please keep T-103 in the sources until Raj confirms access.";

/** rejectVersion for H-001 v2 by Maya at Wed 10:30 with REASON; `input` overrides any of it. */
const reject = (stateDir: string, input: Partial<RejectInput> = {}): Block =>
  rejectVersion(stateDir, {
    blockId: "H-001",
    version: 2,
    by: "u_maya",
    people: people(),
    reason: REASON,
    now: new Date(WED_1030),
    ...input,
  });

/** Reset, v1 approved Mon 08:00, then v2 (`draftV2(overrides)`) proposed Wed 09:00 and waiting. */
const v2Waiting = (overrides: Record<string, unknown> = {}): string => {
  const stateDir = resetOnly();
  approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
  proposeVersion(stateDir, draftV2(overrides), new Date(WED_0900));
  return stateDir;
};

/** A block file's JSON as written, without BlockSchema (so a new key is visible as is). */
const readRaw = (stateDir: string, name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(blockFile(stateDir, name), "utf8")) as Record<string, unknown>;

/** The Error `fn` throws; fails the test if it returns. */
const thrown = (fn: () => unknown): Error => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  }
  throw new Error("expected a throw, but it returned");
};

describe("lib/versions rejectVersion: success (R39)", () => {
  it("R39: Maya sends v2 back: it returns v2 as draft, no approval, rejection by u_maya at now (+08:00) with the reason", () => {
    const stateDir = v2Waiting();

    const rejected = reject(stateDir);

    expect(rejected.id).toBe("H-001");
    expect(rejected.version).toBe(2);
    expect(rejected.status).toBe("draft");
    expect(rejected.approved_by).toBeNull();
    expect(rejected.approved_at).toBeNull();
    expect(rejected.stop_reason).toBeNull();
    expect(rejected.rejection).toEqual({ by: "u_maya", at: "2026-11-18T10:30:00+08:00", reason: REASON });
  });

  it("R39: the v2 file on disk is the proposed v2 with only status and rejection changed", () => {
    const stateDir = v2Waiting();

    const rejected = reject(stateDir);

    const onDisk = readRaw(stateDir, "H-001.v2.json");
    expect(onDisk).toStrictEqual({
      ...draftV2(),
      status: "draft",
      rejection: { by: "u_maya", at: WED_1030, reason: REASON },
    });
    expect(onDisk).toEqual(rejected);
  });

  it("R39: rejecting v2 changes no other file: live v1, H-002, the clock and history stay byte for byte", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    reject(stateDir);

    expect(without(snapshot(stateDir), "blocks/H-001.v2.json")).toEqual(without(before, "blocks/H-001.v2.json"));
    expect(readBlockFile(stateDir, "H-001.v1.json")).toStrictEqual(liveV1());
  });

  it("R39: the rejection time comes from now, not the real clock (Wed 16:45:12 gives 16:45:12+08:00)", () => {
    const stateDir = v2Waiting();

    const rejected = reject(stateDir, { now: new Date("2026-11-18T16:45:12+08:00") });

    expect(rejected.rejection?.at).toBe("2026-11-18T16:45:12+08:00");
    expect(readRaw(stateDir, "H-001.v2.json").rejection).toMatchObject({ at: "2026-11-18T16:45:12+08:00" });
  });

  it("R39: the reason is stored trimmed", () => {
    const stateDir = v2Waiting();

    const rejected = reject(stateDir, { reason: "   Please keep T-103.\n  " });

    expect(rejected.rejection?.reason).toBe("Please keep T-103.");
    expect(readRaw(stateDir, "H-001.v2.json").rejection).toMatchObject({ reason: "Please keep T-103." });
  });

  it("R39: a reason of exactly 280 characters after trimming is accepted, even with spaces around it", () => {
    const stateDir = v2Waiting();
    const body = "b".repeat(280);

    const rejected = reject(stateDir, { reason: `  ${body}  ` });

    expect(rejected.rejection?.reason).toBe(body);
  });

  it("R39: lint is not required to send back: a v2 in review with a vague goal (R4) is rejected", () => {
    const stateDir = v2Waiting({ goal: "Keep an eye on the apps soon." });

    const rejected = reject(stateDir);

    expect(rejected.status).toBe("draft");
    expect(readRaw(stateDir, "H-001.v2.json").status).toBe("draft");
  });

  it("R39: the seed's v1 in review (no live version yet) can be sent back to draft", () => {
    const stateDir = resetOnly();

    const rejected = reject(stateDir, { version: 1 });

    expect(rejected.status).toBe("draft");
    expect(rejected.rejection).toEqual({ by: "u_maya", at: WED_1030, reason: REASON });
  });
});

describe("lib/versions rejectVersion: refusals write nothing (R39)", () => {
  it.each([
    ["u_leo (the coordinator)", "u_leo"],
    ["u_kim (a developer)", "u_kim"],
    ["u_raj (the dev lead)", "u_raj"],
    ["an unknown id (e.g. the AI)", "u_ai"],
  ])("R39: a reject by %s is refused as not a manager and nothing is written", (_label, by) => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const error = thrown(() => reject(stateDir, { by }));

    expect(error.constructor).toBe(Error);
    expect(error.message).toMatch(/not a manager/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting a version that does not exist is refused with No version and nothing is written", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    expect(thrown(() => reject(stateDir, { version: 5 })).message).toMatch(/No version/);
    expect(thrown(() => reject(stateDir, { blockId: "H-009", version: 1 })).message).toMatch(/No version/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting the live v1 is refused as not in review and nothing is written", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const error = thrown(() => reject(stateDir, { version: 1 }));

    expect(error.constructor).toBe(Error);
    expect(error.message).toMatch(/not in review/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting a stopped version is refused as not in review and nothing is written", () => {
    const stateDir = resetOnly();
    writeBlock(stateDir, { ...liveV1(), status: "stopped", stop_reason: "manual" });
    const before = snapshot(stateDir);

    expect(thrown(() => reject(stateDir, { version: 1 })).message).toMatch(/not in review/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting a draft (H-002's seed draft) is refused as not in review and nothing is written", () => {
    const stateDir = resetOnly();
    const before = snapshot(stateDir);

    expect(thrown(() => reject(stateDir, { blockId: "H-002", version: 1 })).message).toMatch(/not in review/);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: a version already sent back (draft) cannot be sent back again; its first rejection is kept", () => {
    const stateDir = v2Waiting();
    reject(stateDir);
    const before = snapshot(stateDir);

    const error = thrown(() =>
      reject(stateDir, { reason: "A second reason.", now: new Date("2026-11-18T11:00:00+08:00") }),
    );

    expect(error.message).toMatch(/not in review/);
    expect(snapshot(stateDir)).toEqual(before);
    expect(readRaw(stateDir, "H-001.v2.json").rejection).toEqual({ by: "u_maya", at: WED_1030, reason: REASON });
  });

  it.each([
    ["empty", ""],
    ["one space", " "],
    ["spaces, a tab and a newline", "  \t\n  "],
  ])("R39: a reason that is %s is refused as reason is required and nothing is written", (_label, reason) => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const error = thrown(() => reject(stateDir, { reason }));

    expect(error.constructor).toBe(Error);
    expect(error.message).toMatch(/reason is required/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: a reason of 281 characters after trimming is refused naming 280 and nothing is written", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const error = thrown(() => reject(stateDir, { reason: ` ${"c".repeat(281)} ` }));

    expect(error.constructor).toBe(Error);
    expect(error.message).toMatch(/280/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: an in_review file that fails BlockSchema (unknown key) is refused with a block schema error; nothing written", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    fs.writeFileSync(
      blockFile(stateDir, "H-001.v2.json"),
      `${JSON.stringify({ ...draftV2(), owner: "u_leo" }, null, 2)}\n`,
    );
    const before = snapshot(stateDir);

    const error = thrown(() => reject(stateDir));

    expect(error.constructor).toBe(Error);
    expect(error.message).toMatch(/block schema/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: the manager check comes first: a coordinator with an empty reason on a missing version is told not a manager", () => {
    const stateDir = v2Waiting();

    expect(thrown(() => reject(stateDir, { by: "u_leo", version: 9, reason: "" })).message).toMatch(/not a manager/);
  });

  it("R39: then existence: the manager with an empty reason on a missing version is told No version", () => {
    const stateDir = v2Waiting();

    expect(thrown(() => reject(stateDir, { version: 9, reason: "" })).message).toMatch(/No version/);
  });

  it("R39: then status: the manager with an empty reason on the live v1 is told not in review", () => {
    const stateDir = v2Waiting();

    expect(thrown(() => reject(stateDir, { version: 1, reason: "" })).message).toMatch(/not in review/);
  });

  it("R39: a version sent back cannot then be approved (not in review); v1 stays live", () => {
    const stateDir = v2Waiting();
    reject(stateDir);
    const before = snapshot(stateDir);

    expect(() => approve(stateDir, { version: 2, by: "u_maya", now: WED_1300 })).toThrow(/not in review/);

    expect(snapshot(stateDir)).toEqual(before);
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });
});

describe("lib/versions proposeVersion after a rejection (R39)", () => {
  it("R39: proposeVersion refuses a draft that carries a rejection, naming rejection, and writes nothing", () => {
    const stateDir = resetOnly();
    approve(stateDir, { version: 1, by: "u_maya", now: MON_0800 });
    const before = snapshot(stateDir);

    const error = thrown(() =>
      proposeVersion(
        stateDir,
        draftV2({ rejection: { by: "u_maya", at: WED_1030, reason: REASON } }),
        new Date(WED_0900),
      ),
    );

    expect(error.message).toMatch(/rejection/);
    expect(fs.existsSync(blockFile(stateDir, "H-001.v2.json"))).toBe(false);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: after v2 is sent back, Leo's v3 (request unchanged, in_review, no rejection) is saved; v2 stays the rejected draft", () => {
    const stateDir = v2Waiting();
    reject(stateDir);

    const v3 = proposeVersion(
      stateDir,
      draftV2({ version: 3, sources: ["T-101", "T-102", "T-103"] }),
      new Date(WED_1300),
    );

    expect(v3.version).toBe(3);
    expect(v3.status).toBe("in_review");
    expect(v3.rejection).toBeUndefined();
    expect(readRaw(stateDir, "H-001.v3.json")).not.toHaveProperty("rejection");
    expect(readRaw(stateDir, "H-001.v2.json")).toMatchObject({
      status: "draft",
      rejection: { by: "u_maya", at: WED_1030, reason: REASON },
    });
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });

  it("R39: the rejected v2 still counts toward the version number: proposing v2 again is refused as the wrong version", () => {
    const stateDir = v2Waiting();
    reject(stateDir);
    const before = snapshot(stateDir);

    expect(thrown(() => proposeVersion(stateDir, draftV2(), new Date(WED_1300))).message).toMatch(/wrong version/i);

    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: while v2 is sent back, the Wed 13:00 check still runs v1 only", async () => {
    const stateDir = v2Waiting();
    reject(stateDir);

    const h001 = summariesFor(await run(stateDir, WED_1300));

    expect(h001).toHaveLength(1);
    expect(h001[0]?.version).toBe(1);
  });
});
