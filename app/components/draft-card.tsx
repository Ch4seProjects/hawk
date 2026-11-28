import { titleCase } from "@/app/components/format";
import { LintReasonList } from "@/app/components/lint-result";
import type { Draft } from "@/lib/dashboard";

// A draft on the coordinator's Drafts list (R9, moment 1): title, id, version
// and how many lint problems, then every reason with its rule and field.

export function DraftCard({ draft }: { draft: Draft }) {
  const count = draft.reasons.length;
  const headingId = `draft-${draft.id}-v${draft.version}`;
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
      <header className="flex flex-col gap-0.5">
        <h3 id={headingId} className="text-card-title wrap-break-word text-ink">
          {titleCase(draft.title ?? "Untitled draft")}
        </h3>
        <p className="text-meta tracking-wide text-ink-muted uppercase tabular-nums">
          {draft.id} v{draft.version} · draft · {count === 0 ? "no lint problems" : `${count} lint ${count === 1 ? "problem" : "problems"}`}
        </p>
      </header>
      {count > 0 ? (
        <>
          <hr className="border-0 border-t border-dashed border-line" />
          <LintReasonList reasons={draft.reasons} />
        </>
      ) : null}
    </article>
  );
}
