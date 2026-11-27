import { IsoDate, type Person } from "@/lib/schemas";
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
/** A sentence end with more text after it, so the goal is more than one sentence (ADR 0027). */
const SENTENCE_BREAK = /[.!?]\s*\S/;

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

/** R2–R8 in rule order; R5–R8 are added in batch D (plan milestone 2). */
const RULE_CHECKS: readonly RuleCheck[] = [checkExpiry, checkSources, checkGoal];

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
