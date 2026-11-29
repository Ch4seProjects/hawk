import { setViewerAction } from "@/app/actions";
import type { ViewerOption } from "@/app/dashboard-data";
import { CheckIcon } from "@/app/components/icons";

// "Viewing as" (spec §3): stands in for login. Each choice is a submit button
// posting `setViewerAction`, which sets the `hawk_viewer` cookie; the page then
// re-renders for that role. Works without JavaScript.

export function ViewerSwitcher({ viewers, currentId }: { viewers: ViewerOption[]; currentId: string }) {
  return (
    <form action={setViewerAction} className="flex flex-wrap items-center gap-2">
      <span id="viewing-as" className="text-meta font-medium text-ink-muted">
        Viewing as
      </span>
      <div role="group" aria-labelledby="viewing-as" className="inline-flex rounded-full border border-line bg-card p-0.5">
        {viewers.map((viewer) => {
          const current = viewer.id === currentId;
          return (
            <button
              key={viewer.id}
              type="submit"
              name="viewer"
              value={viewer.id}
              aria-pressed={current}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-body ${
                current ? "bg-well font-semibold text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              {current ? <CheckIcon size={14} /> : null}
              {viewer.label}
            </button>
          );
        })}
      </div>
    </form>
  );
}
