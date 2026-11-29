import Link from "next/link";
import { formatTime, titleCase } from "@/app/components/format";
import { PencilIcon } from "@/app/components/icons";
import { LintReasonList } from "@/app/components/lint-result";
import { secondaryButton } from "@/app/components/ui";
import type { Draft } from "@/lib/dashboard";

// A draft on the coordinator's Drafts list (R9, moment 1): title, id, version
// and how many lint problems; then, for a version the manager sent back, who
// sent it back, when and why (R39); then every lint problem as a red ✕ line,
// grouped by review sheet section in the sheet's two-column rows (dashboard
// lists redesign); then "Edit block". The list is coordinator-only, so Edit
// always shows.

const Divider = () => <hr className="border-0 border-t border-dashed border-line" />;

export function DraftCard({ draft }: { draft: Draft }) {
  const count = draft.reasons.length;
  const headingId = `draft-${draft.id}-v${draft.version}`;
  const { rejection } = draft;
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
      <header className="flex flex-col gap-0.5">
        <h3 id={headingId} className="text-card-title wrap-break-word text-ink">
          {titleCase(draft.title ?? "Untitled draft")}
        </h3>
        <p className="text-meta tracking-wide text-ink-muted uppercase tabular-nums">
          {draft.id} · v{draft.version} · draft · {count === 0 ? "no lint problems" : `${count} lint ${count === 1 ? "problem" : "problems"}`}
        </p>
      </header>
      {rejection !== null ? (
        <>
          <Divider />
          <section aria-label="Sent back" className="flex flex-col gap-1">
            <p className="text-meta text-ink-muted">
              Sent back by {rejection.by} ·{" "}
              <time dateTime={rejection.at} className="tabular-nums">
                {formatTime(rejection.at)}
              </time>
            </p>
            <blockquote className="max-w-prose text-body wrap-break-word text-ink">“{rejection.reason}”</blockquote>
          </section>
        </>
      ) : null}
      {count > 0 ? (
        <>
          <Divider />
          <LintReasonList reasons={draft.reasons} messagesOnly />
        </>
      ) : null}
      <Divider />
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/blocks/${draft.id}/edit`} className={secondaryButton}>
          <PencilIcon />
          Edit block
        </Link>
      </div>
    </article>
  );
}
