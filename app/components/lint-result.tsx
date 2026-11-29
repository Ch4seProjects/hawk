import { SheetSection } from "@/app/components/block-sheet";
import { groupBySection } from "@/app/components/block-words";
import { codeParts } from "@/app/components/format";
import { CircleCheckIcon, XIcon } from "@/app/components/icons";
import type { LintReason } from "@/lib/lint";

// Lint reasons (R9). The edit and review pages show each with its rule, field
// and plain message; the Drafts list shows the messages only, grouped by
// review sheet section, as red ✕ lines.

/**
 * Every reason with its rule, field and message. `messagesOnly` drops the rule
 * pill and the field path, groups the messages by review-sheet section in the
 * sheet's two-column rows, and shows each as a gap to fix: a red ✕ and red
 * text (the Drafts card).
 */
export function LintReasonList({ reasons, messagesOnly = false }: { reasons: LintReason[]; messagesOnly?: boolean }) {
  const message = (reason: LintReason, tone: string) => (
    <span className={`max-w-prose text-body ${tone}`}>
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
  );
  if (messagesOnly) {
    // Laid out like the review sheet: one row per section, its title left and the problems
    // right; each problem is a gap to fix, like a form's failed requirement (a red ✕, red text).
    return (
      <div aria-label="Lint problems" role="group" className="flex flex-col divide-y divide-dashed divide-line">
        {groupBySection(reasons).map(({ section, reasons: group }) => (
          <SheetSection key={section} title={section} as="h4">
            <ul className="flex flex-col gap-1.5">
              {group.map((reason, index) => (
                <li key={`${reason.rule}-${reason.field}-${index}`} className="flex items-start gap-2">
                  <XIcon size={16} className="mt-0.5 shrink-0 text-blocked" />
                  {message(reason, "text-blocked")}
                </li>
              ))}
            </ul>
          </SheetSection>
        ))}
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2" aria-label="Lint problems">
      {reasons.map((reason, index) => (
        <li key={`${reason.rule}-${reason.field}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="rounded-full border border-line px-2 py-0.5 text-meta font-semibold text-ink tabular-nums">
            {reason.rule}
          </span>
          <code className="text-meta text-ink-muted">{reason.field}</code>
          {message(reason, "text-ink")}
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
