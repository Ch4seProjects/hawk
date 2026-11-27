import type { Person } from "@/lib/schemas";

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

const isPositiveInteger = (value: unknown): boolean =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/** `done_when` shape (ADR 0011, 0026): a non-empty `all` list of `{ item, is }` string pairs. */
const isDoneWhen = (value: unknown): boolean =>
  isObject(value) &&
  Array.isArray(value.all) &&
  value.all.length > 0 &&
  value.all.every((entry) => isObject(entry) && isString(entry.item) && isString(entry.is));

/** R1: the required fields and their basic types, in block order (spec §7; also the R9 order). */
const REQUIRED: ReadonlyArray<{ field: string; ok: (value: unknown) => boolean; expected: string }> = [
  { field: "id", ok: isString, expected: "a string" },
  { field: "version", ok: isPositiveInteger, expected: "a positive whole number" },
  { field: "request", ok: isString, expected: "a string" },
  { field: "goal", ok: isString, expected: "a string" },
  { field: "sources", ok: Array.isArray, expected: "a list" },
  { field: "people_who_count", ok: Array.isArray, expected: "a list" },
  { field: "items", ok: isObject, expected: "an object" },
  {
    field: "done_when",
    ok: isDoneWhen,
    expected: "an object with a non-empty `all` list of `{ item, is }` pairs",
  },
  { field: "alert_on", ok: Array.isArray, expected: "a list" },
  { field: "check_times", ok: isObject, expected: "an object" },
  { field: "expires_on", ok: isString, expected: "a string" },
];

const FIELD_ORDER: readonly string[] = REQUIRED.map((r) => r.field);

function checkRequired(block: Obj): { reasons: LintReason[]; valid: ValidFields } {
  const reasons: LintReason[] = [];
  const valid = new Set<string>();
  for (const { field, ok, expected } of REQUIRED) {
    if (ok(block[field])) valid.add(field);
    else reasons.push({ rule: "R1", field, message: `\`${field}\` is missing or not ${expected}.` });
  }
  return { reasons, valid };
}

/** R2–R8, added by later steps (plan milestone 2, batches C and D). */
const RULE_CHECKS: readonly RuleCheck[] = [];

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
