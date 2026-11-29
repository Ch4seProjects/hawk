import type { ReactNode } from "react";
import {
  alertWords,
  andList,
  dateWords,
  doneWhenWords,
  personName,
  scheduleWords,
  sourceWords,
  stageNeeds,
} from "@/app/components/block-words";
import { stateLabel } from "@/app/components/format";
import { AlertTriangleIcon } from "@/app/components/icons";
import type { Block, Item, Person, Thread } from "@/lib/schemas";

// The review sheet (spec §11 Edit and approve, ADR 0035): a block version in
// plain words for a non-technical manager, in the order they decide on it:
// the request, when it's done, what Hawk tracks and what proof each stage
// needs, what doesn't count, where it looks, schedule and stopping, alerts,
// who sees it. The JSON is behind "Technical details" for the coordinator.

/** The sheet's section title style, shared with the review page's "Checks". */
export const sheetTitle = "text-meta font-semibold tracking-wide text-ink uppercase";

/** One row of the sheet: the title on the left, its content on the right (stacked on a phone). */
export function SheetSection({
  title,
  children,
  id,
  as: Heading = "h3",
}: {
  /** Words, or words with parts that keep their own case (item names inside the uppercase title). */
  title: ReactNode;
  children: ReactNode;
  id?: string;
  as?: "h2" | "h3" | "h4";
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-8"
    >
      <Heading id={id} className={`${sheetTitle} sm:w-56 sm:shrink-0 sm:pt-0.5`}>
        {title}
      </Heading>
      <div className="flex min-w-0 flex-col gap-2 sm:w-[min(40rem,100%)]">{children}</div>
    </section>
  );
}

/** One item's stages in order, each with the proof it needs. */
function StageTable({ item, people }: { item: Item; people: Person[] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-6 gap-y-1">
      {Object.entries(item.values).map(([key, rule]) => (
        <div key={key} className="contents">
          <dt className="text-body font-medium text-ink">{stateLabel(key)}</dt>
          <dd className="text-body text-ink-muted">{stageNeeds(key, rule, people)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Items that share exactly the same stages are listed together over one table. */
function groupItems(items: Block["items"]): { labels: string[]; item: Item }[] {
  const groups = new Map<string, { labels: string[]; item: Item }>();
  for (const item of Object.values(items)) {
    const key = JSON.stringify(item.values);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { labels: [item.label], item });
    else group.labels.push(item.label);
  }
  return [...groups.values()];
}

export function BlockSheet({ block, people, threads }: { block: Block; people: Person[]; threads: Thread[] }) {
  const sources = block.sources.map((id) => sourceWords(threads, id));
  const readable = sources.filter((s) => s.problem === null);
  const unreadable = sources.filter((s) => s.problem !== null);

  return (
    <div className="flex flex-col divide-y divide-dashed divide-line">
      <SheetSection title="The request">
        <p className="max-w-prose text-body text-ink">“{block.request}”</p>
      </SheetSection>

      <SheetSection title="Done when">
        <p className="max-w-prose text-body text-ink">{block.goal}</p>
        <p className="text-body text-ink-muted">→ {doneWhenWords(block)}</p>
      </SheetSection>

      {groupItems(block.items).map(({ labels, item }) => (
        <SheetSection
          key={labels.join("|")}
          // Item names keep their case: "iPhone app", not "IPHONE APP".
          title={
            <>
              What Hawk tracks: <span className="normal-case">{andList(labels)}</span>
            </>
          }
        >
          <StageTable item={item} people={people} />
        </SheetSection>
      ))}

      <SheetSection title="Doesn't count">
        {block.not_counted.length === 0 ? (
          <p className="text-body text-ink-muted">Nothing listed.</p>
        ) : (
          <ul className="flex list-disc flex-col gap-0.5 pl-5">
            {block.not_counted.map((rule) => (
              <li key={rule} className="max-w-prose text-body text-ink">
                {rule}
              </li>
            ))}
          </ul>
        )}
      </SheetSection>

      <SheetSection title="Where Hawk looks">
        {readable.length > 0 ? <p className="text-body text-ink">{readable.map((s) => s.label).join(" · ")}</p> : null}
        {unreadable.map((s) => (
          <p key={s.id} className="flex items-center gap-1.5 text-body font-medium text-blocked">
            <AlertTriangleIcon size={14} />
            {s.problem === "forbidden"
              ? `${s.label}: Hawk can't read this thread`
              : `${s.label}: this thread isn't in the chat`}
          </p>
        ))}
        <p className="text-body text-ink-muted">
          Whose messages count: {andList(block.people_who_count.map((id) => personName(people, id)))}
        </p>
      </SheetSection>

      <SheetSection title="Schedule">
        <p className="text-body text-ink">{scheduleWords(block.check_times)}</p>
        <p className="text-body text-ink">
          “Stuck” after {block.stuck_after_days} {block.stuck_after_days === 1 ? "day" : "days"} with no change
        </p>
        <p className="text-body text-ink">Stops when done, or at the end of {dateWords(block.expires_on)}</p>
      </SheetSection>

      <SheetSection title="Alerts">
        <p className="text-body text-ink">{block.alert_on.map(alertWords).join(" · ")}</p>
      </SheetSection>

      <SheetSection title="Who sees it">
        <p className="text-body text-ink">{andList(block.visible_to.map((id) => personName(people, id)))}</p>
      </SheetSection>
    </div>
  );
}

/** The raw JSON behind a closed toggle, for the coordinator (or when the version doesn't parse). */
export function TechnicalDetails({ json, open = false }: { json: string; open?: boolean }) {
  return (
    <details className="group" open={open}>
      <summary className="cursor-pointer text-body font-medium text-ink">Technical details (JSON)</summary>
      <pre className="mt-2 overflow-x-auto rounded-card border border-line bg-page p-3 font-mono text-meta text-ink">{json}</pre>
    </details>
  );
}
