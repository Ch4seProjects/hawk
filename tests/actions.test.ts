import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, type Block } from "@/lib/schemas";
import { resetState, SIM_START } from "@/lib/state";
import { approveVersion, proposeVersion } from "@/lib/versions";
import { loadPeople } from "@/lib/worker";
import {
  approve,
  loadWednesdayEdit,
  reject,
  saveEdit,
  viewerFrom,
  type RejectActionInput,
  type RejectResult,
} from "@/lib/actions";

// Plan milestone 8 batch C, step 3 (spec §3, §11 Edit and approve, §8 R11,
// R12; ADR 0034, 0035). `lib/actions.ts` holds the plain functions the Server
// Actions call. They check the viewer's role first, then call
// `proposeVersion` / `approveVersion`, and never throw for user errors: they
// return `{ ok: false, error }` with a plain message and write nothing.
// `saveEdit` returns the draft's lint reasons (lint is shown, not required,
// R12); approval needs lint clean (R11). `viewerFrom` maps the `hawk_viewer`
// cookie to a Hawk user; missing, unknown or invalid means Maya. Every test
// builds its own temp state from the seed; every instant is an explicit
// +08:00 string (ADR 0009, 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const SEED_V2 = path.join(SEED_DIR, "versions", "H-001.v2.json");

const MON_08 = "2026-11-16T08:00:00+08:00";
const WED_09 = "2026-11-18T09:00:00+08:00";
const WED_13 = "2026-11-18T13:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

const people = () => loadPeople(SEED_DIR);

const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-actions-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** A fresh reset plus Maya's v1 approval at Mon 08:00, through approveVersion. */
const liveV1 = (): string => {
  const stateDir = resetOnly();
  approveVersion(stateDir, { blockId: "H-001", version: 1, by: "u_maya", people: people(), now: new Date(MON_08) });
  return stateDir;
};

/** The Wednesday edit's text exactly as in the seed. */
const wednesdayText = (): string => fs.readFileSync(SEED_V2, "utf8");

/** The Wednesday edit parsed, with `overrides` applied, as JSON text. */
const wednesdayWith = (overrides: Record<string, unknown>): string =>
  JSON.stringify({ ...(JSON.parse(wednesdayText()) as Record<string, unknown>), ...overrides }, null, 2);

/** v1 live plus v2 proposed at Wed 09:00 through proposeVersion (bypasses saveEdit). */
const v2Waiting = (overrides: Record<string, unknown> = {}): string => {
  const stateDir = liveV1();
  proposeVersion(stateDir, JSON.parse(wednesdayWith(overrides)) as unknown, new Date(WED_09));
  return stateDir;
};

const blockFile = (stateDir: string, name: string): string => path.join(stateDir, "blocks", name);

const readBlockFile = (stateDir: string, name: string): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(blockFile(stateDir, name), "utf8")));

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

const save = (stateDir: string, viewerId: string, json: string, blockId = "H-001") =>
  saveEdit({ stateDir, seedDir: SEED_DIR, viewerId, blockId, json, now: new Date(WED_09) });

const approveAs = (stateDir: string, viewerId: string, version = 2, blockId = "H-001") =>
  approve({ stateDir, viewerId, blockId, version, people: people(), now: new Date(WED_13) });

// --- saveEdit (R12) -----------------------------------------------------------

describe("lib/actions saveEdit", () => {
  it("R12: Leo's save of the Wednesday JSON at Wed 09:00 returns ok, version 2 and no lint reasons, and writes v2", () => {
    const stateDir = liveV1();

    const result = save(stateDir, "u_leo", wednesdayText());

    expect(result).toEqual({ ok: true, version: 2, lint: [] });
    const v2 = readBlockFile(stateDir, "H-001.v2.json");
    expect(v2).toEqual(BlockSchema.parse(JSON.parse(wednesdayText())));
    expect(v2.status).toBe("in_review");
    // v1 keeps running while v2 waits (R13).
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });

  it.each([
    ["Maya (the manager)", "u_maya"],
    ["Raj (not a Hawk user)", "u_raj"],
    ["an unknown id", "u_nobody"],
  ])("R12: a save by %s is refused with a plain message and nothing is written", (_label, viewerId) => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = save(stateDir, viewerId, wednesdayText());

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/coordinator/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: a draft that fails lint is still saved, with its lint reasons returned", () => {
    const stateDir = liveV1();

    const result = save(stateDir, "u_leo", wednesdayWith({ goal: "Keep an eye on the apps." }));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.version).toBe(2);
      expect(result.lint.map((r) => r.rule)).toContain("R4");
    }
    expect(readBlockFile(stateDir, "H-001.v2.json").goal).toBe("Keep an eye on the apps.");
  });

  it("R12: JSON that does not parse returns ok false with a message and writes nothing", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = save(stateDir, "u_leo", '{ "id": "H-001", ');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/json/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: a draft proposeVersion refuses (wrong version) returns ok false with its reason, no throw, nothing written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = save(stateDir, "u_leo", wednesdayWith({ version: 3 }));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/wrong version/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: a draft that changes the request returns ok false and nothing is written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = save(stateDir, "u_leo", wednesdayWith({ request: "Tell me when the apps are kind of ready." }));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/request/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: a draft without a title is refused on save (BlockSchema), not by lint, and nothing is written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);
    const draft = JSON.parse(wednesdayText()) as Record<string, unknown>;
    delete draft.title;

    const result = save(stateDir, "u_leo", JSON.stringify(draft));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/title/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R12: JSON whose id is not the block being edited returns ok false and nothing is written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = save(stateDir, "u_leo", wednesdayText(), "H-002");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/H-002/);
    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- approve (R11) ------------------------------------------------------------

describe("lib/actions approve", () => {
  it("R11: Maya's approve of v2 returns ok, makes v2 live and v1 stopped / superseded", () => {
    const stateDir = v2Waiting();

    const result = approveAs(stateDir, "u_maya");

    expect(result).toEqual({ ok: true, version: 2 });
    const v2 = readBlockFile(stateDir, "H-001.v2.json");
    expect(v2.status).toBe("live");
    expect(v2.approved_by).toBe("u_maya");
    expect(v2.approved_at).toBe(WED_13);
    const v1 = readBlockFile(stateDir, "H-001.v1.json");
    expect(v1.status).toBe("stopped");
    expect(v1.stop_reason).toBe("superseded");
  });

  it.each([
    ["Leo (the coordinator)", "u_leo"],
    ["Raj (not a Hawk user)", "u_raj"],
    ["an unknown id", "u_nobody"],
  ])("R11: an approve by %s is refused with a plain message and nothing is written", (_label, viewerId) => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const result = approveAs(stateDir, viewerId);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/manager/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R11: approving a version that fails lint is refused with a message naming lint, and nothing is written", () => {
    const stateDir = v2Waiting({ goal: "Keep an eye on the apps." });
    const before = snapshot(stateDir);

    const result = approveAs(stateDir, "u_maya");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/lint/i);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R11: approving a version that does not exist returns ok false (no throw) and nothing is written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = approveAs(stateDir, "u_maya", 2);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R11: approving a version that is already live returns ok false (not in review) and nothing is written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = approveAs(stateDir, "u_maya", 1);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not in review/i);
    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- reject (R39) -------------------------------------------------------------
//
// User-approved 2026-11-29: the manager sends a version in review back to
// draft with a short reason. `reject` checks the viewer is a manager, then
// calls `rejectVersion`; a refusal returns `{ ok: false, error }` (never a
// throw) and writes nothing.

const WED_1030 = "2026-11-18T10:30:00+08:00";
const REASON = "Please keep T-103 in the sources until Raj confirms access.";

const rejectAs = (stateDir: string, viewerId: string, input: Partial<RejectActionInput> = {}): RejectResult =>
  reject({
    stateDir,
    viewerId,
    blockId: "H-001",
    version: 2,
    reason: REASON,
    people: people(),
    now: new Date(WED_1030),
    ...input,
  });

const readRaw = (stateDir: string, name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(blockFile(stateDir, name), "utf8")) as Record<string, unknown>;

describe("lib/actions reject", () => {
  it("R39: Maya's reject of v2 returns ok with version 2 and writes v2 as a draft carrying her reason", () => {
    const stateDir = v2Waiting();

    const result = rejectAs(stateDir, "u_maya");

    expect(result).toEqual({ ok: true, version: 2 });
    const v2 = readRaw(stateDir, "H-001.v2.json");
    expect(v2.status).toBe("draft");
    expect(v2.approved_by).toBeNull();
    expect(v2.approved_at).toBeNull();
    expect(v2.rejection).toEqual({ by: "u_maya", at: WED_1030, reason: REASON });
    // v1 keeps running (R13).
    expect(readBlockFile(stateDir, "H-001.v1.json").status).toBe("live");
  });

  it.each([
    ["Leo (the coordinator)", "u_leo"],
    ["Raj (not a Hawk user)", "u_raj"],
    ["an unknown id", "u_nobody"],
  ])("R39: a reject by %s is refused with the manager-only message and nothing is written", (_label, viewerId) => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const result = rejectAs(stateDir, viewerId);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Only a manager can send a version back");
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting the live v1 returns ok false (not in review), no throw, and nothing is written", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const result = rejectAs(stateDir, "u_maya", { version: 1 });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not in review/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: rejecting a version that does not exist returns ok false (No version), no throw, nothing written", () => {
    const stateDir = liveV1();
    const before = snapshot(stateDir);

    const result = rejectAs(stateDir, "u_maya");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/No version/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it.each([
    ["empty", ""],
    ["only whitespace", "   \n "],
  ])("R39: a reason that is %s returns ok false (reason is required) and nothing is written", (_label, reason) => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const result = rejectAs(stateDir, "u_maya", { reason });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/reason is required/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: a reason longer than 280 characters returns ok false naming 280 and nothing is written", () => {
    const stateDir = v2Waiting();
    const before = snapshot(stateDir);

    const result = rejectAs(stateDir, "u_maya", { reason: "d".repeat(281) });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/280/);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("R39: a version in review that fails lint can still be sent back", () => {
    const stateDir = v2Waiting({ goal: "Keep an eye on the apps." });

    const result = rejectAs(stateDir, "u_maya");

    expect(result).toEqual({ ok: true, version: 2 });
    expect(readRaw(stateDir, "H-001.v2.json").status).toBe("draft");
  });

  it("R39: after a reject, Leo's save of a v3 (no rejection key) goes through saveEdit as in_review", () => {
    const stateDir = v2Waiting();
    expect(rejectAs(stateDir, "u_maya")).toEqual({ ok: true, version: 2 });

    const result = saveEdit({
      stateDir,
      seedDir: SEED_DIR,
      viewerId: "u_leo",
      blockId: "H-001",
      json: wednesdayWith({ version: 3 }),
      now: new Date(WED_13),
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.version).toBe(3);
    expect(readRaw(stateDir, "H-001.v3.json").status).toBe("in_review");
  });
});

// --- viewerFrom (hawk_viewer cookie) ------------------------------------------

describe("lib/actions viewerFrom", () => {
  it.each([
    ["no cookie", undefined],
    ["an empty value", ""],
    ["a person who does not use Hawk (u_raj)", "u_raj"],
    ["a person who does not use Hawk (u_kim)", "u_kim"],
    ["garbage", "garbage"],
  ])("dashboard: %s means Maya (manager)", (_label, cookie) => {
    const viewer = viewerFrom(cookie, people());

    expect(viewer.id).toBe("u_maya");
    expect(viewer.role).toBe("manager");
  });

  it("dashboard: u_leo means Leo (coordinator)", () => {
    const viewer = viewerFrom("u_leo", people());

    expect(viewer).toEqual(people().find((p) => p.id === "u_leo"));
  });

  it("dashboard: u_maya means Maya, as her people.json entry", () => {
    expect(viewerFrom("u_maya", people())).toEqual(people().find((p) => p.id === "u_maya"));
  });
});

// --- loadWednesdayEdit --------------------------------------------------------

describe("lib/actions loadWednesdayEdit", () => {
  it("dashboard: returns pretty JSON that parses to the v2 seed block", () => {
    const text = loadWednesdayEdit(SEED_DIR, "H-001");

    expect(JSON.parse(text)).toEqual(JSON.parse(wednesdayText()));
    expect(text).toContain('\n  "id": "H-001"');
  });

  it("dashboard: throws a plain Error for a block with no Wednesday edit", () => {
    expect(() => loadWednesdayEdit(SEED_DIR, "H-002")).toThrow(Error);
  });
});
