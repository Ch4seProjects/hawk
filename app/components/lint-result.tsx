import { codeParts } from "@/app/components/format";
import { CircleCheckIcon } from "@/app/components/icons";
import type { LintReason } from "@/lib/lint";

// Lint reasons (R9): each with its rule, field and plain message, so the
// coordinator knows which field to fix. Used by the Drafts list, the edit
// page and the review page.

export function LintReasonList({ reasons }: { reasons: LintReason[] }) {
  return (
    <ul className="flex flex-col gap-2" aria-label="Lint problems">
      {reasons.map((reason, index) => (
        <li key={`${reason.rule}-${reason.field}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="rounded-full border border-line px-2 py-0.5 text-meta font-semibold text-ink tabular-nums">
            {reason.rule}
          </span>
          <code className="text-meta text-ink-muted">{reason.field}</code>
          <span className="max-w-prose text-body text-ink">
            {codeParts(reason.message).map((part, i) =>
              part.code ? (
                <code key={i} className="text-meta">
                  {part.text}
                </code>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Lint: no problems", or the count and every reason. */
export function LintResult({ reasons }: { reasons: LintReason[] }) {
  if (reasons.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-body font-medium text-state-confirmed">
        <CircleCheckIcon />
        Lint: no problems
      </p>
    );
  }
  const count = `Lint: ${reasons.length} ${reasons.length === 1 ? "problem" : "problems"}`;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body font-medium text-ink">{count}</p>
      <LintReasonList reasons={reasons} />
    </div>
  );
}
