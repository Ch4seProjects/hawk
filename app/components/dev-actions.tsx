"use client";

import { createContext, useActionState, useContext, useEffect, useState, type ReactNode } from "react";
import { devStepAction } from "@/app/actions";
import { INITIAL_DEV_STATE, type DevActionState } from "@/app/action-types";
import { ALERT_TITLE_COLOR, ALERT_TYPE_LABELS, formatTime, stateLabel } from "@/app/components/format";
import { FastForwardIcon, PlayIcon, RotateCcwIcon, SkipForwardIcon, XIcon } from "@/app/components/icons";
import { ThreadLink } from "@/app/components/thread-link";
import { secondaryButton } from "@/app/components/ui";

/** Every R37 alert text ends with "Block vN."; the toast shows the main message only. */
const BLOCK_SUFFIX = /\s*Block v\d+\.$/;

// The dev steps' client side (spec §10, §11): one `useActionState` over
// `devStepAction`, shared by the dev panel, every card's "Run check now" and
// the toasts, so whichever button ran, its new alerts show as toasts.

type DevActions = {
  state: DevActionState;
  dispatch: (formData: FormData) => void;
  pending: boolean;
};

const DevActionsContext = createContext<DevActions | null>(null);

function useDevActions(): DevActions {
  const value = useContext(DevActionsContext);
  if (value === null) throw new Error("Dev controls must be inside <DevActionsProvider>.");
  return value;
}

export function DevActionsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch, pending] = useActionState(devStepAction, INITIAL_DEV_STATE);
  return <DevActionsContext.Provider value={{ state, dispatch, pending }}>{children}</DevActionsContext.Provider>;
}

/** A refused step's message, shown beside the control that started it. */
function StepError({ source }: { source: string }) {
  const { state } = useDevActions();
  if (state.error === null || state.source !== source) return null;
  return (
    <p role="alert" className="text-body text-blocked">
      {state.error}
    </p>
  );
}

/** The dev panel row (demo only): Run next check, Skip next check, Run until…, Reset. */
export function DevPanel({ slots }: { slots: string[] }) {
  const { dispatch, pending } = useDevActions();
  return (
    <div className="flex flex-col gap-2">
      <form action={dispatch} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="source" value="panel" />
        <span className="text-meta font-medium text-ink-muted">Dev panel</span>
        <button type="submit" name="step" value="run" disabled={pending} className={secondaryButton}>
          <PlayIcon />
          Run next check
        </button>
        <button type="submit" name="step" value="skip" disabled={pending} className={secondaryButton}>
          <SkipForwardIcon />
          Skip next check
        </button>
        {slots.length > 0 ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <label htmlFor="dev-until" className="text-body text-ink">
              Run until
            </label>
            <select
              id="dev-until"
              name="until"
              defaultValue={slots[0]}
              className="h-8 rounded-full border border-line bg-card px-3 text-body tabular-nums text-ink"
            >
              {slots.map((slot) => (
                <option key={slot} value={slot}>
                  {formatTime(slot)}
                </option>
              ))}
            </select>
            <button type="submit" name="step" value="until" disabled={pending} className={secondaryButton}>
              <FastForwardIcon />
              Run until
            </button>
          </span>
        ) : null}
        <button type="submit" name="step" value="reset" disabled={pending} className={secondaryButton}>
          <RotateCcwIcon />
          Reset
        </button>
        <span aria-live="polite" className="text-meta text-ink-muted">
          {pending ? "Running…" : ""}
        </span>
      </form>
      <StepError source="panel" />
    </div>
  );
}

/** A card's "Run check now": the same step as "Run next check" (ADR 0035). */
export function RunCheckButton({ blockId }: { blockId: string }) {
  const { dispatch, pending } = useDevActions();
  return (
    <form action={dispatch} className="contents">
      <input type="hidden" name="source" value={blockId} />
      <button type="submit" name="step" value="run" disabled={pending} className={secondaryButton}>
        <PlayIcon />
        Run check now
      </button>
      <StepError source={blockId} />
    </form>
  );
}

const TOAST_MS = 8000;

/** The last step's new alerts as toasts, bottom-right, newest on top; each closes, all auto-close after ~8 s. */
export function Toasts() {
  const { state } = useDevActions();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [paused, setPaused] = useState(false);

  const toasts = state.alerts
    .map((alert, index) => ({ alert, key: `${state.seq}:${index}` }))
    .filter(({ key }) => !dismissed.has(key))
    .reverse();
  const count = toasts.length;

  // A timer, not a clock read: closes this step's toasts unless the pointer or focus is on them.
  useEffect(() => {
    if (count === 0 || paused) return;
    const keys = state.alerts.map((_, index) => `${state.seq}:${index}`);
    const timer = window.setTimeout(() => setDismissed((prev) => new Set([...prev, ...keys])), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [state.seq, state.alerts, count, paused]);

  const dismiss = (key: string) => setDismissed((prev) => new Set([...prev, key]));

  return (
    <div
      aria-label="New alerts"
      role="region"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-96"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {toasts.map(({ alert, key }) => (
        <div
          key={key}
          role="status"
          className="pointer-events-auto flex items-start gap-2 rounded-card border border-line bg-card p-3"
        >
          {/* Title and content only: the title names the alert's nature in words and its colour. */}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className={`text-body font-semibold ${ALERT_TITLE_COLOR[alert.type]}`}>{ALERT_TYPE_LABELS[alert.type]}</p>
            {alert.change === undefined ? (
              <p className="text-body wrap-break-word text-ink">{alert.text.replace(BLOCK_SUFFIX, "")}</p>
            ) : (
              <>
                <p className="text-body text-ink">
                  {alert.change.label}: {stateLabel(alert.change.from)} →{" "}
                  <span className="font-medium">{stateLabel(alert.change.to)}</span>.
                </p>
                <p>
                  <ThreadLink link={alert.change.link} label={alert.change.label} />
                </p>
              </>
            )}
          </div>
          <button
            type="button"
            aria-label={`Dismiss alert: ${ALERT_TYPE_LABELS[alert.type]}`}
            onClick={() => dismiss(key)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-well hover:text-ink"
          >
            <XIcon />
          </button>
        </div>
      ))}
    </div>
  );
}
