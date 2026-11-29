import Link from "next/link";
import type { ReactNode } from "react";
import type { ViewerOption } from "@/app/dashboard-data";
import { formatTime } from "@/app/components/format";
import { ArrowLeftIcon, ClockIcon } from "@/app/components/icons";
import { ViewerSwitcher } from "@/app/components/viewer-switcher";
import { toSgtIso } from "@/lib/sgt";

// The frame of every page but the dashboard (spec §11): the same header as the
// dashboard (wordmark, "Viewing as", simulated time), plus the page's own dev panel row when it passes `devPanel` (only the edit page does),
// then a "Back to dashboard" link, the page title and its meta line.

export function PageShell({
  viewers,
  viewerId,
  now,
  title,
  meta,
  fill = false,
  devPanel,
  children,
}: {
  /** Demo tools for this page only (e.g. the edit page's "Load Wednesday edit"), shown as the header's dev panel row; omit for none. */
  devPanel?: ReactNode;
  /**
   * When the window is wide and tall enough (the `tall` variant), the page is exactly the window's height and does not
   * scroll; one child region scrolls inside instead (the History timeline, the
   * review details, the thread's messages), ADR 0036. Otherwise (a phone, a short
   * window, 200% zoom) the whole page scrolls as usual.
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
    // `tall:relative` with the overflow, so nothing absolutely positioned inside can stretch the page past the window.
    <div className={fill ? "flex flex-1 flex-col tall:relative tall:h-dvh tall:flex-none tall:overflow-hidden" : "contents"}>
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
        {devPanel === undefined ? null : <DevPanelRow>{devPanel}</DevPanelRow>}
      </header>

      <main className={`mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 ${fill ? "tall:min-h-0 tall:flex-1" : ""}`}>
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

/**
 * The dev panel row under a header (demo only): a quiet toolbar with the
 * "Dev panel" label, holding only the tools the current page uses (ADR 0035).
 */
export function DevPanelRow({ children }: { children: ReactNode }) {
  return (
    <div className="border-t border-line">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-4 py-2 sm:px-6">{children}</div>
    </div>
  );
}

/** The "Dev panel" label at the start of a dev panel row. */
export const DevPanelLabel = () => <span className="text-meta font-medium text-ink-muted">Dev panel</span>;

/** A short "only the X can do this" message in place of a page's form (spec §3; hidden, not disabled). */
export function RoleNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="max-w-prose rounded-card border border-line bg-card p-4 text-body text-ink">
      {children}
    </p>
  );
}
