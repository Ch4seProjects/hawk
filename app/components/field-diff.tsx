import type { FieldChange } from "@/lib/diff";

// The review page's field-by-field changes (spec §11 Edit and approve), as
// `diffBlocks` gave them: a list shows "+ added" and "− removed" entries, an
// item (`items.<name>`) shows its before and after JSON, any other field its
// old and new value. The sign and word say it, not only the colour.

/** A value as text: strings as they are, anything else as JSON. */
const asText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

function JsonBlock({ label, value, empty }: { label: string; value: unknown; empty: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-meta font-semibold text-ink-muted">{label}</p>
      {value === null ? (
        <p className="text-body text-ink-muted">{empty}</p>
      ) : (
        <pre className="overflow-x-auto rounded-card border border-line bg-page p-3 font-mono text-meta text-ink">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

function ListChange({ change }: { change: Extract<FieldChange, { kind: "list" }> }) {
  return (
    <ul className="flex flex-col gap-1">
      {change.added.map((value, index) => (
        <li key={`added-${index}`} className="text-body break-words text-ink">
          <span className="font-semibold text-state-confirmed">+ added</span> {asText(value)}
        </li>
      ))}
      {change.removed.map((value, index) => (
        <li key={`removed-${index}`} className="text-body break-words text-ink">
          <span className="font-semibold text-blocked">− removed</span> {asText(value)}
        </li>
      ))}
    </ul>
  );
}

function ValueChange({ change }: { change: Extract<FieldChange, { kind: "changed" }> }) {
  const isItem = change.field.startsWith("items.");
  const simple = !isItem && typeof change.from !== "object" && typeof change.to !== "object";
  if (simple) {
    return (
      <dl className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-meta text-ink-muted">Before</dt>
          <dd className="text-body break-words text-ink">{asText(change.from)}</dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-meta text-ink-muted">After</dt>
          <dd className="text-body break-words text-ink">{asText(change.to)}</dd>
        </div>
      </dl>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <JsonBlock label="Before" value={change.from} empty={isItem ? "No such item: this adds it." : "none"} />
      <JsonBlock label="After" value={change.to} empty={isItem ? "No such item: this removes it." : "none"} />
    </div>
  );
}

export function FieldDiff({ changes }: { changes: FieldChange[] }) {
  if (changes.length === 0) {
    return <p className="max-w-prose text-body text-ink-muted">No field changes apart from version and status.</p>;
  }
  return (
    <ol className="flex flex-col divide-y divide-dashed divide-line">
      {changes.map((change) => (
        <li key={change.field} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
          <code className="text-body font-semibold text-ink">{change.field}</code>
          {change.kind === "list" ? <ListChange change={change} /> : <ValueChange change={change} />}
        </li>
      ))}
    </ol>
  );
}
