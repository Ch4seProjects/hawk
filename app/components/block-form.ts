// The edit page's form state and its two conversions (spec §11 Edit and
// approve): a draft's raw JSON → the fields a non-technical coordinator edits,
// and those fields → the draft JSON that `saveEditAction` saves (R12). Pure.
// Fields the form doesn't own (id, version, request, status, approval, stop
// fields) are carried through untouched, and the draft keeps its key order, so
// an unchanged form saves the same JSON it was loaded from.

/** One stage of an item, e.g. "access ready", and the proof it needs. */
export type StageForm = {
  /** Stable React key for the row. */
  uid: string;
  /** The stage as words; saved as its key ("access ready" → `access_ready`). */
  name: string;
  needsLink: boolean;
  needsLogin: boolean;
  /** Person ids; empty means anyone whose messages count. */
  onlyBy: string[];
  /** The draft had a `requires` / `author_in` key here, so keep writing it even when empty. */
  keepRequires: boolean;
  keepAuthorIn: boolean;
};

/** One tracked item, e.g. "iPhone app", with its stages in order. */
export type ItemForm = {
  uid: string;
  /** The item's key in the draft (`iphone`); "" for a new item, which gets one from its label on save. */
  key: string;
  label: string;
  stages: StageForm[];
  /**
   * The stage that counts as done for this item: a stage's `uid`; "" when the item is
   * not part of the done rule; `missing:<key>` when the draft names a stage the item
   * doesn't have (kept so lint can report it).
   */
  doneAt: string;
};

export type BlockForm = {
  /** The loaded draft: every key in its order, for the fields the form doesn't own. */
  base: Record<string, unknown>;
  title: string;
  goal: string;
  items: ItemForm[];
  /** Done-rule entries naming an item the block doesn't track; kept (lint reports them) until removed. */
  doneOther: { item: string; is: string }[];
  notCounted: string[];
  sources: string[];
  peopleWhoCount: string[];
  visibleTo: string[];
  alertOn: string[];
  days: number[];
  times: string[];
  /** Kept as typed; saved as a number when it is a whole number. */
  stuckAfterDays: string;
  /** `YYYY-MM-DD`; empty leaves `expires_on` out (lint then asks for it). */
  expiresOn: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A stage or item key as words: `access_ready` → "access ready". */
export const keyToName = (key: string): string => key.replaceAll("_", " ");

/** Words as a key: " Access  Ready " → `access_ready`; "" stays "". */
export const nameToKey = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

let counter = 0;
/**
 * A fresh row key for a row the coordinator adds (not saved). Loaded rows get
 * position-based keys in `fromDraft` instead, so the server render and the
 * browser agree (the done-stage select uses them as option values).
 */
export const newUid = (prefix: string): string => `new-${prefix}-${++counter}`;

function stageFrom(uid: string, key: string, rule: unknown): StageForm {
  const r = isObject(rule) ? rule : {};
  const requires = strings(r.requires);
  return {
    uid,
    name: keyToName(key),
    needsLink: requires.includes("url"),
    needsLogin: requires.includes("login"),
    onlyBy: strings(r.author_in),
    keepRequires: "requires" in r,
    keepAuthorIn: "author_in" in r,
  };
}

/** The draft's raw JSON as form fields; anything missing or the wrong type starts empty. */
export function fromDraft(raw: unknown): BlockForm {
  const base = isObject(raw) ? raw : {};
  const doneWhen = isObject(base.done_when) && Array.isArray(base.done_when.all) ? base.done_when.all : [];
  const doneAt = new Map<string, string>();
  for (const entry of doneWhen) {
    if (isObject(entry) && typeof entry.item === "string" && typeof entry.is === "string") doneAt.set(entry.item, entry.is);
  }
  const items = isObject(base.items)
    ? Object.entries(base.items).map(([key, item], itemIndex): ItemForm => {
        const i = isObject(item) ? item : {};
        const values = isObject(i.values) ? i.values : {};
        const stageKeys = Object.keys(values);
        const stages = Object.entries(values).map(([stage, rule], s) => stageFrom(`stage-${itemIndex}-${s}`, stage, rule));
        const done = doneAt.get(key);
        const at = done === undefined ? -1 : stageKeys.indexOf(done);
        return {
          uid: `item-${itemIndex}`,
          key,
          label: text(i.label),
          stages,
          doneAt: done === undefined ? "" : at === -1 ? `missing:${done}` : (stages[at]?.uid ?? ""),
        };
      })
    : [];
  const itemKeys = new Set(items.map((item) => item.key));
  const doneOther = [...doneAt].filter(([item]) => !itemKeys.has(item)).map(([item, is]) => ({ item, is }));
  const checkTimes = isObject(base.check_times) ? base.check_times : {};
  const stuck = base.stuck_after_days;
  return {
    base,
    title: text(base.title),
    goal: text(base.goal),
    items,
    doneOther,
    notCounted: strings(base.not_counted),
    sources: strings(base.sources),
    peopleWhoCount: strings(base.people_who_count),
    visibleTo: strings(base.visible_to),
    alertOn: strings(base.alert_on),
    days: Array.isArray(checkTimes.days) ? checkTimes.days.filter((d): d is number => typeof d === "number") : [],
    times: strings(checkTimes.times),
    stuckAfterDays: typeof stuck === "number" ? String(stuck) : text(stuck),
    expiresOn: text(base.expires_on),
  };
}

/** A new item's key from its label, made unique among `taken` (`web_app`, `web_app_2`, …). */
export function itemKeyFor(label: string, taken: string[]): string {
  const stem = nameToKey(label) || "item";
  let key = stem;
  for (let n = 2; taken.includes(key); n++) key = `${stem}_${n}`;
  return key;
}

function ruleOf(stage: StageForm): Record<string, unknown> {
  const requires = [...(stage.needsLink ? ["url"] : []), ...(stage.needsLogin ? ["login"] : [])];
  const rule: Record<string, unknown> = {};
  if (stage.keepRequires || requires.length > 0) rule.requires = requires;
  if (stage.keepAuthorIn || stage.onlyBy.length > 0) rule.author_in = [...stage.onlyBy];
  return rule;
}

/** Each item's key: its own, or for a new item one made from its label, unique in the block. */
function itemKeys(items: ItemForm[]): string[] {
  const taken = items.map((item) => item.key).filter((key) => key !== "");
  return items.map((item) => {
    if (item.key !== "") return item.key;
    const key = itemKeyFor(item.label, taken);
    taken.push(key);
    return key;
  });
}

/** The done stage's key for an item, or undefined when the item is not in the done rule. */
function doneKey(item: ItemForm): string | undefined {
  if (item.doneAt === "") return undefined;
  if (item.doneAt.startsWith("missing:")) return item.doneAt.slice("missing:".length);
  const stage = item.stages.find((s) => s.uid === item.doneAt);
  return stage === undefined ? undefined : nameToKey(stage.name);
}

/** The fields the form owns, as draft JSON values (the other keys come from `base`). */
function ownedFields(form: BlockForm): Record<string, unknown> {
  const keys = itemKeys(form.items);
  const items: Record<string, unknown> = {};
  const done: { item: string; is: string }[] = [];
  form.items.forEach((item, index) => {
    const key = keys[index] ?? "";
    const values: Record<string, unknown> = {};
    for (const stage of item.stages) values[nameToKey(stage.name)] = ruleOf(stage);
    items[key] = { label: item.label, values };
    const is = doneKey(item);
    if (is !== undefined) done.push({ item: key, is });
  });
  const stuck = form.stuckAfterDays.trim();
  const fields: Record<string, unknown> = {
    visible_to: [...form.visibleTo],
    title: form.title,
    goal: form.goal,
    not_counted: [...form.notCounted],
    sources: [...form.sources],
    people_who_count: [...form.peopleWhoCount],
    items,
    done_when: { all: [...done, ...form.doneOther.map((entry) => ({ ...entry }))] },
    alert_on: [...form.alertOn],
    check_times: { days: [...form.days], times: [...form.times] },
    stuck_after_days: /^\d+$/.test(stuck) ? Number(stuck) : stuck,
  };
  if (form.expiresOn !== "") fields.expires_on = form.expiresOn;
  return fields;
}

/** The order a draft's keys take when the loaded draft didn't have them (spec §7). */
const BLOCK_ORDER = [
  "id",
  "version",
  "request",
  "requested_by",
  "status",
  "approved_by",
  "approved_at",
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
  "stop_when",
  "expires_on",
  "stop_reason",
];

/**
 * The form as the draft to save: the loaded draft's keys in their order with
 * the form's values in place, then any owned key it lacked, in block order.
 * An emptied expiry date drops `expires_on`.
 */
export function toDraft(form: BlockForm): Record<string, unknown> {
  const owned = ownedFields(form);
  const draft: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(form.base)) {
    if (key === "expires_on" && !("expires_on" in owned)) continue;
    draft[key] = key in owned ? owned[key] : value;
  }
  for (const key of BLOCK_ORDER) {
    if (key in owned && !(key in draft)) draft[key] = owned[key];
  }
  return draft;
}
