import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, type Block } from "@/lib/schemas";
import { lintBlock } from "@/lib/lint";
import { resetState, SIM_START } from "@/lib/state";
import { loadPeople } from "@/lib/worker";

// Plan milestone 6 batch C, decisions 1 and 2 (ADR 0034). The Wednesday edit
// lives at data/seed/versions/H-001.v2.json: v1 with version 2, T-103 dropped
// from sources and one not_counted line appended; everything else as v1. It is
// not a seed block, so resetState never copies it into state.

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");
const V1_PATH = path.join(SEED_DIR, "blocks", "H-001.v1.json");
const V2_PATH = path.join(SEED_DIR, "versions", "H-001.v2.json");

/** When Leo makes the edit in the answer key (Wed 18 Nov, 09:00 Singapore). */
const EDIT_AT = "2026-11-18T09:00:00+08:00";

const ADDED_NOT_COUNTED = "a developer saying it works on their own device";

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));
const loadV1 = (): Block => BlockSchema.parse(readJson(V1_PATH));
const readV2Raw = (): unknown => readJson(V2_PATH);
const loadV2 = (): Block => BlockSchema.parse(readV2Raw());

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Every file under `root` as POSIX relative paths, sorted. */
const listFiles = (root: string): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  walk(root);
  return out.sort();
};

describe("seed: data/seed/versions/H-001.v2.json", () => {
  it("seed: the v2 file exists and parses with BlockSchema", () => {
    expect(fs.existsSync(V2_PATH)).toBe(true);
    expect(BlockSchema.safeParse(readV2Raw()).success).toBe(true);
  });

  it("seed: v2 lints clean at Wed 18 Nov 09:00 with the seed people", () => {
    const reasons = lintBlock(readV2Raw(), { now: new Date(EDIT_AT), people: loadPeople(SEED_DIR) });
    expect(reasons).toEqual([]);
  });

  it("seed: v2 equals v1 except version 2, sources without T-103, and one not_counted line appended", () => {
    const v1 = loadV1();
    expect(readV2Raw()).toStrictEqual({
      ...v1,
      version: 2,
      sources: ["T-101", "T-102"],
      not_counted: [...v1.not_counted, ADDED_NOT_COUNTED],
    });
  });

  it("seed: v2 appends exactly one not_counted line, last, keeping v1's four in order", () => {
    const v1 = loadV1();
    const v2 = loadV2();
    expect(v2.not_counted).toHaveLength(v1.not_counted.length + 1);
    expect(v2.not_counted.slice(0, -1)).toEqual(v1.not_counted);
    expect(v2.not_counted.at(-1)).toBe(ADDED_NOT_COUNTED);
  });

  it("seed: v2 keeps v1's request, items, done_when, alert_on, check_times, stuck_after_days and expires_on", () => {
    const v1 = loadV1();
    const v2 = loadV2();
    expect(v2.request).toBe(v1.request);
    expect(v2.items).toStrictEqual(v1.items);
    expect(v2.done_when).toStrictEqual(v1.done_when);
    expect(v2.alert_on).toStrictEqual(v1.alert_on);
    expect(v2.check_times).toStrictEqual(v1.check_times);
    expect(v2.stuck_after_days).toBe(v1.stuck_after_days);
    expect(v2.expires_on).toBe(v1.expires_on);
  });

  it('seed: v2 has title "Mobile apps test readiness", the same as v1 (plan M8 decision 11)', () => {
    expect((readV2Raw() as Record<string, unknown>).title).toBe("Mobile apps test readiness");
    expect(loadV2().title).toBe(loadV1().title);
  });

  it("seed: v2 is H-001 version 2, in_review, with no approval and no stop reason", () => {
    const v2 = loadV2();
    expect(v2.id).toBe("H-001");
    expect(v2.version).toBe(2);
    expect(v2.status).toBe("in_review");
    expect(v2.approved_by).toBeNull();
    expect(v2.approved_at).toBeNull();
    expect(v2.stop_reason).toBeNull();
  });

  it("seed: resetState does not copy data/seed/versions into state (v2 appears only after the edit)", () => {
    expect(fs.existsSync(V2_PATH)).toBe(true);
    const stateDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hawk-seed-versions-")), "state");
    tempDirs.push(path.dirname(stateDir));

    resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });

    expect(fs.existsSync(path.join(stateDir, "versions"))).toBe(false);
    expect(fs.existsSync(path.join(stateDir, "blocks", "H-001.v2.json"))).toBe(false);
    expect(listFiles(path.join(stateDir, "blocks"))).toEqual(["H-001.v1.json", "H-002.v1.json"]);
  });
});
