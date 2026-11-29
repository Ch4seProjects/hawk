import { fieldWords, stageNeeds, valueWords } from "@/app/components/block-words";
import { stateLabel } from "@/app/components/format";
import type { FieldChange } from "@/lib/diff";
import type { Block, Item, Person, Thread } from "@/lib/schemas";

// The review page's changes (spec §11 Edit and approve), as `diffBlocks` gave
// them, in the review sheet's plain words: field names as the sheet names
// them, channel names, people's names, stages with the proof they need. A list
// shows "+ added" and "− removed" entries; an item shows its stages before and
// after; any other field its old and new value. The sign and word say it, not
// only the colour.

type Words = { people: Person[]; threads: Thread[]; items: Block["items"] };

function ListChange({ change, words }: { change: Extract<FieldChange, { kind: "list" }>; words: Words }) {
  return (
    <ul className="flex flex-col gap-1">
      {change.added.map((value, index) => (
        <li key={`added-${index}`} className="text-body wrap-break-word text-ink">
          <span className="font-semibold text-state-confirmed">+ added</span> {valueWords(change.field, value, words)}
        </li>
      ))}
      {change.removed.map((value, index) => (
        <li key={`removed-${index}`} className="text-body wrap-break-word text-ink">
          <span className="font-semibold text-blocked">− removed</span> {valueWords(change.field, value, words)}
        </li>
      ))}
    </ul>
  );
}

const isItem = (value: unknown): value is Item =>
  typeof value === "object" && value !== null && "values" in value && typeof (value as Item).values === "object";

/** An item's stages as "stage · what it needs" lines, or a note when the item is added or removed. */
function Stages({ label, value, empty, people }: { label: string; value: unknown; empty: string; people: Person[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-meta font-semibold text-ink-muted">{label}</p>
      {!isItem(value) ? (
        <p className="text-body text-ink-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {Object.entries(value.values).map(([key, rule]) => (
            <li key={key} className="text-body text-ink">
              <span className="font-medium">{stateLabel(key)}</span>{" "}
              <span className="text-ink-muted">· {stageNeeds(key, rule, people)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ValueChange({ change, words }: { change: Extract<FieldChange, { kind: "changed" }>; words: Words }) {
  if (change.field.startsWith("items.")) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Stages label="Before" value={change.from} empty="Not tracked before: this adds it." people={words.people} />
        <Stages label="After" value={change.to} empty="No longer tracked: this removes it." people={words.people} />
      </div>
    );
  }
  return (
    <dl className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <dt className="text-meta text-ink-muted">Before</dt>
        <dd className="text-body wrap-break-word text-ink">{valueWords(change.field, change.from, words)}</dd>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <dt className="text-meta text-ink-muted">After</dt>
        <dd className="text-body wrap-break-word text-ink">{valueWords(change.field, change.to, words)}</dd>
      </div>
    </dl>
  );
}

export function FieldDiff({ changes, words }: { changes: FieldChange[]; words: Words }) {
  if (changes.length === 0) {
    return <p className="max-w-prose text-body text-ink-muted">Nothing changed apart from the version number.</p>;
  }
  return (
    <ol className="flex flex-col divide-y divide-dashed divide-line">
      {changes.map((change) => (
        <li key={change.field} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
          <p className="text-body font-semibold text-ink">{fieldWords(change.field, words.items)}</p>
          {change.kind === "list" ? <ListChange change={change} words={words} /> : <ValueChange change={change} words={words} />}
        </li>
      ))}
    </ol>
  );
}
