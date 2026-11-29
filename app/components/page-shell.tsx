import Link from "next/link";
import type { ReactNode } from "react";
import type { ViewerOption } from "@/app/dashboard-data";
import { formatTime } from "@/app/components/format";
import { ArrowLeftIcon, ClockIcon } from "@/app/components/icons";
import { ViewerSwitcher } from "@/app/components/viewer-switcher";
import { toSgtIso } from "@/lib/sgt";

// The frame of every page but the dashboard (spec §11): the same header as the
// dashboard (wordmark, "Viewing as", simulated time) without the dev panel,
// then a "Back to dashboard" link, the page title and its meta line.

export function PageShell({
  viewers,
  viewerId,
  now,
  title,
  meta,
  fill = false,
  children,
}: {
  /**
   * From the `sm` breakpoint, the page is exactly the window's height and does not
   * scroll; one child region scrolls inside instead (the History timeline, the
   * review details, the thread's messages), ADR 0036. On a phone the whole page
   * scrolls as usual.
   */
  fill?: boolean;
  viewers: ViewerOption[];
  viewerId: string;
  /** The simulated time from the clock. */
  now: Date;
  title: string;
  /** One quiet line under the title, e.g. "H-001 · v2 · in review". */
  meta?: string;
  children: ReactNode;
}) {
  const nowIso = toSgtIso(now);
  return (
    // `sm:relative` with the overflow, so nothing absolutely positioned inside can stretch the page past the window.
    <div className={fill ? "flex flex-1 flex-col sm:relative sm:h-dvh sm:flex-none sm:overflow-hidden" : "contents"}>
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/" className="text-page-title text-ink">
            Hawk
          </Link>
          <ViewerSwitcher viewers={viewers} currentId={viewerId} />
          <p className="flex items-center gap-1.5 text-body text-ink sm:ml-auto">
            <ClockIcon />
            <span className="text-ink-muted">Simulated time</span>
            <time dateTime={nowIso} className="font-medium tabular-nums">
              {formatTime(nowIso)}
            </time>
          </p>
        </div>
      </header>

      <main className={`mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 ${fill ? "sm:min-h-0 sm:flex-1" : ""}`}>
        <div className="flex flex-col gap-2">
          <Link
            href="/"
            className="inline-flex min-h-6 items-center gap-1 self-start text-body font-medium text-ink underline-offset-2 hover:underline"
          >
            <ArrowLeftIcon />
            Back to dashboard
          </Link>
          <h1 className="text-page-title break-words text-ink">{title}</h1>
          {meta === undefined ? null : <p className="text-meta text-ink-muted tabular-nums">{meta}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}

/** A short "only the X can do this" message in place of a page's form (spec §3; hidden, not disabled). */
export function RoleNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="max-w-prose rounded-card border border-line bg-card p-4 text-body text-ink">
      {children}
    </p>
  );
}
