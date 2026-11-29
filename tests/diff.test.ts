import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BlockSchema, type Block, type Item } from "@/lib/schemas";
import { diffBlocks, type FieldChange } from "@/lib/diff";

// Plan milestone 8 batch F, step 6 (decision 4; ADR 0035 §4; spec §11 Edit
// and approve). `diffBlocks(older, newer): FieldChange[]` in `lib/diff.ts` is
// a pure field-by-field diff for the review page, with no diff library:
//
//   FieldChange =
//   | { field: string; kind: "changed"; from: unknown; to: unknown }
//   | { field: string; kind: "list"; added: unknown[]; removed: unknown[] }
//
// Pinned here:
// - Lifecycle fields are ignored: version, status, approved_by, approved_at,
//   stop_reason.
// - Array fields give one "list" entry with `added` (in the newer order) and
//   `removed` (in the older order); other fields give "changed".
// - `items` is reported per item, as field `items.<name>`, kind "changed",
//   with the whole item as `from` / `to`; an added item has `from: null`,
//   a removed one `to: null`.
// - Entries follow BlockSchema's field order (items in the older block's key
//   order, then items new in the newer block).
// No time is read; no AI is involved.

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");

const readBlock = (...parts: string[]): Block =>
  BlockSchema.parse(JSON.parse(fs.readFileSync(path.join(SEED_DIR, ...parts), "utf8")));

const v1 = (): Block => readBlock("blocks", "H-001.v1.json");
const v2 = (): Block => readBlock("versions", "H-001.v2.json");

const NEW_NOT_COUNTED = "a developer saying it works on their own device";

const tabletItem = (): Item => ({ label: "Tablet app", values: { in_review: { requires: [] } } });

describe("diffBlocks", () => {
  it("diff: H-001 v1 vs v2 lists only not_counted (one line added) and sources (T-103 removed)", () => {
    const expected: FieldChange[] = [
      { field: "not_counted", kind: "list", added: [NEW_NOT_COUNTED], removed: [] },
      { field: "sources", kind: "list", added: [], removed: ["T-103"] },
    ];
    expect(diffBlocks(v1(), v2())).toEqual(expected);
  });

  it("diff: ignores lifecycle fields (live, approved v1 vs the in_review v2 file)", () => {
    const live: Block = {
      ...v1(),
      status: "live",
      approved_by: "u_maya",
      approved_at: "2026-11-16T08:00:00+08:00",
    };
    expect(diffBlocks(live, v2()).map((c) => c.field)).toEqual(["not_counted", "sources"]);
  });

  it("diff: a change only to version, status, approval or stop_reason gives []", () => {
    const older = v1();
    const newer: Block = {
      ...older,
      version: 2,
      status: "stopped",
      approved_by: "u_maya",
      approved_at: "2026-11-18T13:00:00+08:00",
      stop_reason: "superseded",
    };
    expect(diffBlocks(older, newer)).toEqual([]);
  });

  it("diff: identical blocks give []", () => {
    expect(diffBlocks(v1(), v1())).toEqual([]);
  });

  it("diff: a changed goal is a changed entry with from and to", () => {
    const older = v1();
    const newer: Block = { ...older, goal: "Maya can test both apps." };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "goal", kind: "changed", from: older.goal, to: "Maya can test both apps." },
    ]);
  });

  it("diff: a changed title is a changed entry with from and to", () => {
    const older = v1();
    const newer: Block = { ...older, title: "Apps ready to test" };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "title", kind: "changed", from: "Mobile apps test readiness", to: "Apps ready to test" },
    ]);
  });

  it("diff: entries follow BlockSchema field order (title before goal before not_counted before sources)", () => {
    const older = v1();
    const newer: Block = {
      ...v2(),
      goal: "Maya can test both apps.",
      title: "Apps ready to test",
    };
    expect(diffBlocks(older, newer).map((c) => c.field)).toEqual(["title", "goal", "not_counted", "sources"]);
  });

  it("diff: list entries keep the newer order for added and the older order for removed", () => {
    const older: Block = { ...v1(), people_who_count: ["u_maya", "u_raj", "u_kim"] };
    const newer: Block = { ...older, people_who_count: ["u_maya", "u_zed", "u_amy"] };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "people_who_count", kind: "list", added: ["u_zed", "u_amy"], removed: ["u_raj", "u_kim"] },
    ]);
  });

  it("diff: a changed item is reported per item as items.<name>, with the whole item before and after", () => {
    const older = v1();
    const iphone = older.items.iphone!;
    const changedIphone: Item = { ...iphone, label: "iOS app" };
    const newer: Block = { ...older, items: { ...older.items, iphone: changedIphone } };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "items.iphone", kind: "changed", from: iphone, to: changedIphone },
    ]);
  });

  it("diff: a proof-rule change inside one item names only that item", () => {
    const older = v1();
    const android = older.items.android!;
    const changedAndroid: Item = {
      ...android,
      values: { ...android.values, confirmed: { author_in: ["u_maya", "u_raj"] } },
    };
    const newer: Block = { ...older, items: { ...older.items, android: changedAndroid } };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "items.android", kind: "changed", from: android, to: changedAndroid },
    ]);
  });

  it("diff: an added item has from null and a removed item has to null, older key order first", () => {
    const older = v1();
    const { android, iphone } = older.items;
    const newer: Block = { ...older, items: { iphone: iphone!, tablet: tabletItem() } };
    expect(diffBlocks(older, newer)).toEqual([
      { field: "items.android", kind: "changed", from: android, to: null },
      { field: "items.tablet", kind: "changed", from: null, to: tabletItem() },
    ]);
  });

  // R39 (user-approved 2026-11-29): `rejection` is a lifecycle field like
  // status and approval, so the review page never lists it as a change.
  it("R39: two blocks that differ only in rejection give no changes", () => {
    // Guard: the field must exist on the schema, or this test proves nothing.
    expect(Object.keys(BlockSchema.shape)).toContain("rejection");
    const older = v1();
    const newer = {
      ...older,
      status: "draft",
      rejection: { by: "u_maya", at: "2026-11-18T10:30:00+08:00", reason: "Please keep T-103." },
    } as Block;
    expect(diffBlocks(older, newer)).toEqual([]);
    expect(diffBlocks(newer, older)).toEqual([]);
  });

  it("R39: a rejected v2 against live v1 still lists only the real field changes", () => {
    const live: Block = { ...v1(), status: "live", approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00" };
    const rejected = {
      ...v2(),
      status: "draft",
      rejection: { by: "u_maya", at: "2026-11-18T10:30:00+08:00", reason: "Please keep T-103." },
    } as Block;
    expect(diffBlocks(live, rejected).map((c) => c.field)).toEqual(["not_counted", "sources"]);
  });

  it("diff: does not change either block", () => {
    const older = v1();
    const newer = v2();
    const before = JSON.stringify([older, newer]);
    diffBlocks(older, newer);
    expect(JSON.stringify([older, newer])).toBe(before);
  });
});
