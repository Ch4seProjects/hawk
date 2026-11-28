import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlockSchema, type Block } from "@/lib/schemas";
import { readBlocks, writeBlock } from "@/lib/blocks";
import { resetState, SIM_START } from "@/lib/state";

// Plan milestone 5 batch E, ADR 0033: lib/blocks.ts is the file I/O for
// `<stateDir>/blocks/*.json`. readBlocks lists every .json there, sorted by
// file name, with the BlockSchema parse or null when the file does not parse
// (H-002 is a deliberately invalid draft and must not throw). writeBlock
// validates and writes `blocks/<id>.v<version>.json` only, as 2-space JSON plus
// a newline. Every instant is an explicit +08:00 string (ADR 0009, 0010).

const ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(ROOT, "data", "seed");

const tempDirs: string[] = [];

/** A fresh, empty folder per test, removed in afterEach. */
const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hawk-blocks-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A state folder reset from the real seed: blocks/H-001.v1.json, H-002.v1.json, clock.json, history/. */
const makeResetStateDir = (): string => {
  const stateDir = path.join(makeTempDir(), "state");
  resetState({ seedDir: SEED_DIR, stateDir, start: SIM_START });
  return stateDir;
};

const blockFile = (stateDir: string, name: string): string => path.join(stateDir, "blocks", name);

const bytes = (file: string): string => fs.readFileSync(file).toString("base64");

/** H-001 v1 from the seed, parsed fresh on every call. */
const loadH001 = (): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, "blocks", "H-001.v1.json"), "utf8")));

/** H-001 v1 approved by Maya at Mon 08:00 (the answer key's start event). */
const liveH001 = (): Block => ({
  ...loadH001(),
  status: "live",
  approved_by: "u_maya",
  approved_at: "2026-11-16T08:00:00+08:00",
});

/** `file` may be a name or a path; the name is what is sorted and asserted. */
const names = (entries: Array<{ file: string }>): string[] => entries.map((e) => path.basename(e.file));

// --- readBlocks ------------------------------------------------------------------

describe("lib/blocks readBlocks", () => {
  it("R10: lists both seed blocks in file-name order after a reset", () => {
    const stateDir = makeResetStateDir();
    expect(names(readBlocks(stateDir))).toEqual(["H-001.v1.json", "H-002.v1.json"]);
  });

  it("R10: H-001 parses to the seed block with status in_review and no approver", () => {
    const stateDir = makeResetStateDir();
    const h001 = readBlocks(stateDir).find((e) => path.basename(e.file) === "H-001.v1.json");
    expect(h001?.block).toStrictEqual(loadH001());
    expect(h001?.block?.status).toBe("in_review");
    expect(h001?.block?.approved_by).toBeNull();
  });

  it("R10: H-002 (an invalid draft) is listed with block null and does not throw", () => {
    const stateDir = makeResetStateDir();
    const entries = readBlocks(stateDir);
    const h002 = entries.find((e) => path.basename(e.file) === "H-002.v1.json");
    expect(h002).toBeDefined();
    expect(h002?.block).toBeNull();
  });

  it("R10: a block file that is not valid JSON is listed with block null", () => {
    const stateDir = makeResetStateDir();
    fs.writeFileSync(blockFile(stateDir, "H-003.v1.json"), '{ "id": "H-003", ');
    const entries = readBlocks(stateDir);
    expect(names(entries)).toEqual(["H-001.v1.json", "H-002.v1.json", "H-003.v1.json"]);
    expect(entries[2]?.block).toBeNull();
  });

  it("blocks: ignores files that do not end in .json", () => {
    const stateDir = makeResetStateDir();
    fs.writeFileSync(blockFile(stateDir, "notes.txt"), "not a block");
    fs.writeFileSync(blockFile(stateDir, "H-001.v1.json.bak"), "{}");
    expect(names(readBlocks(stateDir))).toEqual(["H-001.v1.json", "H-002.v1.json"]);
  });

  it("blocks: sorts by file name, not by write order", () => {
    const stateDir = path.join(makeTempDir(), "state");
    fs.mkdirSync(path.join(stateDir, "blocks"), { recursive: true });
    const v2: Block = { ...loadH001(), version: 2 };
    fs.writeFileSync(blockFile(stateDir, "H-001.v2.json"), JSON.stringify(v2));
    fs.writeFileSync(blockFile(stateDir, "H-001.v1.json"), JSON.stringify(loadH001()));
    const entries = readBlocks(stateDir);
    expect(names(entries)).toEqual(["H-001.v1.json", "H-001.v2.json"]);
    expect(entries.map((e) => e.block?.version)).toEqual([1, 2]);
  });

  it("blocks: an empty blocks folder gives an empty list", () => {
    const stateDir = path.join(makeTempDir(), "state");
    fs.mkdirSync(path.join(stateDir, "blocks"), { recursive: true });
    expect(readBlocks(stateDir)).toEqual([]);
  });

  it("blocks: readBlocks changes no file", () => {
    const stateDir = makeResetStateDir();
    const before = [bytes(blockFile(stateDir, "H-001.v1.json")), bytes(blockFile(stateDir, "H-002.v1.json"))];
    readBlocks(stateDir);
    expect([bytes(blockFile(stateDir, "H-001.v1.json")), bytes(blockFile(stateDir, "H-002.v1.json"))]).toEqual(before);
  });
});

// --- writeBlock ------------------------------------------------------------------

describe("lib/blocks writeBlock", () => {
  it("R10: a block written live with approved_by and approved_at is read back live", () => {
    const stateDir = makeResetStateDir();
    writeBlock(stateDir, liveH001());
    const h001 = readBlocks(stateDir).find((e) => path.basename(e.file) === "H-001.v1.json");
    expect(h001?.block).toStrictEqual(liveH001());
    expect(h001?.block?.status).toBe("live");
    expect(h001?.block?.approved_by).toBe("u_maya");
    expect(h001?.block?.approved_at).toBe("2026-11-16T08:00:00+08:00");
  });

  it("R31: a stopped block with stop_reason done is read back stopped", () => {
    const stateDir = makeResetStateDir();
    writeBlock(stateDir, { ...liveH001(), status: "stopped", stop_reason: "done" });
    const h001 = readBlocks(stateDir).find((e) => path.basename(e.file) === "H-001.v1.json");
    expect(h001?.block?.status).toBe("stopped");
    expect(h001?.block?.stop_reason).toBe("done");
  });

  it("blocks: writes 2-space JSON plus a trailing newline to blocks/<id>.v<version>.json", () => {
    const stateDir = makeResetStateDir();
    writeBlock(stateDir, liveH001());
    expect(fs.readFileSync(blockFile(stateDir, "H-001.v1.json"), "utf8")).toBe(
      `${JSON.stringify(liveH001(), null, 2)}\n`,
    );
  });

  it("blocks: changes only H-001.v1.json; H-002, clock.json and the folder listing are untouched", () => {
    const stateDir = makeResetStateDir();
    const h001Before = bytes(blockFile(stateDir, "H-001.v1.json"));
    const h002Before = bytes(blockFile(stateDir, "H-002.v1.json"));
    const clockBefore = bytes(path.join(stateDir, "clock.json"));
    const listingBefore = fs.readdirSync(path.join(stateDir, "blocks")).sort();
    writeBlock(stateDir, liveH001());
    expect(bytes(blockFile(stateDir, "H-001.v1.json"))).not.toBe(h001Before);
    expect(bytes(blockFile(stateDir, "H-002.v1.json"))).toBe(h002Before);
    expect(bytes(path.join(stateDir, "clock.json"))).toBe(clockBefore);
    expect(fs.readdirSync(path.join(stateDir, "blocks")).sort()).toEqual(listingBefore);
    expect(fs.readdirSync(path.join(stateDir, "history"))).toEqual([]);
  });

  it("R13: writing version 2 creates H-001.v2.json and leaves H-001.v1.json byte-identical", () => {
    const stateDir = makeResetStateDir();
    writeBlock(stateDir, liveH001());
    const v1Before = bytes(blockFile(stateDir, "H-001.v1.json"));
    const v2: Block = { ...loadH001(), version: 2, goal: "Maya has confirmed she can log in and test both builds." };
    writeBlock(stateDir, v2);
    expect(bytes(blockFile(stateDir, "H-001.v1.json"))).toBe(v1Before);
    const entries = readBlocks(stateDir);
    expect(names(entries)).toEqual(["H-001.v1.json", "H-001.v2.json", "H-002.v1.json"]);
    expect(entries[1]?.block).toStrictEqual(v2);
  });

  it("blocks: rejects an invalid block (bad status) and writes nothing", () => {
    const stateDir = makeResetStateDir();
    // Guard: a missing export would also throw (TypeError) and pass falsely.
    expect(typeof writeBlock).toBe("function");
    const before = bytes(blockFile(stateDir, "H-001.v1.json"));
    const bad = { ...liveH001(), status: "running" } as unknown as Block;
    expect(() => writeBlock(stateDir, bad)).toThrow();
    expect(bytes(blockFile(stateDir, "H-001.v1.json"))).toBe(before);
  });

  it("blocks: rejects an approved_at in Z time and creates no new file", () => {
    const stateDir = makeResetStateDir();
    expect(typeof writeBlock).toBe("function");
    const bad: Block = { ...liveH001(), version: 3, approved_at: "2026-11-16T00:00:00Z" };
    expect(() => writeBlock(stateDir, bad)).toThrow();
    expect(fs.existsSync(blockFile(stateDir, "H-001.v3.json"))).toBe(false);
  });
});
