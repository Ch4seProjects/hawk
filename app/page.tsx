import { cookies } from "next/headers";
import { loadDashboard } from "@/app/dashboard-data";
import { BlockCard } from "@/app/components/block-card";
import { DevActionsProvider, DevPanel, Toasts } from "@/app/components/dev-actions";
import { DraftCard } from "@/app/components/draft-card";
import { formatTime } from "@/app/components/format";
import { ClockIcon } from "@/app/components/icons";
import { AlertsMenu } from "@/app/components/latest-alerts";
import { Section } from "@/app/components/section";
import { ViewerSwitcher } from "@/app/components/viewer-switcher";
import { VIEWER_COOKIE } from "@/lib/actions";

// The dashboard (spec §11, ADR 0035, 0036). Reading the cookie makes the page
// render on every request, so it always shows the current state files and
// clock. The page only renders `buildDashboard`'s view.

export default async function Dashboard() {
  const cookieStore = await cookies();
  const { view, demo, viewers, slots } = loadDashboard(process.env, process.cwd(), cookieStore.get(VIEWER_COOKIE)?.value);
  const { attention, watching, stopped, drafts } = view.lists;
  const nextCheck = slots[0];

  return (
    <DevActionsProvider>
      {/* When the window is wide and tall enough (`tall`) the page fits the window: the header (with the dev panel) stays in view and
          only the lists below scroll. `relative` keeps positioned children inside the clip. On a
          phone the whole page scrolls as usual. */}
      <div className="flex flex-1 flex-col tall:relative tall:h-dvh tall:flex-none tall:overflow-hidden">
        <header className="shrink-0 border-b border-line bg-card">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
            <h1 className="text-page-title text-ink">Hawk</h1>
            <ViewerSwitcher viewers={viewers} currentId={view.viewer.id} />
            <div className="flex items-center gap-4 sm:ml-auto">
              <p className="flex items-center gap-1.5 text-body text-ink">
                <ClockIcon />
                <span className="text-ink-muted">Simulated time</span>
                <time dateTime={view.now} className="font-medium tabular-nums">
                  {formatTime(view.now)}
                </time>
              </p>
              <AlertsMenu alerts={view.alerts} viewerId={view.viewer.id} />
            </div>
          </div>
          {demo ? (
            <div className="border-t border-line">
              <div className="mx-auto w-full max-w-6xl px-4 py-2 sm:px-6">
                <DevPanel slots={slots} />
              </div>
            </div>
          ) : null}
        </header>

        {/* The one scrolling region, full width so its scrollbar sits at the window's edge. */}
        <div
          role="region"
          aria-label="Block lists"
          tabIndex={0}
          className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink tall:relative tall:min-h-0 tall:flex-1 tall:overflow-y-auto"
        >
          <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
            <Section
              kind="attention"
              title="Needs attention"
              count={attention.length}
              empty={
                nextCheck === undefined
                  ? "Nothing needs you right now."
                  : `Nothing needs you right now. Next check ${formatTime(nextCheck)}.`
              }
            >
              {attention.map((card) => (
                <BlockCard key={card.id} card={card} />
              ))}
            </Section>

            <Section
              kind="watching"
              title="Watching"
              count={watching.length}
              empty="No block is running quietly. Live blocks with nothing to act on show here."
            >
              {watching.map((card) => (
                <BlockCard key={card.id} card={card} />
              ))}
            </Section>

            <Section
              kind="stopped"
              title="Stopped"
              count={stopped.length}
              empty="No block has stopped. Blocks move here when done, expired or replaced."
            >
              {stopped.map((card) => (
                <BlockCard key={card.id} card={card} />
              ))}
            </Section>

            {view.viewer.role === "coordinator" ? (
              <Section
                kind="drafts"
                title="Drafts"
                count={drafts.length}
                empty="No drafts. A draft shows here with its lint problems."
              >
                {drafts.map((draft) => (
                  <DraftCard key={`${draft.id}-v${draft.version}`} draft={draft} />
                ))}
              </Section>
            ) : null}
          </main>
        </div>
      </div>

      <Toasts />
    </DevActionsProvider>
  );
}
