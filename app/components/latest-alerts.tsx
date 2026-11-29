"use client";

import { useMemo, useState, useSyncExternalStore, type ComponentType } from "react";
import { formatTime, stateLabel, titleCase } from "@/app/components/format";
import {
  AlertTriangleIcon,
  BellIcon,
  CircleCheckIcon,
  ClockIcon,
  HistoryIcon,
  LockIcon,
  XIcon,
} from "@/app/components/icons";
import { ThreadLink } from "@/app/components/thread-link";
import type { AlertChange, DashboardAlert } from "@/lib/dashboard";
import type { AlertType } from "@/lib/schemas";

// Notifications (spec §11 Latest alerts): a bell icon button in the header
// opens a panel of the newest alerts the viewer may see (R38). It is a native
// popover: the button toggles it, Esc and a click outside close it, no
// positioning script. Read state is a per-viewer convenience kept in this
// browser only (localStorage); Hawk itself stores nothing about it.

/** Every R37 alert text ends with "Block vN."; the subtitle already shows the version. */
const BLOCK_SUFFIX = /\s*Block v\d+\.$/;

const PANEL_ID = "notifications";

/** One icon per alert type, in the round badge at the left of each entry. */
const TYPE_ICON: Record<AlertType, ComponentType<{ size?: number }>> = {
  value_changed: HistoryIcon,
  claim_without_proof: AlertTriangleIcon,
  source_blocked: LockIcon,
  check_missed: ClockIcon,
  done: CircleCheckIcon,
  expired: AlertTriangleIcon,
};

/** A stable key for one alert (history alerts have no id). */
const keyOf = (a: DashboardAlert): string => `${a.at}|${a.blockId}|${a.type}|${a.text}`;

const storageKey = (viewerId: string): string => `hawk:read-alerts:${viewerId}`;

/** Fired after this tab saves read state; other tabs hear the browser's own "storage" event. */
const READ_EVENT = "hawk:read-alerts";

/** The read-state store for `useSyncExternalStore`: this tab's saves and other tabs' changes. */
function subscribeRead(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(READ_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(READ_EVENT, onChange);
  };
}

/** The raw stored JSON (a string, so snapshots compare by value), or null if none or storage is blocked. */
function readRaw(viewerId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(viewerId));
  } catch {
    return null;
  }
}

function parseRead(raw: string | null): Set<string> {
  try {
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

function saveRead(viewerId: string, keys: Set<string>): void {
  try {
    // Keep the newest 100 keys; older alerts have left the panel anyway.
    window.localStorage.setItem(storageKey(viewerId), JSON.stringify([...keys].slice(-100)));
  } catch {
    // Storage blocked (private mode, site data off): read state just isn't remembered.
  }
  window.dispatchEvent(new Event(READ_EVENT));
}

function ChangeContent({ change }: { change: AlertChange }) {
  return (
    <>
      <p className="text-body text-ink">
        {change.label}: {stateLabel(change.from)} → <span className="font-medium">{stateLabel(change.to)}</span>.
      </p>
      <p className="text-body wrap-break-word text-ink-muted">
        <span className="text-ink">“{change.quote}”</span> · {change.author}
      </p>
      <p>
        <ThreadLink link={change.link} label={change.label} />
      </p>
    </>
  );
}

function AlertEntry({ alert, unread }: { alert: DashboardAlert; unread: boolean }) {
  const Icon = TYPE_ICON[alert.type];
  return (
    <li className="flex gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-page text-ink-muted"
      >
        <Icon size={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* Title on the left, "H-001 · V1" at the top right of the entry. */}
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 text-body font-semibold wrap-break-word text-ink">{titleCase(alert.title)}</p>
          <p className="shrink-0 text-meta tracking-wide whitespace-nowrap text-ink-muted uppercase tabular-nums">
            {alert.blockId}
            {alert.version === null ? "" : ` · v${alert.version}`}
          </p>
        </div>
        <div className="mt-1 flex flex-col gap-0.5">
          {alert.change === undefined ? (
            <p className="text-body wrap-break-word text-ink">{alert.text.replace(BLOCK_SUFFIX, "")}</p>
          ) : (
            <ChangeContent change={alert.change} />
          )}
        </div>
        <time dateTime={alert.at} className="mt-1 text-meta text-ink-muted tabular-nums">
          {formatTime(alert.at)}
        </time>
      </div>
      <span className="w-2 shrink-0 pt-1.5">
        {unread ? (
          <>
            <span aria-hidden="true" className="block size-2 rounded-full bg-changed" />
            <span className="sr-only">Unread</span>
          </>
        ) : null}
      </span>
    </li>
  );
}

export function AlertsMenu({ alerts, viewerId }: { alerts: DashboardAlert[]; viewerId: string }) {
  // The server has no read state (undefined), so the server and hydration render show nothing
  // unread; the browser's stored state takes over right after.
  const raw = useSyncExternalStore<string | null | undefined>(
    subscribeRead,
    () => readRaw(viewerId),
    () => undefined,
  );
  const read = useMemo(() => (raw === undefined ? null : parseRead(raw)), [raw]);
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const isUnread = (a: DashboardAlert): boolean => read !== null && !read.has(keyOf(a));
  const unreadCount = read === null ? 0 : alerts.filter((a) => !read.has(keyOf(a))).length;
  const shown = filter === "unread" ? alerts.filter(isUnread) : alerts;

  const markAllRead = () => {
    const next = new Set(read ?? []);
    for (const a of alerts) next.add(keyOf(a));
    saveRead(viewerId, next);
  };

  const buttonLabel = unreadCount === 0 ? "Notifications" : `Notifications, ${unreadCount} unread`;

  return (
    <>
      <button
        type="button"
        popoverTarget={PANEL_ID}
        aria-label={buttonLabel}
        className="relative inline-flex size-8 items-center justify-center rounded-full border border-line bg-card text-ink hover:bg-well"
      >
        <BellIcon size={16} />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-changed px-1 text-[0.625rem] leading-none font-bold text-white tabular-nums"
          >
            {unreadCount}
          </span>
        ) : null}
      </button>

      <div
        id={PANEL_ID}
        popover="auto"
        role="dialog"
        aria-labelledby="notifications-title"
        className="fixed inset-auto top-16 right-4 m-0 w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-card p-0 text-ink shadow-lg sm:right-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id="notifications-title" className="flex items-center gap-2 text-card-title text-ink">
            Notifications
            {unreadCount > 0 ? (
              <span className="rounded-full bg-state-in-review-bg px-2 py-0.5 text-meta font-medium text-state-in-review">
                {`${unreadCount} New`}
              </span>
            ) : null}
          </h2>
          <button
            type="button"
            popoverTarget={PANEL_ID}
            popoverTargetAction="hide"
            aria-label="Close notifications"
            className="inline-flex size-8 items-center justify-center rounded-full text-ink hover:bg-well"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
          <label className="flex items-center gap-2 text-body text-ink">
            <span className="sr-only">Show</span>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value === "unread" ? "unread" : "all")}
              className="rounded-full border border-line bg-card px-2 py-1 text-body text-ink"
            >
              <option value="all">All updates</option>
              <option value="unread">Unread</option>
            </select>
          </label>
          <button
            type="button"
            onClick={markAllRead}
            disabled={unreadCount === 0}
            className="text-body font-medium text-ink underline-offset-2 hover:underline disabled:cursor-default disabled:text-ink-muted disabled:no-underline"
          >
            Mark all as read
          </button>
        </div>

        {shown.length === 0 ? (
          <p className="px-4 py-6 text-body text-ink-muted">
            {alerts.length === 0 ? "No alerts yet." : "No unread alerts."}
          </p>
        ) : (
          <ol className="max-h-[60vh] divide-y divide-dashed divide-line overflow-y-auto" aria-label="Alerts">
            {shown.map((alert, index) => (
              <AlertEntry key={`${keyOf(alert)}-${index}`} alert={alert} unread={isUnread(alert)} />
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
