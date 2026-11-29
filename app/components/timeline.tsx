import type { ReactNode } from "react";
import { ALERT_ACCENT, ALERT_TYPE_LABELS, checkStatusText, formatTime, reasonText, stateLabel } from "@/app/components/format";
import { LockIcon } from "@/app/components/icons";
import { ThreadLink } from "@/app/components/thread-link";
import { metaChip, pill } from "@/app/components/ui";
import type { TimelineEntry } from "@/lib/history-view";
import type { Verdict } from "@/lib/schemas";

// The history page's timeline (spec §11 History page): one row per entry,
// newest first, each with its time and block version at the top left. An observation shows
// the AI's reading beside what code decided (demo Part 2, Mon 13:00), so
// rejected, duplicate and unclear readings are seen not to count. It only
// renders `buildHistoryView`; every verdict was decided in lib/checks.ts.

const VERDICT_LABEL: Record<Verdict, string> = {
  accepted: "accepted",
  downgraded_to_claimed: "downgraded to claimed",
  duplicate: "duplicate",
  rejected: "rejected",
  unclear: "unclear",
};

/** Verdict pill colours; the verdict is always written out too. */
const VERDICT_PILL: Record<Verdict, string> = {
  accepted: "bg-state-confirmed-bg text-state-confirmed",
  downgraded_to_claimed: "bg-state-claimed-bg text-state-claimed",
  duplicate: "bg-state-not-recorded-bg text-state-not-recorded",
  rejected: "bg-blocked-bg text-blocked",
  unclear: "bg-state-not-recorded-bg text-state-not-recorded",
};

/** Every R37 alert text ends with "Block vN."; the row's version chip already shows it. */
const BLOCK_SUFFIX = /\s*Block v\d+\.$/;

/** Verdicts that stored a value; the rest were seen and did not count. */
const COUNTED: ReadonlySet<Verdict> = new Set<Verdict>(["accepted", "downgraded_to_claimed"]);

function When({ at, version }: { at: string; version: number | null | undefined }) {
  return (
    <p className="flex shrink-0 flex-wrap content-start items-center gap-2 self-start text-meta text-ink-muted tabular-nums sm:w-48 sm:pt-0.5">
      <time dateTime={at}>{formatTime(at)}</time>
      {version === null || version === undefined ? null : <span className={metaChip}>{`v${version}`}</span>}
    </p>
  );
}

function CheckRow({ entry }: { entry: Extract<TimelineEntry, { kind: "check" }> }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-body font-medium text-ink">Check ran</p>
      <p className="max-w-prose text-body text-ink-muted">{checkStatusText(entry.status)}</p>
      {entry.blockedSources.length > 0 ? (
        <ul className="mt-1 flex flex-wrap gap-2" aria-label="Blocked sources">
          {entry.blockedSources.map((source) => (
            <li key={source} className={`${pill} bg-blocked-bg text-blocked`}>
              <LockIcon size={14} />
              {`Source ${source} blocked`}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** One labelled value in a reading or decision column. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <dt className="text-meta text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-body break-words text-ink">{children}</dd>
    </div>
  );
}

const Raw = ({ value }: { value: string | null }) =>
  value === null ? <span className="text-ink-muted">none</span> : <code className="text-meta">{value}</code>;

function ObservationRow({ entry }: { entry: Extract<TimelineEntry, { kind: "observation" }> }) {
  const { ai } = entry;
  const invalid = ai.item === null && ai.value === null && ai.quote === null;
  const counted = COUNTED.has(entry.verdict);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-ink">
        <span className="font-medium">Reading of </span>
        {/* A plain link, so the thread page's :target highlight applies on arrival. */}
        <a href={entry.link} className="font-medium text-ink underline underline-offset-2">
          {entry.messageId}
        </a>{" "}
        · {entry.author}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-card border border-line p-3">
          <p className="text-meta font-semibold text-ink-muted">AI read</p>
          {invalid ? (
            <p className="text-body text-ink">No valid reading: the AI output failed the schema.</p>
          ) : (
            <dl className="flex flex-col gap-1">
              <Field label="Item">
                <Raw value={ai.item} />
              </Field>
              <Field label="Value">
                <Raw value={ai.value} />
              </Field>
              <Field label="Quote">{ai.quote === null ? <Raw value={null} /> : `“${ai.quote}”`}</Field>
            </dl>
          )}
        </div>
        <div className="flex flex-col gap-1 rounded-card border border-line p-3">
          <p className="text-meta font-semibold text-ink-muted">Code decided</p>
          <dl className="flex flex-col gap-1">
            <Field label="Verdict">
              <span className={`${pill} ${VERDICT_PILL[entry.verdict]}`}>{VERDICT_LABEL[entry.verdict]}</span>
              {counted ? null : <span className="ml-2 font-medium">· did not count</span>}
            </Field>
            {entry.reason === undefined ? null : (
              <Field label="Reason">
                {reasonText(entry.reason)}{" "}
                <code className="text-meta text-ink-muted">{entry.reason}</code>
              </Field>
            )}
            <Field label="Stored">
              {entry.storedValue === null ? <span className="text-ink-muted">nothing</span> : stateLabel(entry.storedValue)}
            </Field>
          </dl>
        </div>
      </div>
    </div>
  );
}

function AlertRow({ entry }: { entry: Extract<TimelineEntry, { kind: "alert" }> }) {
  return (
    <div className={`flex flex-col gap-1 border-l-4 pl-3 ${ALERT_ACCENT[entry.type]}`}>
      <p className="text-body font-medium text-ink">{ALERT_TYPE_LABELS[entry.type]}</p>
      {entry.change === undefined ? (
        <p className="max-w-prose text-body break-words text-ink-muted">{entry.text.replace(BLOCK_SUFFIX, "")}</p>
      ) : (
        <>
          <p className="max-w-prose text-body break-words text-ink-muted">
            {entry.change.label}: {stateLabel(entry.change.from)} →{" "}
            <span className="font-medium text-ink">{stateLabel(entry.change.to)}</span>.
          </p>
          <p>
            <ThreadLink link={entry.change.link} label={entry.change.label} />
          </p>
        </>
      )}
    </div>
  );
}

function MissedRow({ entry }: { entry: Extract<TimelineEntry, { kind: "missed" }> }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-body font-medium text-late">{`Check missed: ${formatTime(entry.at)}`}</p>
      <p className="text-meta text-ink-muted">
        Recorded at{" "}
        <time dateTime={entry.recordedAt} className="tabular-nums">
          {formatTime(entry.recordedAt)}
        </time>
      </p>
    </div>
  );
}

function Row({ entry }: { entry: TimelineEntry }) {
  switch (entry.kind) {
    case "check":
      return <CheckRow entry={entry} />;
    case "observation":
      return <ObservationRow entry={entry} />;
    case "alert":
      return <AlertRow entry={entry} />;
    case "missed":
      return <MissedRow entry={entry} />;
  }
}

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <section aria-labelledby="timeline" className="flex flex-col gap-3 rounded-well bg-well p-3 tall:min-h-0 tall:flex-1 sm:p-4">
      <h2 id="timeline" className="flex items-center gap-2 text-list-heading text-ink">
        Timeline
        <span className="font-normal text-ink-muted tabular-nums">
          <span aria-hidden="true">· </span>
          <span className="sr-only">, </span>
          {entries.length}
        </span>
      </h2>
      {entries.length === 0 ? (
        <p className="max-w-prose text-body text-ink-muted">No checks have run yet. Checks, readings and alerts show here as they happen.</p>
      ) : (
        // The one scrolling region when the window is wide and tall enough (`tall`) (the page itself stays still); focusable so the keyboard can scroll it.
        // `relative` so absolutely positioned children (sr-only labels) scroll inside it instead of stretching the page.
        <ol
          tabIndex={0}
          aria-label="Timeline entries, newest first"
          className="relative flex flex-col divide-y divide-dashed divide-line rounded-card border border-line bg-card px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink tall:min-h-0 tall:overflow-y-auto"
        >
          {entries.map((entry, index) => (
            <li key={`${entry.kind}-${entry.at}-${index}`} className="flex flex-col gap-1 py-3 sm:flex-row sm:gap-4">
              <When at={entry.at} version={entry.version} />
              <div className="min-w-0 flex-1">
                <Row entry={entry} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
