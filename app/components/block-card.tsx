import Link from "next/link";
import { RunCheckButton } from "@/app/components/dev-actions";
import { formatTime, proofLabel, stateLabel, statePillClass, titleCase } from "@/app/components/format";
import { CheckIcon, ChevronRightIcon, ClockIcon, HistoryIcon, LockIcon, PencilIcon } from "@/app/components/icons";
import { metaChip, metaChipLate, pill, primaryButton, secondaryButton } from "@/app/components/ui";
import type { Card, CardItem, WhatChanged } from "@/lib/dashboard";

// One block card (spec §11), top to bottom: title and ID · VERSION · STATUS,
// with the meta chips and badges top right → item pills → what changed and
// proof → actions.
// It only renders the view-model; every value and every allowed action was
// decided in lib/dashboard.ts.

const Divider = () => <hr className="border-0 border-t border-dashed border-line" />;

function statusText(card: Card): string {
  if (card.status === "stopped") return card.stopReason === null ? "stopped" : `stopped (${card.stopReason})`;
  return stateLabel(card.status);
}

/** Line 2: when the item got its current value, or "No date yet". */
function DateLine({ at }: { at: string | null }) {
  return (
    <p className="text-meta text-ink-muted">
      {at === null ? (
        "No date yet"
      ) : (
        <time dateTime={at} className="tabular-nums">
          {formatTime(at)}
        </time>
      )}
    </p>
  );
}

/** "Link to thread", to the message in the thread viewer; the screen-reader name says which item and message. */
function ThreadLink({ link, label }: { link: string; label: string }) {
  return (
    // A plain link (full load), so the thread page's CSS :target highlight applies on arrival.
    <a href={link} className="text-meta font-medium whitespace-nowrap text-ink underline underline-offset-2">
      Link to thread
      <span className="sr-only">{` for ${label} (${proofLabel(link).replace("Proof: ", "")})`}</span>
    </a>
  );
}

/**
 * Line 3, the proof: "✓ proof on record", or for a claim "no proof · last
 * proven: X" (R26: a claim is never proof), or "no proof yet".
 */
function ProofStatusLine({ item }: { item: CardItem }) {
  if (item.noProof) {
    return (
      <p className="text-meta text-ink-muted">
        <span className="font-medium text-state-claimed">no proof</span> · last proven:{" "}
        {stateLabel(item.lastProven ?? "not_recorded")}
      </p>
    );
  }
  if (item.proof !== undefined) {
    return (
      <p className="flex items-center gap-1 text-meta font-medium text-state-confirmed">
        <CheckIcon size={14} />
        proof on record
      </p>
    );
  }
  return <p className="text-meta text-ink-muted">no proof yet</p>;
}

function ItemPill({ item }: { item: CardItem }) {
  return (
    <li className={`${pill} ${statePillClass(item.value)}`}>
      <span className="font-semibold">{item.label}</span>
      <span aria-hidden="true">·</span>
      <span>{stateLabel(item.display)}</span>
    </li>
  );
}

/**
 * One evidence row. Small screens: label and "Link to thread" on the first
 * line, details below. From `sm`: label | details | link, the link top right.
 * Details, always three lines: (1) the change (tagged CHANGED) or the state,
 * (2) the date the item got its current value, (3) the proof status.
 * "Link to thread" shows only when there is a message to link to.
 */
function EvidenceRow({ item, changed }: { item: CardItem; changed: WhatChanged | null }) {
  const isChanged = changed !== null && changed.item === item.name;
  // The message behind the current value: the change, the item's proof, or for a claim the claim itself.
  const link = isChanged ? changed.link : (item.proof?.link ?? item.claimLink);
  const at = item.since ?? (isChanged ? changed.at : null);
  return (
    <li className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[8rem_1fr_auto]">
      <p className="text-body font-medium text-ink">{item.label}</p>
      <div className="justify-self-end sm:order-last">
        {link === undefined ? null : <ThreadLink link={link} label={item.label} />}
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-0.5 sm:col-span-1">
        {isChanged ? (
          <p className="flex flex-wrap items-center gap-x-2 text-body text-ink">
            <span className="rounded-full bg-changed px-2 py-0.5 text-meta font-bold tracking-wide text-white uppercase">
              Changed
            </span>
            <span>
              {stateLabel(changed.from)} → <span className="font-medium">{stateLabel(changed.to)}</span>
            </span>
          </p>
        ) : (
          <p className="text-body text-ink">{stateLabel(item.display)}</p>
        )}
        <DateLine at={at} />
        <ProofStatusLine item={item} />
      </div>
    </li>
  );
}

/**
 * Evidence (spec §11 what changed and proof), one native toggle, closed by
 * default. Closed: one summary line, the latest change or "No change recorded
 * yet." Open: one row per item, the changed item first and tagged CHANGED.
 */
function Evidence({ card }: { card: Card }) {
  const changed = card.whatChanged;
  const rows = [...card.items].sort(
    (a, b) => Number(b.name === changed?.item) - Number(a.name === changed?.item),
  );
  return (
    <details className="group">
      <summary className="flex min-h-6 cursor-pointer list-none items-start gap-1.5 text-body text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon size={16} className="mt-0.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {/* The change on the left, its date pushed to the far right (wraps under it on narrow screens). */}
        <span className="flex flex-1 flex-wrap items-baseline justify-between gap-x-4">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">What&apos;s changed</span>
            <span aria-hidden="true" className="text-ink-muted">
              ·
            </span>
            {changed === null ? (
              <span className="text-ink-muted">No change recorded yet.</span>
            ) : (
              <span>
                {changed.label}: {stateLabel(changed.from)} → <span className="font-medium">{stateLabel(changed.to)}</span>
              </span>
            )}
          </span>
          {changed === null ? null : (
            <time dateTime={changed.at} className="text-meta whitespace-nowrap text-ink-muted tabular-nums">
              {formatTime(changed.at)}
            </time>
          )}
        </span>
      </summary>
      <ul className="mt-3 flex flex-col divide-y divide-dashed divide-line pl-5.5" aria-label="What's changed, per item">
        {rows.map((item) => (
          <EvidenceRow key={item.name} item={item} changed={changed} />
        ))}
      </ul>
    </details>
  );
}

function MetaChips({ card }: { card: Card }) {
  const { at, late } = card.lastChecked;
  return (
    <ul className="flex flex-wrap gap-2 sm:justify-end" aria-label="Status">
      <li className={late ? metaChipLate : metaChip}>
        <ClockIcon size={14} />
        {at === null ? (
          "Not checked yet"
        ) : (
          <>
            Last checked{" "}
            <time dateTime={at} className="tabular-nums">
              {formatTime(at)}
            </time>
          </>
        )}
        {late ? <span className="font-semibold"> · late</span> : null}
      </li>
      {card.stuck !== null ? (
        <li className={metaChip}>
          {`No change for ${card.stuck.days} ${card.stuck.days === 1 ? "day" : "days"}`}
        </li>
      ) : null}
      {card.badges.map((badge) =>
        badge.kind === "blocked" ? (
          <li key={`blocked-${badge.source}`} className={`${pill} bg-blocked-bg text-blocked`}>
            <LockIcon size={14} />
            Source {badge.source} blocked
          </li>
        ) : (
          <li key={`waiting-${badge.version}`} className={`${pill} bg-waiting-bg text-waiting`}>
            {`v${badge.version} waiting for approval`}
          </li>
        ),
      )}
    </ul>
  );
}

function Actions({ card }: { card: Card }) {
  const { approve, edit, runCheck, history } = card.actions;
  if (approve === undefined && !edit && !runCheck && !history) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {approve !== undefined ? (
        <Link href={`/blocks/${card.id}/review/${approve.version}`} className={primaryButton}>
          {`Review and approve v${approve.version}`}
        </Link>
      ) : null}
      {edit ? (
        <Link href={`/blocks/${card.id}/edit`} className={secondaryButton}>
          <PencilIcon />
          Edit block
        </Link>
      ) : null}
      {runCheck ? <RunCheckButton blockId={card.id} /> : null}
      {history ? (
        <Link href={`/blocks/${card.id}`} className={secondaryButton}>
          <HistoryIcon />
          History
        </Link>
      ) : null}
    </div>
  );
}

export function BlockCard({ card }: { card: Card }) {
  return (
    <article aria-labelledby={`card-${card.id}`} className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
      {/* Title and subtitle on the left; the status row (last checked, stuck, badges) top right, wrapping below on small screens. */}
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 id={`card-${card.id}`} className="text-card-title wrap-break-word text-ink">
            {titleCase(card.title)}
          </h3>
          <p className="text-meta tracking-wide text-ink-muted uppercase tabular-nums">
            {card.id} · v{card.version} · {statusText(card)}
          </p>
        </div>
        <div className="sm:shrink-0 sm:pt-0.5">
          <MetaChips card={card} />
        </div>
      </header>
      <ul className="flex flex-wrap gap-2" aria-label="Items">
        {card.items.map((item) => (
          <ItemPill key={item.name} item={item} />
        ))}
      </ul>
      <Divider />
      <Evidence card={card} />
      <Divider />
      <Actions card={card} />
    </article>
  );
}
