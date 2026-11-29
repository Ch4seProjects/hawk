import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  fromDraft,
  itemKeyFor,
  keyToName,
  nameToKey,
  toDraft,
  type BlockForm,
  type ItemForm,
  type StageForm,
} from "@/app/components/block-form";
import { lintBlock } from "@/lib/lint";
import { BlockSchema } from "@/lib/schemas";
import { loadPeople } from "@/lib/worker";

// Edit page redesign (2026-11-29): the coordinator edits a block with real form
// fields instead of a raw JSON textarea. `app/components/block-form.ts` turns a
// draft's raw JSON into form fields (`fromDraft`) and back (`toDraft`); the
// result is what `saveEditAction` saves as the next in_review version (R12).

const SEED_DIR = path.resolve(__dirname, "..", "data", "seed");
const H001_V1 = path.join(SEED_DIR, "blocks", "H-001.v1.json");
const H001_V2 = path.join(SEED_DIR, "versions", "H-001.v2.json");
const H002_V1 = path.join(SEED_DIR, "blocks", "H-002.v1.json");

/** When Leo makes the Wednesday edit in the answer key. */
const EDIT_AT = "2026-11-18T09:00:00+08:00";

const ADDED_NOT_COUNTED = "a developer saying it works on their own device";

type Raw = Record<string, unknown>;

/** A fresh copy of a seed file each call, so no test shares a mutable object. */
const readRaw = (file: string): Raw => JSON.parse(fs.readFileSync(file, "utf8")) as Raw;

/** The edit page's starting draft for H-001: v1 as the next version (spec §11 Edit and approve). */
const startingDraft = (): Raw => ({
  ...readRaw(H001_V1),
  version: 2,
  status: "in_review",
  approved_by: null,
  approved_at: null,
  stop_reason: null,
});

const itemOf = (form: BlockForm, key: string): ItemForm => {
  const item = form.items.find((i) => i.key === key);
  if (item === undefined) throw new Error(`no item ${key}`);
  return item;
};

const stageOf = (item: ItemForm, name: string): StageForm => {
  const stage = item.stages.find((s) => s.name === name);
  if (stage === undefined) throw new Error(`no stage ${name} in ${item.key}`);
  return stage;
};

/** `form` with one item replaced by `change(item)`. */
const withItem = (form: BlockForm, key: string, change: (item: ItemForm) => ItemForm): BlockForm => ({
  ...form,
  items: form.items.map((i) => (i.key === key ? change(i) : i)),
});

/** `item` with one stage changed. */
const withStage = (item: ItemForm, uid: string, change: Partial<StageForm>): ItemForm => ({
  ...item,
  stages: item.stages.map((s) => (s.uid === uid ? { ...s, ...change } : s)),
});

/** A stage as the edit page adds one. */
const newStage = (uid: string, name: string): StageForm => ({
  uid,
  name,
  needsLink: false,
  needsLogin: false,
  onlyBy: [],
  keepRequires: true,
  keepAuthorIn: false,
});

/** A new item as the edit page adds one (key "" until saved). */
const newItem = (uid: string, label: string): ItemForm => ({
  uid,
  key: "",
  label,
  stages: [newStage(`${uid}-s0`, "not started"), newStage(`${uid}-s1`, "done")],
  doneAt: "",
});

const itemsOf = (draft: Raw): Record<string, { label: string; values: Record<string, unknown> }> =>
  draft.items as Record<string, { label: string; values: Record<string, unknown> }>;

const doneOf = (draft: Raw): unknown => (draft.done_when as { all: unknown }).all;

/** The seed's Wednesday edit, made through the form: untick T-103, add one "doesn't count" line. */
const wednesdayEdit = (): Raw => {
  const form = fromDraft(startingDraft());
  return toDraft({
    ...form,
    sources: form.sources.filter((id) => id !== "T-103"),
    notCounted: [...form.notCounted, ADDED_NOT_COUNTED],
  });
};

describe("block-form round trip", () => {
  it.each([
    ["H-001 v1", H001_V1],
    ["the Wednesday edit H-001 v2", H001_V2],
    ["the vague draft H-002 v1", H002_V1],
  ])("edit: an unchanged form saves %s exactly as loaded, keys in order", (_name, file) => {
    const raw = readRaw(file);
    const draft = toDraft(fromDraft(raw));
    expect(draft).toEqual(raw);
    expect(JSON.stringify(draft)).toBe(JSON.stringify(raw));
  });

  it("edit: an unchanged form saves the edit page's starting draft exactly as loaded", () => {
    const raw = startingDraft();
    const draft = toDraft(fromDraft(raw));
    expect(draft).toEqual(raw);
    expect(JSON.stringify(draft)).toBe(JSON.stringify(raw));
  });
});

describe("fromDraft", () => {
  it("edit: maps H-001 v1's title and goal", () => {
    const form = fromDraft(readRaw(H001_V1));
    expect(form.title).toBe("Mobile apps test readiness");
    expect(form.goal).toBe(
      "Maya has confirmed in the thread that she can log in and test both the iPhone and Android builds.",
    );
  });

  it("edit: maps H-001 v1's items in order, with key, label and stage names as words", () => {
    const form = fromDraft(readRaw(H001_V1));
    expect(form.items.map((i) => [i.key, i.label])).toEqual([
      ["iphone", "iPhone app"],
      ["android", "Android app"],
    ]);
    for (const item of form.items) {
      expect(item.stages.map((s) => s.name)).toEqual(["in review", "link only", "access ready", "claimed", "confirmed"]);
    }
  });

  it("edit: maps each stage's requires to needsLink/needsLogin and author_in to onlyBy", () => {
    const form = fromDraft(readRaw(H001_V1));
    for (const item of form.items) {
      expect(item.stages.map((s) => [s.name, s.needsLink, s.needsLogin, s.onlyBy])).toEqual([
        ["in review", false, false, []],
        ["link only", true, false, []],
        ["access ready", true, true, []],
        ["claimed", false, false, []],
        ["confirmed", false, false, ["u_maya"]],
      ]);
    }
  });

  it("edit: each item's doneAt is the uid of its confirmed stage", () => {
    const form = fromDraft(readRaw(H001_V1));
    for (const item of form.items) {
      expect(item.doneAt).toBe(stageOf(item, "confirmed").uid);
    }
  });

  it("edit: maps notCounted, sources, peopleWhoCount, visibleTo and alertOn", () => {
    const raw = readRaw(H001_V1);
    const form = fromDraft(raw);
    expect(form.notCounted).toEqual(raw.not_counted);
    expect(form.notCounted).toHaveLength(4);
    expect(form.sources).toEqual(["T-101", "T-102", "T-103"]);
    expect(form.peopleWhoCount).toEqual(["u_maya", "u_raj", "u_kim"]);
    expect(form.visibleTo).toEqual(["u_maya", "u_leo"]);
    expect(form.alertOn).toEqual([
      "value_changed",
      "claim_without_proof",
      "source_blocked",
      "check_missed",
      "done",
      "expired",
    ]);
  });

  it("edit: maps the schedule, stuck days as text and the expiry date", () => {
    const form = fromDraft(readRaw(H001_V1));
    expect(form.days).toEqual([1, 2, 3, 4, 5]);
    expect(form.times).toEqual(["09:00", "13:00", "17:00"]);
    expect(form.stuckAfterDays).toBe("2");
    expect(form.expiresOn).toBe("2026-12-18");
  });

  it("edit: base is the loaded raw object", () => {
    const raw = readRaw(H001_V1);
    expect(fromDraft(raw).base).toEqual(raw);
  });

  it("edit: loaded row uids are position-based (item-0, stage-0-0, …)", () => {
    const form = fromDraft(readRaw(H001_V1));
    expect(form.items.map((i) => i.uid)).toEqual(["item-0", "item-1"]);
    expect(form.items[0]?.stages.map((s) => s.uid)).toEqual([
      "stage-0-0",
      "stage-0-1",
      "stage-0-2",
      "stage-0-3",
      "stage-0-4",
    ]);
    expect(form.items[1]?.stages.map((s) => s.uid)).toEqual([
      "stage-1-0",
      "stage-1-1",
      "stage-1-2",
      "stage-1-3",
      "stage-1-4",
    ]);
  });

  it("edit: two loads of the same draft give the same uids (server and browser agree)", () => {
    const uids = (form: BlockForm) => form.items.map((i) => [i.uid, i.doneAt, ...i.stages.map((s) => s.uid)]);
    expect(uids(fromDraft(readRaw(H001_V1)))).toEqual(uids(fromDraft(readRaw(H001_V1))));
  });

  it.each([
    ["an empty object", {}],
    ["null", null],
    ["a string", "not a block"],
    ["an array", [1, 2]],
  ])("edit: %s loads as empty fields without throwing", (_name, raw) => {
    const form = fromDraft(raw);
    expect(form).toEqual({
      base: {},
      title: "",
      goal: "",
      items: [],
      doneOther: [],
      notCounted: [],
      sources: [],
      peopleWhoCount: [],
      visibleTo: [],
      alertOn: [],
      days: [],
      times: [],
      stuckAfterDays: "",
      expiresOn: "",
    });
  });

  it("edit: fields of the wrong type load as empty fields without throwing", () => {
    const form = fromDraft({
      title: 7,
      goal: ["x"],
      items: ["iphone"],
      done_when: { all: "iphone" },
      not_counted: "none",
      sources: [1, "T-101", null],
      people_who_count: {},
      visible_to: null,
      alert_on: 3,
      check_times: { days: ["Mon", 2], times: "09:00" },
      stuck_after_days: true,
      expires_on: 20261218,
    });
    expect(form.title).toBe("");
    expect(form.goal).toBe("");
    expect(form.items).toEqual([]);
    expect(form.doneOther).toEqual([]);
    expect(form.notCounted).toEqual([]);
    expect(form.sources).toEqual(["T-101"]);
    expect(form.peopleWhoCount).toEqual([]);
    expect(form.visibleTo).toEqual([]);
    expect(form.alertOn).toEqual([]);
    expect(form.days).toEqual([2]);
    expect(form.times).toEqual([]);
    expect(form.stuckAfterDays).toBe("");
    expect(form.expiresOn).toBe("");
  });

  it("edit: an item or stage of the wrong type loads with empty label and no proof", () => {
    const form = fromDraft({ items: { iphone: 5, android: { label: 9, values: { ready: "yes" } } } });
    expect(form.items.map((i) => [i.key, i.label, i.stages.length])).toEqual([
      ["iphone", "", 0],
      ["android", "", 1],
    ]);
    expect(form.items[1]?.stages[0]).toMatchObject({ name: "ready", needsLink: false, needsLogin: false, onlyBy: [] });
  });
});

describe("done rule entries the form can't show as a stage", () => {
  it("edit: H-002's done entry for the untracked item website lands in doneOther", () => {
    const form = fromDraft(readRaw(H002_V1));
    expect(form.doneOther).toEqual([{ item: "website", is: "ready" }]);
    expect(itemOf(form, "apps").doneAt).toBe("");
  });

  it("edit: H-002's untracked done entry is written back", () => {
    const draft = toDraft(fromDraft(readRaw(H002_V1)));
    expect(doneOf(draft)).toEqual([{ item: "website", is: "ready" }]);
  });

  it("edit: H-002 has no expiry and keeps the unknown source as loaded", () => {
    const form = fromDraft(readRaw(H002_V1));
    expect(form.expiresOn).toBe("");
    expect(form.sources).toContain("mobile release");
    const draft = toDraft(form);
    expect("expires_on" in draft).toBe(false);
    expect(draft.sources).toContain("mobile release");
  });

  it("edit: removing H-002's untracked done entry drops it from done_when", () => {
    const form = fromDraft(readRaw(H002_V1));
    const draft = toDraft({ ...form, doneOther: [] });
    expect(doneOf(draft)).toEqual([]);
  });

  it("edit: a done entry naming a stage the item lacks loads as missing:<key> and is written back", () => {
    const raw = readRaw(H001_V1);
    raw.done_when = {
      all: [
        { item: "iphone", is: "shipped" },
        { item: "android", is: "confirmed" },
      ],
    };
    const form = fromDraft(raw);
    expect(itemOf(form, "iphone").doneAt).toBe("missing:shipped");
    expect(form.doneOther).toEqual([]);
    expect(doneOf(toDraft(form))).toEqual([
      { item: "iphone", is: "shipped" },
      { item: "android", is: "confirmed" },
    ]);
  });
});

describe("toDraft", () => {
  it("R12: unticking T-103 and adding one line to the starting draft gives the seed's Wednesday edit", () => {
    expect(wednesdayEdit()).toEqual(readRaw(H001_V2));
    expect(JSON.stringify(wednesdayEdit())).toBe(JSON.stringify(readRaw(H001_V2)));
  });

  it("edit: ticking needs a link writes requires [url]", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "iphone", (item) => withStage(item, stageOf(item, "claimed").uid, { needsLink: true })),
    );
    expect(itemsOf(draft).iphone?.values.claimed).toEqual({ requires: ["url"] });
  });

  it("edit: ticking needs a login as well writes requires [url, login], url first", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "iphone", (item) =>
        withStage(item, stageOf(item, "claimed").uid, { needsLogin: true, needsLink: true }),
      ),
    );
    expect(itemsOf(draft).iphone?.values.claimed).toEqual({ requires: ["url", "login"] });
  });

  it("edit: a stage with no ticks, no onlyBy and no requires key to keep writes {}", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "iphone", (item) => withStage(item, stageOf(item, "in review").uid, { keepRequires: false })),
    );
    expect(itemsOf(draft).iphone?.values.in_review).toEqual({});
  });

  it("edit: onlyBy writes author_in", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "android", (item) =>
        withStage(item, stageOf(item, "claimed").uid, { keepRequires: false, onlyBy: ["u_raj", "u_kim"] }),
      ),
    );
    expect(itemsOf(draft).android?.values.claimed).toEqual({ author_in: ["u_raj", "u_kim"] });
  });

  it("edit: renaming a stage \"Access  Ready \" writes the key access_ready", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "iphone", (item) => {
        const stage = stageOf(item, "access ready");
        return { ...withStage(item, stage.uid, { name: "Access  Ready " }), doneAt: stage.uid };
      }),
    );
    expect(Object.keys(itemsOf(draft).iphone?.values ?? {})).toEqual([
      "in_review",
      "link_only",
      "access_ready",
      "claimed",
      "confirmed",
    ]);
    expect(doneOf(draft)).toEqual([
      { item: "iphone", is: "access_ready" },
      { item: "android", is: "confirmed" },
    ]);
  });

  it("edit: renaming the done stage moves the item's done rule with it", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft(
      withItem(form, "iphone", (item) => withStage(item, stageOf(item, "confirmed").uid, { name: "Tested By Maya" })),
    );
    expect(Object.keys(itemsOf(draft).iphone?.values ?? {})).toEqual([
      "in_review",
      "link_only",
      "access_ready",
      "claimed",
      "tested_by_maya",
    ]);
    expect(itemsOf(draft).iphone?.values.tested_by_maya).toEqual({ author_in: ["u_maya"] });
    expect(doneOf(draft)).toEqual([
      { item: "iphone", is: "tested_by_maya" },
      { item: "android", is: "confirmed" },
    ]);
  });

  it("edit: removing an item drops it from items and done_when", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft({ ...form, items: form.items.filter((i) => i.key !== "android") });
    expect(Object.keys(itemsOf(draft))).toEqual(["iphone"]);
    expect(doneOf(draft)).toEqual([{ item: "iphone", is: "confirmed" }]);
  });

  it("edit: new items get unique keys from their labels (web_app, web_app_2)", () => {
    const form = fromDraft(readRaw(H001_V1));
    const first = newItem("new-item-a", "Web app");
    const second = newItem("new-item-b", "Web App");
    const draft = toDraft({
      ...form,
      items: [...form.items, { ...first, doneAt: "new-item-a-s1" }, second],
    });
    expect(Object.keys(itemsOf(draft))).toEqual(["iphone", "android", "web_app", "web_app_2"]);
    expect(itemsOf(draft).web_app).toEqual({
      label: "Web app",
      values: { not_started: { requires: [] }, done: { requires: [] } },
    });
    expect(itemsOf(draft).web_app_2?.label).toBe("Web App");
    expect(doneOf(draft)).toEqual([
      { item: "iphone", is: "confirmed" },
      { item: "android", is: "confirmed" },
      { item: "web_app", is: "done" },
    ]);
  });

  it("edit: a new item's key does not take an existing item's key", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft({ ...form, items: [...form.items, newItem("new-item-a", "iPhone")] });
    expect(Object.keys(itemsOf(draft))).toEqual(["iphone", "android", "iphone_2"]);
  });

  it("edit: emptying the expiry date removes expires_on", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft({ ...form, expiresOn: "" });
    expect("expires_on" in draft).toBe(false);
  });

  it("edit: a changed expiry date is written in place", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft({ ...form, expiresOn: "2026-12-31" });
    expect(draft.expires_on).toBe("2026-12-31");
    expect(Object.keys(draft)).toEqual(Object.keys(readRaw(H001_V1)));
  });

  it("edit: stuck days \"3\" writes the number 3", () => {
    const form = fromDraft(readRaw(H001_V1));
    expect(toDraft({ ...form, stuckAfterDays: "3" }).stuck_after_days).toBe(3);
  });

  it("edit: stuck days \"abc\" writes the text \"abc\", which the block schema refuses", () => {
    const form = fromDraft(readRaw(H001_V1));
    const draft = toDraft({ ...form, stuckAfterDays: "abc" });
    expect(draft.stuck_after_days).toBe("abc");
    expect(BlockSchema.safeParse(draft).success).toBe(false);
  });

  it("R12: fields the form doesn't own pass through unchanged, and the request is never edited", () => {
    const raw = startingDraft();
    const form = fromDraft(raw);
    const draft = toDraft({
      ...form,
      title: "Changed title",
      goal: "Changed goal.",
      sources: ["T-101"],
      items: form.items.slice(0, 1),
      days: [1],
    });
    for (const key of [
      "id",
      "version",
      "request",
      "requested_by",
      "status",
      "approved_by",
      "approved_at",
      "stop_when",
      "stop_reason",
    ]) {
      expect(draft[key], key).toEqual(raw[key]);
    }
    expect(draft.request).toBe("Tell me when I can test both of our mobile apps.");
    expect(Object.keys(draft)).toEqual(Object.keys(raw));
  });

  it("edit: owned keys the loaded draft lacked are added in block order", () => {
    const draft = toDraft({ ...fromDraft({ id: "H-009", version: 1, request: "r" }), title: "T", expiresOn: "2026-12-18" });
    expect(Object.keys(draft)).toEqual([
      "id",
      "version",
      "request",
      "visible_to",
      "title",
      "goal",
      "not_counted",
      "sources",
      "people_who_count",
      "items",
      "done_when",
      "alert_on",
      "check_times",
      "stuck_after_days",
      "expires_on",
    ]);
  });
});

describe("key helpers", () => {
  it.each([
    [" Access  Ready ", "access_ready"],
    ["Link-only!", "link_only"],
    ["__claimed__", "claimed"],
    ["iPhone 16 app", "iphone_16_app"],
    ["   ", ""],
    ["", ""],
  ])("edit: nameToKey(%j) is %j", (name, key) => {
    expect(nameToKey(name)).toBe(key);
  });

  it("edit: keyToName turns underscores into spaces", () => {
    expect(keyToName("access_ready")).toBe("access ready");
    expect(keyToName("confirmed")).toBe("confirmed");
  });

  it("edit: itemKeyFor makes a key from the label, unique among taken keys", () => {
    expect(itemKeyFor("Web app", [])).toBe("web_app");
    expect(itemKeyFor("Web app", ["web_app"])).toBe("web_app_2");
    expect(itemKeyFor("Web app", ["web_app", "web_app_2"])).toBe("web_app_3");
  });

  it("edit: itemKeyFor on an empty label gives item", () => {
    expect(itemKeyFor("", [])).toBe("item");
    expect(itemKeyFor("  ", ["item"])).toBe("item_2");
  });
});

describe("the saved draft is a valid next version", () => {
  it("R12: the Wednesday edit made through the form passes the block schema", () => {
    const result = BlockSchema.safeParse(wednesdayEdit());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.version).toBe(2);
      expect(result.data.status).toBe("in_review");
      expect(result.data.approved_by).toBeNull();
      expect(result.data.approved_at).toBeNull();
      expect(result.data.stop_reason).toBeNull();
    }
  });

  it("R12: the Wednesday edit made through the form has no lint problems at the edit time", () => {
    const people = loadPeople(SEED_DIR);
    expect(lintBlock(wednesdayEdit(), { now: new Date(EDIT_AT), people })).toEqual([]);
  });
});
