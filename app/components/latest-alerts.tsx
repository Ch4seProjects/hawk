import { formatTime } from "@/app/components/format";
import { BellIcon } from "@/app/components/icons";
import type { DashboardAlert } from "@/lib/dashboard";

// "Latest alerts" (spec §11): the newest alerts the viewer may see (R38),
// each with its time, block id and version, and the R37 text.

export function LatestAlerts({ alerts }: { alerts: DashboardAlert[] }) {
  return (
    <section aria-labelledby="latest-alerts" className="flex flex-col gap-2 rounded-card border border-line bg-card p-4">
      <h2 id="latest-alerts" className="flex items-center gap-2 text-list-heading text-ink">
        <BellIcon size={14} />
        Latest alerts
      </h2>
      {alerts.length === 0 ? (
        <p className="text-body text-ink-muted">No alerts yet.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-dashed divide-line">
          {alerts.map((alert, index) => (
            <li key={`${alert.at}-${alert.blockId}-${index}`} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0 sm:flex-row sm:gap-3">
              <p className="shrink-0 text-meta text-ink-muted tabular-nums sm:w-44 sm:pt-0.5">
                <time dateTime={alert.at}>{formatTime(alert.at)}</time> · {alert.blockId}
                {alert.version === null ? "" : ` v${alert.version}`}
              </p>
              <p className="max-w-prose text-body break-words text-ink">{alert.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
