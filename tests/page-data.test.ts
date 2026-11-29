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

// Review page redesign (2026-11-29): the page gets the parsed version and the chat's threads for the plain-language sheet.
describe("loadReviewPage review sheet data", () => {
  it("review: v1 comes with its parsed block and the chat's threads (T-103 forbidden)", () => {
    const page = loadReviewPage(ctxFor(resetOnly()), "H-001", 1);
    expect(page!.block).toMatchObject({ id: "H-001", version: 1, sources: ["T-101", "T-102", "T-103"] });
    expect(page!.threads.find((t) => t.id === "T-103")).toMatchObject({ name: "#leads-private", access: "forbidden" });
  });

  it("review: a version that does not parse as a block (H-002's draft) has no block, so only its JSON shows", () => {
    const page = loadReviewPage(ctxFor(resetOnly()), "H-002", 1);
    expect(page).not.toBeNull();
    expect(page!.block).toBeNull();
    expect(page!.json).toContain("H-002");
  });
});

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

// --- R39: send back ---------------------------------------------------------
//
// User-approved 2026-11-29: the manager can send a version in review back to
// draft with a reason. `canReject` is the raw status being `in_review` (lint
// does not matter). The edit page shows the latest version's rejection (when
// it is a draft carrying one) as `{ version, by: <name>, at, reason }`, and the
// starting JSON never carries a `rejection` key.

const REJECTED_AT = "2026-11-18T10:30:00+08:00";
const REASON = "Please keep T-103 in the sources until Raj confirms access.";

/** The seed Wednesday edit as Maya sent it back: draft, no approval, with a rejection. */
const rejectedV2 = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
  seedV2({ status: "draft", rejection: { by: "u_maya", at: REJECTED_AT, reason: REASON }, ...overrides });

describe("loadReviewPage canReject (R39)", () => {
  it("R39: the seed's H-001 v1 in review can be sent back", () => {
    const page = loadReviewPage(ctxFor(resetOnly()), "H-001", 1);
    expect(page!.status).toBe("in_review");
    expect(page!.canReject).toBe(true);
  });

  it("R39: a v2 in review whose lint fails can still be sent back, though it cannot be approved", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", seedV2({ expires_on: "2026-11-01" }));
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 2);
    expect(page!.lint.length).toBeGreaterThan(0);
    expect(page!.canApprove).toBe(false);
    expect(page!.canReject).toBe(true);
  });

  it("R39: the clean Wednesday edit in review can be sent back as well as approved", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", seedV2());
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 2);
    expect(page!.canApprove).toBe(true);
    expect(page!.canReject).toBe(true);
  });

  it("R39: a live version cannot be sent back", () => {
    const page = loadReviewPage(ctxFor(liveV1()), "H-001", 1);
    expect(page!.status).toBe("live");
    expect(page!.canReject).toBe(false);
  });

  it("R39: a draft (H-002's seed draft) cannot be sent back", () => {
    const page = loadReviewPage(ctxFor(resetOnly()), "H-002", 1);
    expect(page!.status).toBe("draft");
    expect(page!.canReject).toBe(false);
  });

  it("R39: a version already sent back (draft with a rejection) cannot be sent back again", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", rejectedV2());
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 2);
    expect(page!.status).toBe("draft");
    expect(page!.canReject).toBe(false);
    expect(page!.canApprove).toBe(false);
  });

  it("R39: a stopped version cannot be sent back", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v1.json", {
      ...(JSON.parse(fs.readFileSync(path.join(stateDir, "blocks", "H-001.v1.json"), "utf8")) as Record<string, unknown>),
      status: "stopped",
      stop_reason: "manual",
    });
    const page = loadReviewPage(ctxFor(stateDir), "H-001", 1);
    expect(page!.status).toBe("stopped");
    expect(page!.canReject).toBe(false);
  });
});

describe("loadEditPage rejection (R39)", () => {
  it("R39: when the latest version is a sent-back draft, the edit page shows its version, Maya's name, the time and the reason", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", rejectedV2());
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", undefined);
    expect(page).not.toBeNull();
    expect(page!.latest).toBe(2);
    expect(page!.rejection).toEqual({ version: 2, by: "Maya Tan", at: REJECTED_AT, reason: REASON });
  });

  it("R39: the starting JSON after a rejection is v3 in review with no rejection key and no approval", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", rejectedV2());
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", undefined);
    const draft = JSON.parse(page!.json) as Record<string, unknown>;
    expect(draft).not.toHaveProperty("rejection");
    expect(draft).toMatchObject({ id: "H-001", version: 3, status: "in_review", approved_by: null, approved_at: null, stop_reason: null });
    expect(draft.sources).toEqual(["T-101", "T-102"]);
    expect(page!.json).not.toContain("rejection");
  });

  it("R39: load=wednesday after a rejection falls back to the latest as v3, still with no rejection key", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", rejectedV2());
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", "wednesday");
    expect(page!.source).toBe("latest");
    expect(page!.json).not.toContain("rejection");
    expect(page!.rejection).toMatchObject({ version: 2, reason: REASON });
  });

  it("R39: with a live latest version there is no rejection to show", () => {
    const page = loadEditPage(ctxFor(liveV1(), "u_leo"), "H-001", undefined);
    expect(page!.rejection).toBeNull();
  });

  it("R39: with the latest version waiting in review there is no rejection to show", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", seedV2());
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", undefined);
    expect(page!.rejection).toBeNull();
  });

  it("R39: a draft with no rejection (H-002's seed draft) shows no rejection", () => {
    const page = loadEditPage(ctxFor(resetOnly(), "u_leo"), "H-002", undefined);
    expect(page).not.toBeNull();
    expect(page!.rejection).toBeNull();
  });

  it("R39: once v3 is saved after the rejected v2, the edit page no longer shows v2's rejection", () => {
    const stateDir = liveV1();
    writeStateBlock(stateDir, "H-001.v2.json", rejectedV2());
    writeStateBlock(stateDir, "H-001.v3.json", seedV2({ version: 3 }));
    const page = loadEditPage(ctxFor(stateDir, "u_leo"), "H-001", undefined);
    expect(page!.latest).toBe(3);
    expect(page!.rejection).toBeNull();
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
