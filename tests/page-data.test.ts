import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resetState, SIM_START } from "@/lib/state";
import { approveVersion } from "@/lib/versions";
import { loadPeople } from "@/lib/worker";
import { loadEditPage, loadPageContext, loadReviewPage, type PageContext } from "@/app/page-data";

// Milestone 8 ux-review fixes (spec §3, §11 Edit and approve, §8 R11, R12;
// ADR 0035). The page loaders in `app/page-data.ts` decide what the review and
// edit pages offer:
// - `loadReviewPage(...).canApprove` is true only when the version's raw status
//   is `in_review` AND lint at the clock's `now` has no reasons (R11: approval
//   needs lint clean; a live version has nothing to approve).
// - `loadEditPage(...).hasWednesday` is true only when the seed's prepared
//   Wednesday edit is ahead of state (its `version` is greater than the latest
//   version in state). When it is not ahead, `load = "wednesday"` falls back to
//   the latest version as the next draft (`source: "latest"`).
// Every test builds its own temp state from the seed and reads `now` from the
// state's clock file (ADR 0009); every instant is an explicit +08:00 string
// (ADR 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");
const SEED_V2 = path.join(SEED_DIR, "versions", "H-001.v2.json");

const MON_08 = "2026-11-16T08:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

/** A fresh reset of the real seed (H-001 v1 in_review, H-002 draft), clock at SIM_START. */
const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-page-data-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** A fresh reset plus Maya's v1 approval at Mon 08:00. */
const liveV1 = (): string => {
  const stateDir = resetOnly();
  approveVersion(stateDir, {
    blockId: "H-001",
    version: 1,
    by: "u_maya",
    people: loadPeople(SEED_DIR),
    now: new Date(MON_08),
  });
  return stateDir;
};

/** The seed's Wednesday edit, parsed, with `overrides` applied. */
const seedV2 = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...(JSON.parse(fs.readFileSync(SEED_V2, "utf8")) as Record<string, unknown>),
  ...overrides,
});

/** Writes `json` straight into the state as `blocks/<name>` (bypasses proposeVersion). */
const writeStateBlock = (stateDir: string, name: string, json: unknown): void => {
  fs.writeFileSync(path.join(stateDir, "blocks", name), `${JSON.stringify(json, null, 2)}\n`);
};

/** The page context for `stateDir`, as a page request would build it (cookie as given). */
const ctxFor = (stateDir: string, cookie?: string): PageContext =>
  loadPageContext({ HAWK_SEED_DIR: SEED_DIR, HAWK_STATE_DIR: stateDir }, ROOT, cookie);

// --- Review page: R11 --------------------------------------------------------

describe("loadReviewPage canApprove (R11)", () => {
  it("R11: the seed's H-001 v1 in review with lint clean can be approved", () => {
    const page = loadReviewPage(ctxFor(resetOnly()), "H-001", 1);
    expect(page).not.toBeNull();
    expect(page!.status).toBe("in_review");
    expect(page!.lint).toEqual([]);
    expect(page!.canApprove).toBe(true);
  });

  it("R11: a version in review whose lint fails (expiry in the past) cannot be approved", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", seedV2({ expires_on: "2026-11-01" }));
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 2);
    expect(page).not.toBeNull();
    expect(page!.status).toBe("in_review");
    expect(page!.lint.length).toBeGreaterThan(0);
    expect(page!.lint.some((r) => r.field === "expires_on")).toBe(true);
    expect(page!.canApprove).toBe(false);
  });

  it("R11: a live version cannot be approved", () => {
    const page = loadReviewPage(ctxFor(liveV1()), "H-001", 1);
    expect(page).not.toBeNull();
    expect(page!.status).toBe("live");
    expect(page!.lint).toEqual([]);
    expect(page!.canApprove).toBe(false);
  });

  it("R11: the clean seed Wednesday edit waiting in review can be approved", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", seedV2());
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 2);
    expect(page!.status).toBe("in_review");
    expect(page!.lint).toEqual([]);
    expect(page!.canApprove).toBe(true);
  });
});

// --- Edit page: R12 ----------------------------------------------------------

describe("loadEditPage Wednesday edit (R12)", () => {
  it("R12: on fresh seed state (only H-001 v1) the Wednesday edit is offered", () => {
    const page = loadEditPage(ctxFor(resetOnly(), "u_leo"), "H-001", undefined);
    expect(page).not.toBeNull();
    expect(page!.latest).toBe(1);
    expect(page!.hasWednesday).toBe(true);
    expect(page!.source).toBe("latest");
  });

  it("R12: on fresh seed state, load=wednesday starts the textarea from the Wednesday edit", () => {
    const page = loadEditPage(ctxFor(resetOnly(), "u_leo"), "H-001", "wednesday");
    expect(page).not.toBeNull();
    expect(page!.source).toBe("wednesday");
    expect(page!.hasWednesday).toBe(true);
    expect((JSON.parse(page!.json) as { version: number }).version).toBe(2);
  });

  it("R12: once state already has H-001 v2 the Wednesday edit is no longer offered", () => {
    const stateDir = liveV1();
    fs.copyFileSync(SEED_V2, path.join(stateDir, "blocks", "H-001.v2.json"));
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", undefined);
    expect(page).not.toBeNull();
    expect(page!.latest).toBe(2);
    expect(page!.hasWednesday).toBe(false);
  });

  it("R12: once state already has H-001 v2, load=wednesday falls back to the latest as v3", () => {
    const stateDir = liveV1();
    fs.copyFileSync(SEED_V2, path.join(stateDir, "blocks", "H-001.v2.json"));
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", "wednesday");
    expect(page).not.toBeNull();
    expect(page!.source).toBe("latest");
    expect(page!.hasWednesday).toBe(false);
    expect((JSON.parse(page!.json) as { version: number }).version).toBe(3);
  });
});
