import Link from "next/link";
import { RunCheckButton } from "@/app/components/dev-actions";
import { formatTime, proofLabel, stateLabel, statePillClass } from "@/app/components/format";
import { ClockIcon, HistoryIcon, LockIcon, PencilIcon } from "@/app/components/icons";
import { metaChip, metaChipLate, pill, primaryButton, secondaryButton } from "@/app/components/ui";
import type { Card, CardItem, CardProof } from "@/lib/dashboard";

// One block card (spec §11), top to bottom: title, id · version · status →
// item pills → what changed and proof → meta chips and badges → actions.
// It only renders the view-model; every value and every allowed action was
// decided in lib/dashboard.ts.

const Divider = () => <hr className="border-0 border-t border-dashed border-line" />;

function statusText(card: Card): string {
  if (card.status === "stopped") return card.stopReason === null ? "stopped" : `stopped (${card.stopReason})`;
  return stateLabel(card.status);
}

/** Quote in quotation marks, author, time and the proof link (spec §11 Proof). */
function ProofLine({ proof }: { proof: Pick<CardProof, "quote" | "author" | "at" | "link"> }) {
  return (
    <p className="max-w-prose text-body text-ink-muted">
      <span className="text-ink">“{proof.quote}”</span> · {proof.author} ·{" "}
      <time dateTime={proof.at} className="tabular-nums">
        {formatTime(proof.at)}
      </time>{" "}
      ·{" "}
      {/* A plain link (full load), so the thread page's CSS :target highlight applies on arrival. */}
      <a href={proof.link} className="font-medium text-ink underline underline-offset-2">
        {proofLabel(proof.link)}
      </a>
    </p>
  );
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

/** The evidence for one item that is not the "what changed" one: its proof, or "no proof" for a claim. */
function ItemEvidence({ item }: { item: CardItem }) {
  if (item.noProof) {
    return (
      <p className="text-body text-ink">
        <span className="font-medium">{item.label}</span>: {stateLabel(item.display)} ·{" "}
        <span className="font-medium text-state-claimed">no proof</span> · last proven:{" "}
        {stateLabel(item.lastProven ?? "not_recorded")}
      </p>
    );
  }
  if (item.proof === undefined) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-body text-ink">
        <span className="font-medium">{item.label}</span>: {stateLabel(item.display)}
      </p>
      <ProofLine proof={item.proof} />
    </div>
  );
}

function Evidence({ card }: { card: Card }) {
  const changed = card.whatChanged;
  // The changed item's own proof is the what-changed quote; don't show it twice.
  const others = card.items.filter(
    (item) =>
      item.noProof ||
      (item.proof !== undefined && !(changed !== null && item.name === changed.item && item.proof.link === changed.link)),
  );
  return (
    <div className="flex flex-col gap-2">
      {changed === null ? (
        <p className="text-body text-ink-muted">No change recorded yet.</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          <p className="text-body text-ink">
            <span className="text-ink-muted">What changed:</span> <span className="font-medium">{changed.label}</span>{" "}
            {stateLabel(changed.from)} → <span className="font-medium">{stateLabel(changed.to)}</span>
          </p>
          <ProofLine proof={changed} />
        </div>
      )}
      {others.map((item) => (
        <ItemEvidence key={item.name} item={item} />
      ))}
    </div>
  );
}

function MetaChips({ card }: { card: Card }) {
  const { at, late } = card.lastChecked;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Status">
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
      <header className="flex flex-col gap-0.5">
        <h3 id={`card-${card.id}`} className="text-card-title text-ink">
          {card.title}
        </h3>
        <p className="text-meta text-ink-muted tabular-nums">
          {card.id} · v{card.version} · {statusText(card)}
        </p>
      </header>
      <ul className="flex flex-wrap gap-2" aria-label="Items">
        {card.items.map((item) => (
          <ItemPill key={item.name} item={item} />
        ))}
      </ul>
      <Divider />
      <Evidence card={card} />
      <Divider />
      <MetaChips card={card} />
      <Actions card={card} />
    </article>
  );
}
