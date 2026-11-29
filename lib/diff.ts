import { BlockSchema, type Block } from "@/lib/schemas";

// A field-by-field diff of two block versions for the review page (spec §11
// Edit and approve; ADR 0035 §4). Pure: no time, no AI, no diff library, and
// neither input is changed.

export type FieldChange =
  | { field: string; kind: "changed"; from: unknown; to: unknown }
  | { field: string; kind: "list"; added: unknown[]; removed: unknown[] };

/** Lifecycle fields: they change on every new version, approval or send-back (R39), so they are not shown. */
const IGNORED = new Set<string>(["version", "status", "approved_by", "approved_at", "stop_reason", "rejection"]);

/** Block fields in `BlockSchema` order. */
const FIELDS = Object.keys(BlockSchema.shape) as (keyof Block)[];

/** Structural equality for JSON-like values; object key order does not matter. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, i) => same(value, b[i]));
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => Object.hasOwn(right, key) && same(left[key], right[key]));
}

/** Values in `from` with no equal value in `other`, in `from`'s order. */
const missingFrom = (from: unknown[], other: unknown[]): unknown[] =>
  from.filter((value) => !other.some((o) => same(value, o)));

/** One entry per item that differs, as `items.<name>`: older key order, then items new in `newer`. */
function itemChanges(older: Block["items"], newer: Block["items"]): FieldChange[] {
  const names = [...Object.keys(older), ...Object.keys(newer).filter((name) => !Object.hasOwn(older, name))];
  const changes: FieldChange[] = [];
  for (const name of names) {
    const from = Object.hasOwn(older, name) ? (older[name] ?? null) : null;
    const to = Object.hasOwn(newer, name) ? (newer[name] ?? null) : null;
    if (!same(from, to)) changes.push({ field: `items.${name}`, kind: "changed", from, to });
  }
  return changes;
}

/**
 * What changed from `older` to `newer`, in `BlockSchema` field order. Arrays
 * give one `list` entry (added in the newer order, removed in the older
 * order); `items` gives one `changed` entry per item; any other field one
 * `changed` entry. Lifecycle fields are ignored.
 */
export function diffBlocks(older: Block, newer: Block): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of FIELDS) {
    if (IGNORED.has(field)) continue;
    if (field === "items") {
      changes.push(...itemChanges(older.items, newer.items));
      continue;
    }
    const from: unknown = older[field];
    const to: unknown = newer[field];
    if (same(from, to)) continue;
    if (Array.isArray(from) && Array.isArray(to)) {
      const added = missingFrom(to, from);
      const removed = missingFrom(from, to);
      // A pure reorder (or repeat) adds and removes nothing: not shown.
      if (added.length > 0 || removed.length > 0) changes.push({ field, kind: "list", added, removed });
    } else {
      changes.push({ field, kind: "changed", from, to });
    }
  }
  return changes;
}
