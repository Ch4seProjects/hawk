import { AlertTypeSchema, IsoDate, type Person } from "@/lib/schemas";
import { sgtDate } from "@/lib/sgt";

/**
 * Lint for a block's raw JSON (spec §8 R1–R9, ADR 0023, 0026). Pure: no file or
 * clock reads; the caller passes `now` and `people` in (ADR 0009). Never throws.
 */

export type LintRule = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8";

/** One problem with a block (R9): `field` is a dotted path, `message` plain English. */
export type LintReason = { rule: LintRule; field: string; message: string };

export interface LintContext {
  now: Date;
  people: Person[];
}

type Obj = Record<string, unknown>;

/** Top-level fields that passed R1; rules that depend on a field run only if it is here. */
type ValidFields = ReadonlySet<string>;

/** R2–R8 each add one of these; each reads only fields in `valid`. */
type RuleCheck = (block: Obj, valid: ValidFields, ctx: LintContext) => LintReason[];

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

const isNonEmptyString = (value: unknown): boolean => isString(value) && value.trim() !== "";

const isPositiveInteger = (value: unknown): boolean =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/** `done_when` shape (ADR 0011, 0026): a non-empty `all` list of `{ item, is }` string pairs. */
const isDoneWhen = (value: unknown): boolean =>
  isObject(value) &&
  Array.isArray(value.all) &&
  value.all.length > 0 &&
  value.all.every((entry) => isObject(entry) && isString(entry.item) && isString(entry.is));

/** How a value is named in a message: exactly as JSON, so stray spaces show (`"T-101 "`). */
const show = (value: unknown): string => JSON.stringify(value) ?? String(value);

/** R1: the required fields and their basic types, in block order (spec §7; also the R9 order). */
const REQUIRED: ReadonlyArray<{ field: string; ok: (value: unknown) => boolean; problem: string }> = [
  { field: "id", ok: isNonEmptyString, problem: "is missing, empty or not text" },
  { field: "version", ok: isPositiveInteger, problem: "is missing or not a positive whole number" },
  { field: "request", ok: isNonEmptyString, problem: "is missing, empty or not text" },
  { field: "goal", ok: isNonEmptyString, problem: "is missing, empty or not text" },
  { field: "sources", ok: Array.isArray, problem: "is missing or not a list" },
  { field: "people_who_count", ok: Array.isArray, problem: "is missing or not a list" },
  { field: "items", ok: isObject, problem: "is missing or not an object" },
  {
    field: "done_when",
    ok: isDoneWhen,
    problem: "is missing or not an object with a non-empty `all` list of `{ item, is }` pairs",
  },
  { field: "alert_on", ok: Array.isArray, problem: "is missing or not a list" },
  { field: "check_times", ok: isObject, problem: "is missing or not an object" },
  { field: "expires_on", ok: isString, problem: "is missing or not text" },
];

const FIELD_ORDER: readonly string[] = REQUIRED.map((r) => r.field);

function checkRequired(block: Obj): { reasons: LintReason[]; valid: ValidFields } {
  const reasons: LintReason[] = [];
  const valid = new Set<string>();
  for (const { field, ok, problem } of REQUIRED) {
    if (ok(block[field])) valid.add(field);
    else reasons.push({ rule: "R1", field, message: `\`${field}\` ${problem}.` });
  }
  return { reasons, valid };
}

/**
 * R2: `expires_on` is required, a real `YYYY-MM-DD` date, and today or later in Singapore;
 * the block runs through the end of that day (ADR 0027). A missing `expires_on` is R1 and R2;
 * a present one of the wrong type is R1 only (ADR 0026).
 */
const checkExpiry: RuleCheck = (block, valid, ctx) => {
  const field = "expires_on";
  const value = block[field];
  if (value === undefined) {
    return [{ rule: "R2", field, message: "Set an expiry date (`expires_on`), as YYYY-MM-DD." }];
  }
  if (!valid.has(field) || !isString(value)) return [];
  if (!IsoDate.safeParse(value).success) {
    return [{ rule: "R2", field, message: `Expiry date ${show(value)} is not a real date in YYYY-MM-DD form.` }];
  }
  const today = sgtDate(ctx.now);
  if (value < today) {
    return [
      {
        rule: "R2",
        field,
        message: `Expiry date ${value} has passed (today in Singapore is ${today}); pick today or a later date.`,
      },
    ];
  }
  return [];
};

const THREAD_ID = /^T-\d+$/;
const MIN_SOURCES = 1;
const MAX_SOURCES = 3;

/** R3: 1–3 sources, each an exact thread ID; format only, existence is the reader's job (ADR 0027). */
const checkSources: RuleCheck = (block, valid) => {
  const sources = block.sources;
  if (!valid.has("sources") || !Array.isArray(sources)) return [];
  const reasons: LintReason[] = [];
  if (sources.length < MIN_SOURCES || sources.length > MAX_SOURCES) {
    reasons.push({
      rule: "R3",
      field: "sources",
      message: `\`sources\` lists ${sources.length} threads; ${MIN_SOURCES}–${MAX_SOURCES} are allowed.`,
    });
  }
  sources.forEach((entry: unknown, index) => {
    if (isString(entry) && THREAD_ID.test(entry)) return;
    reasons.push({
      rule: "R3",
      field: `sources.${index}`,
      message: `Source ${show(entry)} is not a thread ID; use an exact ID such as T-101, not a search term.`,
    });
  });
  return reasons;
};

const VAGUE_PHRASES = /\b(keep an eye|monitor|track|status of|follow up|asap|soon)/gi;
const MAX_GOAL_WORDS = 30;
/**
 * A sentence end with more text after it, so the goal is more than one sentence (ADR 0027).
 * A run of end marks ("...", "?!", "!!") counts as one end mark; only non-space,
 * non-end-mark text after the run counts as a second sentence.
 */
const SENTENCE_BREAK = /[.!?]+\s*[^.!?\s]/;

/** R4: the goal is one sentence, at most 30 words, with no vague phrase; each a separate reason. */
const checkGoal: RuleCheck = (block, valid) => {
  const goal = block.goal;
  if (!valid.has("goal") || !isString(goal)) return [];
  const reasons: LintReason[] = [];
  const phrases = [...new Set(Array.from(goal.matchAll(VAGUE_PHRASES), (m) => m[0].toLowerCase()))];
  if (phrases.length > 0) {
    const list = phrases.map((p) => `"${p}"`).join(", ");
    reasons.push({
      rule: "R4",
      field: "goal",
      message: `The goal uses vague wording (${list}); say exactly what must be true instead.`,
    });
  }
  const wordCount = goal.trim().split(/\s+/).length;
  if (wordCount > MAX_GOAL_WORDS) {
    reasons.push({
      rule: "R4",
      field: "goal",
      message: `The goal is ${wordCount} words long; keep it to ${MAX_GOAL_WORDS} words or fewer.`,
    });
  }
  if (SENTENCE_BREAK.test(goal)) {
    reasons.push({ rule: "R4", field: "goal", message: "The goal is more than one sentence; write it as one." });
  }
  return reasons;
};

/** A list of names for a message: `"a", "b"`. */
const showAll = (values: readonly unknown[]): string => values.map(show).join(", ");

/** `values` of an item whose shape R6 and R7 can read; `undefined` when R5 reports the shape. */
const valuesOf = (item: unknown): Obj | undefined =>
  isObject(item) && isObject(item.values) ? item.values : undefined;

const MIN_VALUES = 2;
const PROOF_RULE_KEYS: readonly string[] = ["requires", "author_in"];
/** Proof signals a value may require (ADR 0018). */
const PROOF_SIGNALS: readonly string[] = ["url", "login"];

/** What is wrong with one proof rule (ADR 0019, 0027); empty when it is valid. `{}` is valid. */
function proofRuleProblems(rule: unknown): string[] {
  if (!isObject(rule)) return ["is not an object"];
  const problems: string[] = [];
  const unknownKeys = Object.keys(rule).filter((key) => !PROOF_RULE_KEYS.includes(key));
  if (unknownKeys.length > 0) {
    problems.push(`has unknown key ${showAll(unknownKeys)}; only "requires" and "author_in" are allowed`);
  }
  if (Object.hasOwn(rule, "requires")) {
    const requires = rule.requires;
    if (!Array.isArray(requires)) {
      problems.push("has `requires` that is not a list");
    } else {
      const bad = requires.filter((entry: unknown) => !isString(entry) || !PROOF_SIGNALS.includes(entry));
      if (bad.length > 0) problems.push(`requires ${showAll(bad)}; only "url" and "login" are allowed`);
    }
  }
  if (Object.hasOwn(rule, "author_in") && !(Array.isArray(rule.author_in) && rule.author_in.length > 0)) {
    problems.push("has `author_in` that is not a non-empty list of people");
  }
  return problems;
}

/** R5 for one item: its shape, at least two values, and each value's proof rule. */
function itemReasons(name: string, item: unknown): LintReason[] {
  const field = `items.${name}`;
  if (!isObject(item)) {
    return [{ rule: "R5", field, message: `Item ${show(name)} is not an object with a \`label\` and \`values\`.` }];
  }
  const reasons: LintReason[] = [];
  if (!isNonEmptyString(item.label)) {
    reasons.push({ rule: "R5", field: `${field}.label`, message: `Item ${show(name)} needs a non-empty \`label\`.` });
  }
  const values = item.values;
  if (!isObject(values)) {
    reasons.push({
      rule: "R5",
      field: `${field}.values`,
      message: `Item ${show(name)} has \`values\` missing or not an object of value names.`,
    });
    return reasons;
  }
  const valueNames = Object.keys(values);
  if (valueNames.length < MIN_VALUES) {
    reasons.push({
      rule: "R5",
      field: `${field}.values`,
      message: `Item ${show(name)} has ${valueNames.length} value(s) (${showAll(valueNames)}); define at least ${MIN_VALUES}.`,
    });
  }
  for (const value of valueNames) {
    const problems = proofRuleProblems(values[value]);
    if (problems.length === 0) continue;
    reasons.push({
      rule: "R5",
      field: `${field}.values.${value}`,
      message: `The proof rule for ${show(name)} value ${show(value)} ${problems.join("; ")}.`,
    });
  }
  return reasons;
}

/** R5: at least one item; each item well formed with ≥ 2 values and valid proof rules. */
const checkItems: RuleCheck = (block, valid) => {
  const items = block.items;
  if (!valid.has("items") || !isObject(items)) return [];
  const names = Object.keys(items);
  if (names.length === 0) {
    return [{ rule: "R5", field: "items", message: "`items` is empty; define at least one item to watch." }];
  }
  return names.flatMap((name) => itemReasons(name, items[name]));
};

/**
 * R6: each `done_when.all` entry names a defined item and one of its values. Skipped when
 * `items` failed R1 or is empty, and for entries whose item has a broken shape (R5 reports it).
 */
const checkDoneWhen: RuleCheck = (block, valid) => {
  const items = block.items;
  const doneWhen = block.done_when;
  if (!valid.has("items") || !valid.has("done_when") || !isObject(items) || !isObject(doneWhen)) return [];
  if (Object.keys(items).length === 0 || !Array.isArray(doneWhen.all)) return [];
  const reasons: LintReason[] = [];
  doneWhen.all.forEach((entry: unknown, index) => {
    if (!isObject(entry) || !isString(entry.item) || !isString(entry.is)) return;
    const field = `done_when.all.${index}`;
    if (!Object.hasOwn(items, entry.item)) {
      reasons.push({
        rule: "R6",
        field: `${field}.item`,
        message: `The done rule names item ${show(entry.item)}, which is not defined in \`items\`.`,
      });
      return;
    }
    const values = valuesOf(items[entry.item]);
    if (values === undefined || Object.hasOwn(values, entry.is)) return;
    reasons.push({
      rule: "R6",
      field: `${field}.is`,
      message: `The done rule needs ${show(entry.item)} to be ${show(entry.is)}, which is not one of its values (${showAll(Object.keys(values))}).`,
    });
  });
  return reasons;
};

/** R7: every `people_who_count` and `author_in` entry is a person ID from `ctx.people`. */
const checkPeople: RuleCheck = (block, valid, ctx) => {
  const known = new Set(ctx.people.map((person) => person.id));
  const isKnown = (id: unknown): boolean => isString(id) && known.has(id);
  const reasons: LintReason[] = [];
  const counted = block.people_who_count;
  if (valid.has("people_who_count") && Array.isArray(counted)) {
    counted.forEach((id: unknown, index) => {
      if (isKnown(id)) return;
      reasons.push({
        rule: "R7",
        field: `people_who_count.${index}`,
        message: `${show(id)} in \`people_who_count\` is not a known person ID.`,
      });
    });
  }
  const items = block.items;
  if (!valid.has("items") || !isObject(items)) return reasons;
  for (const [name, item] of Object.entries(items)) {
    const values = valuesOf(item);
    if (values === undefined) continue;
    for (const [value, rule] of Object.entries(values)) {
      if (!isObject(rule) || !Array.isArray(rule.author_in)) continue;
      rule.author_in.forEach((id: unknown, index) => {
        if (isKnown(id)) return;
        reasons.push({
          rule: "R7",
          field: `items.${name}.values.${value}.author_in.${index}`,
          message: `${show(id)} in the proof rule for ${show(name)} value ${show(value)} is not a known person ID.`,
        });
      });
    }
  }
  return reasons;
};

const ALERT_EVENTS: readonly string[] = AlertTypeSchema.options;

/** R8: `alert_on` is non-empty and uses only the six events (R36, ADR 0033). Duplicates are not checked. */
const checkAlertOn: RuleCheck = (block, valid) => {
  const alertOn = block.alert_on;
  if (!valid.has("alert_on") || !Array.isArray(alertOn)) return [];
  if (alertOn.length === 0) {
    return [{ rule: "R8", field: "alert_on", message: `\`alert_on\` is empty; pick at least one of ${showAll(ALERT_EVENTS)}.` }];
  }
  const reasons: LintReason[] = [];
  alertOn.forEach((event: unknown, index) => {
    if (isString(event) && ALERT_EVENTS.includes(event)) return;
    reasons.push({
      rule: "R8",
      field: `alert_on.${index}`,
      message: `Alert ${show(event)} is not a known event; use one of ${showAll(ALERT_EVENTS)}.`,
    });
  });
  return reasons;
};

const CHECK_TIMES_KEYS: readonly string[] = ["days", "times"];
const isIsoDay = (value: unknown): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 7;
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const isClockTime = (value: unknown): boolean => isString(value) && CLOCK_TIME.test(value);

/** R8 for `check_times.days` or `.times`: a non-empty list with no duplicates, each entry valid. */
function slotListReasons(
  checkTimes: Obj,
  key: "days" | "times",
  ok: (value: unknown) => boolean,
  entryProblem: string,
): LintReason[] {
  const field = `check_times.${key}`;
  const list = checkTimes[key];
  if (!Array.isArray(list)) {
    return [{ rule: "R8", field, message: `\`${field}\` is missing or not a list.` }];
  }
  if (list.length === 0) {
    return [{ rule: "R8", field, message: `\`${field}\` is empty; add at least one.` }];
  }
  const reasons: LintReason[] = [];
  const repeated = [...new Set(list.filter((entry: unknown, index) => list.indexOf(entry) !== index))];
  if (repeated.length > 0) {
    reasons.push({ rule: "R8", field, message: `\`${field}\` lists ${showAll(repeated)} more than once.` });
  }
  list.forEach((entry: unknown, index) => {
    if (ok(entry)) return;
    reasons.push({ rule: "R8", field: `${field}.${index}`, message: `${show(entry)} ${entryProblem}.` });
  });
  return reasons;
}

/** R8: `check_times` has only `days` (ISO 1–7) and `times` (`HH:MM`), each valid (ADR 0027). */
const checkCheckTimes: RuleCheck = (block, valid) => {
  const checkTimes = block.check_times;
  if (!valid.has("check_times") || !isObject(checkTimes)) return [];
  const reasons: LintReason[] = [];
  const unknownKeys = Object.keys(checkTimes).filter((key) => !CHECK_TIMES_KEYS.includes(key));
  if (unknownKeys.length > 0) {
    reasons.push({
      rule: "R8",
      field: "check_times",
      message: `\`check_times\` has unknown key ${showAll(unknownKeys)}; only "days" and "times" are allowed.`,
    });
  }
  reasons.push(
    ...slotListReasons(checkTimes, "days", isIsoDay, "is not a day number from 1 (Monday) to 7 (Sunday)"),
    ...slotListReasons(checkTimes, "times", isClockTime, "is not a time in HH:MM form from 00:00 to 23:59"),
  );
  return reasons;
};

/** R2–R8 in rule order; each emits in block order, so the stable sort keeps it (R9). */
const RULE_CHECKS: readonly RuleCheck[] = [
  checkExpiry,
  checkSources,
  checkGoal,
  checkItems,
  checkDoneWhen,
  checkPeople,
  checkAlertOn,
  checkCheckTimes,
];

/** R9 order: by rule number, then by the top-level field's block position; ties keep their order. */
function sortReasons(reasons: LintReason[]): LintReason[] {
  const fieldRank = (field: string): number => {
    const index = FIELD_ORDER.indexOf(field.split(".")[0] ?? field);
    return index === -1 ? FIELD_ORDER.length : index;
  };
  return [...reasons].sort(
    (a, b) =>
      Number(a.rule.slice(1)) - Number(b.rule.slice(1)) || fieldRank(a.field) - fieldRank(b.field),
  );
}

/** Every problem in `raw` as plain-English reasons (R9); an empty list means the block passes. */
export function lintBlock(raw: unknown, ctx: LintContext): LintReason[] {
  const block: Obj = isObject(raw) ? raw : {};
  const { reasons, valid } = checkRequired(block);
  for (const check of RULE_CHECKS) reasons.push(...check(block, valid, ctx));
  return sortReasons(reasons);
}
