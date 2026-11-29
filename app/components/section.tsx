import type { ReactNode } from "react";

// One dashboard list (spec §11, ADR 0036): a grey well with a coloured dot,
// the list's name and count, then its cards or a one-line empty state.

export type ListKind = "attention" | "watching" | "stopped" | "drafts";

const DOT: Record<ListKind, string> = {
  attention: "bg-list-attention",
  watching: "bg-list-watching",
  stopped: "bg-list-stopped",
  drafts: "bg-list-drafts",
};

export function Section({
  kind,
  title,
  count,
  empty,
  children,
}: {
  kind: ListKind;
  title: string;
  count: number;
  /** What an empty list means, in one line. */
  empty: string;
  children: ReactNode;
}) {
  const headingId = `list-${kind}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-well bg-well p-3 sm:p-4">
      <h2 id={headingId} className="flex items-center gap-2 text-list-heading text-ink">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[kind]}`} />
        {title}
        <span className="font-normal text-ink-muted tabular-nums">
          <span aria-hidden="true">· </span>
          <span className="sr-only">, </span>
          {count}
        </span>
      </h2>
      {count === 0 ? <p className="max-w-prose text-body text-ink-muted">{empty}</p> : <div className="flex flex-col gap-3">{children}</div>}
    </section>
  );
}
