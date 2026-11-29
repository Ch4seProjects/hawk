import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readBlocks } from "@/lib/blocks";
import { resetState, SIM_START } from "@/lib/state";
import { approveVersion } from "@/lib/versions";
import { loadPeople } from "@/lib/worker";
import { POST as stepPOST } from "@/app/api/dev/step/route";
import { POST as resetPOST } from "@/app/api/dev/reset/route";

// Plan milestone 8 batch C, step 3 (spec §10 API, §6 HAWK_DEMO; ADR 0035).
// `POST /api/dev/step { action: "run" | "skip" | "until", until? }` and
// `POST /api/dev/reset` are thin Route Handlers over `lib/dev.ts`, 404 unless
// `HAWK_DEMO` is exactly "true". Pinned here: the handlers read, at request
// time, `HAWK_STATE_DIR` (default `data/state`) and `HAWK_SEED_DIR` (default
// `data/seed`), both resolved from the working directory; the reader comes
// from `selectReader(process.env, loadFixtures("fixtures/readings.json"))`;
// the viewer from the request's `hawk_viewer` cookie through `viewerFrom`
// (missing → Maya). A bad body is 400, a refused step ("no live block") is
// 409 `{ error }`, success is 200 with the step JSON `{ now, ran, newAlerts }`.
// The AI is always the mock; every instant is an explicit +08:00 string.

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");

const MON_08 = "2026-11-16T08:00:00+08:00";
const MON_09 = "2026-11-16T09:00:00+08:00";
const MON_0930 = "2026-11-16T09:30:00+08:00";
const MON_13 = "2026-11-16T13:00:00+08:00";

const tempDirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- Factories ---------------------------------------------------------------

const resetOnly = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-dev-api-"));
  tempDirs.push(dir);
  const stateDir = path.join(dir, "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

/** A fresh reset plus Maya's v1 approval at Mon 08:00. */
const approvedV1 = (): string => {
  const stateDir = resetOnly();
  approveVersion(stateDir, { blockId: "H-001", version: 1, by: "u_maya", people: loadPeople(SEED_DIR), now: new Date(MON_08) });
  return stateDir;
};

/**
 * Points the handlers at `stateDir` with mock AI and sets HAWK_DEMO to `demo`
 * exactly. `undefined` really unsets it: vitest's `stubEnv(name, undefined)`
 * deletes the key (restored by `unstubAllEnvs`). No default parameter, since a
 * default would turn an explicit `undefined` into a value.
 */
const envWithDemo = (stateDir: string, demo: string | undefined) => {
  vi.stubEnv("HAWK_STATE_DIR", stateDir);
  vi.stubEnv("HAWK_SEED_DIR", SEED_DIR);
  vi.stubEnv("HAWK_AI", "mock");
  vi.stubEnv("HAWK_DEMO", demo);
};

/** Demo mode on: HAWK_DEMO=true. */
const env = (stateDir: string) => envWithDemo(stateDir, "true");

const post = (url: string, body?: string, headers: Record<string, string> = {}): Request =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body }),
  });

const stepRequest = (body: unknown, headers?: Record<string, string>): Request =>
  post("http://localhost:3000/api/dev/step", JSON.stringify(body), headers);

const resetRequest = (): Request => post("http://localhost:3000/api/dev/reset");

const clockNow = (stateDir: string): string =>
  (JSON.parse(fs.readFileSync(path.join(stateDir, "clock.json"), "utf8")) as { now: string }).now;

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

type StepJson = {
  now: string;
  ran: Array<{ block_id: string; read: string[] }>;
  newAlerts: Array<{ at: string; blockId: string; type: string; text: string }>;
};

// --- Demo-only ----------------------------------------------------------------

describe("app/api/dev: demo only", () => {
  it.each([
    ["unset", undefined],
    ["false", "false"],
    ["TRUE", "TRUE"],
    ["1", "1"],
  ])("dev: POST /api/dev/step is 404 and changes nothing when HAWK_DEMO is %s", async (_label, demo) => {
    const stateDir = approvedV1();
    envWithDemo(stateDir, demo);
    expect(process.env.HAWK_DEMO).toBe(demo);
    const before = snapshot(stateDir);

    const response = await stepPOST(stepRequest({ action: "run" }));

    expect(response.status).toBe(404);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it.each([
    ["unset", undefined],
    ["false", "false"],
  ])("dev: POST /api/dev/reset is 404 and changes nothing when HAWK_DEMO is %s", async (_label, demo) => {
    const stateDir = approvedV1();
    envWithDemo(stateDir, demo);
    expect(process.env.HAWK_DEMO).toBe(demo);
    const before = snapshot(stateDir);

    const response = await resetPOST(resetRequest());

    expect(response.status).toBe(404);
    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- POST /api/dev/step -------------------------------------------------------

describe("app/api/dev/step POST", () => {
  it("dev: { action: 'run' } returns 200 and the step JSON, and moves the clock in HAWK_STATE_DIR", async () => {
    const stateDir = approvedV1();
    env(stateDir);

    const response = await stepPOST(stepRequest({ action: "run" }));

    expect(response.status).toBe(200);
    const body = (await response.json()) as StepJson;
    expect(body.now).toBe(MON_09);
    expect(body.ran[0]?.block_id).toBe("H-001");
    expect(body.ran[0]?.read).toContain("M01");
    expect(body.newAlerts.map((a) => a.type)).toEqual(["source_blocked"]);
    expect(clockNow(stateDir)).toBe(MON_09);
  });

  it("R38: with no hawk_viewer cookie the step returns the alerts Maya may see", async () => {
    const stateDir = approvedV1();
    env(stateDir);

    const response = await stepPOST(stepRequest({ action: "run" }));

    const body = (await response.json()) as StepJson;
    expect(body.newAlerts).toEqual([
      {
        at: MON_09,
        blockId: "H-001",
        type: "source_blocked",
        text: "Source T-103 is blocked: Hawk is forbidden to read it (forbidden). Block v1.",
      },
    ]);
  });

  it("dev: { action: 'skip' } returns 200, moves the clock to the next slot + 30 min and runs nothing", async () => {
    const stateDir = approvedV1();
    env(stateDir);

    const response = await stepPOST(stepRequest({ action: "skip" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ now: MON_0930, ran: [], newAlerts: [] });
    expect(clockNow(stateDir)).toBe(MON_0930);
  });

  it("dev: { action: 'until', until } returns 200 and runs every slot up to and including it", async () => {
    const stateDir = approvedV1();
    env(stateDir);

    const response = await stepPOST(stepRequest({ action: "until", until: MON_13 }));

    expect(response.status).toBe(200);
    const body = (await response.json()) as StepJson;
    expect(body.now).toBe(MON_13);
    expect(body.ran).toHaveLength(2);
    expect(clockNow(stateDir)).toBe(MON_13);
  });

  it.each([
    ["an unknown action", { action: "jump" }],
    ["no action", {}],
    ["'until' without until", { action: "until" }],
    ["'until' with a timestamp that is not +08:00", { action: "until", until: "2026-11-16T05:00:00Z" }],
    ["'until' with garbage", { action: "until", until: "next tuesday" }],
  ])("dev: %s returns 400 and changes nothing", async (_label, body) => {
    const stateDir = approvedV1();
    env(stateDir);
    const before = snapshot(stateDir);

    const response = await stepPOST(stepRequest(body));

    expect(response.status).toBe(400);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("dev: a body that is not JSON returns 400 and changes nothing", async () => {
    const stateDir = approvedV1();
    env(stateDir);
    const before = snapshot(stateDir);

    const response = await stepPOST(post("http://localhost:3000/api/dev/step", "{not json"));

    expect(response.status).toBe(400);
    expect(snapshot(stateDir)).toEqual(before);
  });

  it("dev: a refused step (no live block) returns 409 with the error message and changes nothing", async () => {
    const stateDir = resetOnly();
    env(stateDir);
    const before = snapshot(stateDir);

    const response = await stepPOST(stepRequest({ action: "run" }));

    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: string };
    expect(body.error).toMatch(/no live block/i);
    expect(snapshot(stateDir)).toEqual(before);
  });
});

// --- POST /api/dev/reset ------------------------------------------------------

describe("app/api/dev/reset POST", () => {
  it("dev: returns 200 with the reset step JSON and restores HAWK_STATE_DIR from the seed", async () => {
    const stateDir = approvedV1();
    env(stateDir);
    await stepPOST(stepRequest({ action: "run" }));

    const response = await resetPOST(resetRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ now: SIM_START, ran: [], newAlerts: [] });
    expect(clockNow(stateDir)).toBe(SIM_START);
    expect(readBlocks(stateDir).find((e) => e.file === "H-001.v1.json")?.block?.status).toBe("in_review");
    expect(fs.readdirSync(path.join(stateDir, "history"))).toEqual([]);
  });
});
