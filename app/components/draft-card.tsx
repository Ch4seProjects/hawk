import type { Draft } from "@/lib/dashboard";

// A draft on the coordinator's Drafts list (R9, moment 1): title, id, version
// and how many lint problems, then every reason with its rule and field.

export function DraftCard({ draft }: { draft: Draft }) {
  const count = draft.reasons.length;
  const headingId = `draft-${draft.id}-v${draft.version}`;
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
      <header className="flex flex-col gap-0.5">
        <h3 id={headingId} className="text-card-title text-ink">
          {draft.title ?? "Untitled draft"}
        </h3>
        <p className="text-meta text-ink-muted tabular-nums">
          {draft.id} v{draft.version} · draft · {count === 0 ? "no lint problems" : `${count} lint ${count === 1 ? "problem" : "problems"}`}
        </p>
      </header>
      {count > 0 ? (
        <>
          <hr className="border-0 border-t border-dashed border-line" />
          <ul className="flex flex-col gap-2" aria-label="Lint problems">
            {draft.reasons.map((reason, index) => (
              <li key={`${reason.rule}-${reason.field}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="rounded-full border border-line px-2 py-0.5 text-meta font-semibold text-ink tabular-nums">
                  {reason.rule}
                </span>
                <code className="text-meta text-ink-muted">{reason.field}</code>
                <span className="max-w-prose text-body text-ink">{reason.message}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </article>
  );
}
