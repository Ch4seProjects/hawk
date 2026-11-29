"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, type ReactNode } from "react";
import { saveEditAction } from "@/app/actions";
import { SheetSection } from "@/app/components/block-sheet";
import {
  fromDraft,
  keyToName,
  newUid,
  toDraft,
  type BlockForm,
  type ItemForm,
  type StageForm,
} from "@/app/components/block-form";
import { alertWords, personName } from "@/app/components/block-words";
import { AlertTriangleIcon, HistoryIcon, XIcon } from "@/app/components/icons";
import { LintResult } from "@/app/components/lint-result";
import { iconButton, primaryButton, secondaryButton, textField, toggleChip } from "@/app/components/ui";
import { lintBlock } from "@/lib/lint";
import { AlertTypeSchema, type Person, type Thread } from "@/lib/schemas";

// The edit page's form (R12, spec §11 Edit and approve): the block as real
// fields for a non-technical coordinator, in the review sheet's sections and
// order, so what Leo edits looks like what Maya approves. On save the fields
// become the draft JSON (`toDraft`), posted to `saveEditAction`, which checks
// the role, the JSON and the version again on the server. Lint runs live on the
// same draft and is shown, not required: the gate is at approval.

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const checkbox = "size-4 shrink-0 accent-ink";

/** `list` with `value` added at the end, or removed if it was there. */
const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

const newStage = (name: string): StageForm => ({
  uid: newUid("stage"),
  name,
  needsLink: false,
  needsLogin: false,
  onlyBy: [],
  keepRequires: true,
  keepAuthorIn: false,
});

function SubLabel({ children }: { children: ReactNode }) {
  return <p className="text-meta font-semibold text-ink-muted">{children}</p>;
}

/** One item: its name, its stages with the proof each needs, add/remove. */
function ItemEditor({
  item,
  index,
  people,
  onChange,
  onRemove,
}: {
  item: ItemForm;
  index: number;
  people: Person[];
  onChange: (item: ItemForm) => void;
  onRemove: () => void;
}) {
  const setStage = (uid: string, change: Partial<StageForm>) =>
    onChange({ ...item, stages: item.stages.map((s) => (s.uid === uid ? { ...s, ...change } : s)) });
  const itemName = item.label.trim() || `Item ${index + 1}`;
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line p-3">
      <div className="flex items-center gap-2">
        <input
          aria-label={`Item ${index + 1} name`}
          value={item.label}
          onChange={(e) => onChange({ ...item, label: e.target.value })}
          placeholder="e.g. iPhone app"
          className={`${textField} font-medium`}
        />
        <button type="button" onClick={onRemove} aria-label={`Remove ${itemName}`} className={iconButton}>
          <XIcon size={16} />
        </button>
      </div>
      <SubLabel>Stages, in order, and the proof each needs</SubLabel>
      <ul className="flex flex-col divide-y divide-dashed divide-line">
        {item.stages.map((stage, s) => {
          const stageName = stage.name.trim() || `stage ${s + 1}`;
          return (
            <li key={stage.uid} className="flex flex-col gap-2 py-2 first:pt-0 last:pb-0">
              <div className="flex items-center gap-2">
                <input
                  aria-label={`${itemName}: stage ${s + 1} name`}
                  value={stage.name}
                  onChange={(e) => setStage(stage.uid, { name: e.target.value })}
                  placeholder="e.g. access ready"
                  className={textField}
                />
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...item,
                      stages: item.stages.filter((x) => x.uid !== stage.uid),
                      doneAt: item.doneAt === stage.uid ? "" : item.doneAt,
                    })
                  }
                  aria-label={`Remove ${itemName} stage ${stageName}`}
                  className={iconButton}
                >
                  <XIcon size={16} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-body text-ink">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className={checkbox}
                    checked={stage.needsLink}
                    onChange={(e) => setStage(stage.uid, { needsLink: e.target.checked })}
                  />
                  needs a link
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className={checkbox}
                    checked={stage.needsLogin}
                    onChange={(e) => setStage(stage.uid, { needsLogin: e.target.checked })}
                  />
                  needs a login
                </label>
                <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Who can set ${stageName}`}>
                  <span className="text-ink-muted">only:</span>
                  {people.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      aria-pressed={stage.onlyBy.includes(person.id)}
                      onClick={() => setStage(stage.uid, { onlyBy: toggle(stage.onlyBy, person.id) })}
                      className={toggleChip(stage.onlyBy.includes(person.id))}
                    >
                      {person.name}
                    </button>
                  ))}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <div>
        <button
          type="button"
          onClick={() => onChange({ ...item, stages: [...item.stages, newStage("")] })}
          className={secondaryButton}
        >
          + Add stage
        </button>
      </div>
    </div>
  );
}

/** A list of one-line texts with remove buttons and an add button ("Doesn't count", check times). */
function TextList({
  values,
  onChange,
  label,
  addLabel,
  type = "text",
  placeholder,
}: {
  values: string[];
  onChange: (values: string[]) => void;
  label: (index: number) => string;
  addLabel: string;
  type?: "text" | "time";
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            type={type}
            aria-label={label(index)}
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(values.map((v, i) => (i === index ? e.target.value : v)))}
            className={type === "time" ? `${textField} w-36` : textField}
          />
          <button
            type="button"
            onClick={() => onChange(values.filter((_, i) => i !== index))}
            aria-label={`Remove ${label(index)}`}
            className={iconButton}
          >
            <XIcon size={16} />
          </button>
        </div>
      ))}
      <div>
        <button type="button" onClick={() => onChange([...values, type === "time" ? "09:00" : ""])} className={secondaryButton}>
          {addLabel}
        </button>
      </div>
    </div>
  );
}

/** Checkboxes for a list of ids, keeping the list's order (new ones go last). */
function CheckList({
  options,
  selected,
  onChange,
  label,
}: {
  options: { id: string; label: ReactNode }[];
  selected: string[];
  onChange: (selected: string[]) => void;
  label: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.id} className="flex items-center gap-2 text-body text-ink">
          <input
            type="checkbox"
            className={checkbox}
            checked={selected.includes(option.id)}
            onChange={() => onChange(toggle(selected, option.id))}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export function EditForm({
  blockId,
  initialJson,
  nowIso,
  people,
  threads,
  intro,
}: {
  blockId: string;
  /** The starting draft's JSON (the latest version as the next draft, or the Wednesday edit). */
  initialJson: string;
  /** The simulated time, for live lint (R2 expiry). */
  nowIso: string;
  people: Person[];
  threads: Thread[];
  /** Any send-back note or demo note, shown at the top of the scrolling region. */
  intro?: ReactNode;
}) {
  const [state, action, pending] = useActionState(saveEditAction, null);
  const [form, setForm] = useState<BlockForm>(() => {
    try {
      return fromDraft(JSON.parse(initialJson));
    } catch {
      return fromDraft({});
    }
  });
  const set = (change: Partial<BlockForm>) => setForm((f) => ({ ...f, ...change }));
  const setItem = (uid: string, item: ItemForm) => set({ items: form.items.map((i) => (i.uid === uid ? item : i)) });

  const draft = useMemo(() => toDraft(form), [form]);
  const json = useMemo(() => JSON.stringify(draft, null, 2), [draft]);
  const lint = useMemo(() => lintBlock(draft, { now: new Date(nowIso), people }), [draft, nowIso, people]);

  if (state?.ok === true) {
    return (
      <section role="status" aria-labelledby="saved" className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
        <h2 id="saved" className="text-card-title text-ink">
          {`Saved as v${state.version ?? "?"}, waiting for approval`}
        </h2>
        <LintResult reasons={state.lint ?? []} />
        {(state.lint ?? []).length > 0 ? (
          <p className="max-w-prose text-body text-ink-muted">The manager can approve it only once lint has no problems.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Link href="/" className={secondaryButton}>
            Back to dashboard
          </Link>
          <Link href={`/blocks/${blockId}`} className={secondaryButton}>
            <HistoryIcon />
            History
          </Link>
        </div>
      </section>
    );
  }

  const request = typeof form.base.request === "string" ? form.base.request : "";
  const hawkUsers = people.filter((p) => p.uses_hawk || form.visibleTo.includes(p.id));
  const unknownSources = form.sources.filter((id) => !threads.some((t) => t.id === id));

  return (
    <form action={action} className="flex flex-col gap-6 tall:min-h-0 tall:flex-1">
      <input type="hidden" name="blockId" value={blockId} />
      <input type="hidden" name="json" value={json} />

      {/* When the window is wide and tall enough (`tall`) this region scrolls and the Save row below stays in view (ADR 0036). */}
      <div
        role="region"
        aria-label="Block fields and checks"
        tabIndex={0}
        className="relative flex flex-col gap-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink tall:min-h-0 tall:flex-1 tall:overflow-y-auto"
      >
        {intro}

        <section aria-labelledby="edit-fields" className="flex flex-col divide-y divide-dashed divide-line rounded-card border border-line bg-card p-4">
          {/* Keeps the heading order H1 → H2 → H3 for screen readers; the section titles are the visible headings. */}
          <h2 id="edit-fields" className="sr-only">
            Block fields
          </h2>
          <SheetSection title="Title">
            <input
              aria-label="Title"
              value={form.title}
              maxLength={60}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="e.g. Mobile apps test readiness"
              className={textField}
            />
          </SheetSection>

          <SheetSection title="The request">
            <p className="max-w-prose text-body text-ink">“{request}”</p>
            <p className="text-meta text-ink-muted">The request is kept as the manager wrote it.</p>
          </SheetSection>

          <SheetSection title="Done when">
            <textarea
              aria-label="Done when (goal)"
              value={form.goal}
              rows={3}
              onChange={(e) => set({ goal: e.target.value })}
              placeholder="Say exactly what must be true."
              className={textField}
            />
            {form.items.map((item, index) => (
              <label key={item.uid} className="flex flex-wrap items-center gap-2 text-body text-ink">
                <span>{`${item.label.trim() || `Item ${index + 1}`} must be`}</span>
                <select
                  value={item.doneAt}
                  onChange={(e) => setItem(item.uid, { ...item, doneAt: e.target.value })}
                  className="rounded-full border border-line bg-card px-2 py-1 text-body text-ink"
                >
                  <option value="">not needed for done</option>
                  {item.stages.map((stage, s) => (
                    <option key={stage.uid} value={stage.uid}>
                      {stage.name.trim() || `stage ${s + 1}`}
                    </option>
                  ))}
                  {item.doneAt.startsWith("missing:") ? (
                    <option value={item.doneAt}>{`${keyToName(item.doneAt.slice("missing:".length))} (not a stage)`}</option>
                  ) : null}
                </select>
              </label>
            ))}
            {form.doneOther.map((entry, index) => (
              <p key={`${entry.item}-${index}`} className="flex flex-wrap items-center gap-2 text-body text-ink">
                <AlertTriangleIcon size={14} className="text-blocked" />
                {`“${keyToName(entry.item)}” must be ${keyToName(entry.is)}: Hawk doesn't track that item`}
                <button
                  type="button"
                  onClick={() => set({ doneOther: form.doneOther.filter((_, i) => i !== index) })}
                  aria-label={`Remove the done rule for ${keyToName(entry.item)}`}
                  className={iconButton}
                >
                  <XIcon size={16} />
                </button>
              </p>
            ))}
          </SheetSection>

          <SheetSection title="What Hawk tracks">
            {form.items.map((item, index) => (
              <ItemEditor
                key={item.uid}
                item={item}
                index={index}
                people={people}
                onChange={(next) => setItem(item.uid, next)}
                onRemove={() => set({ items: form.items.filter((i) => i.uid !== item.uid) })}
              />
            ))}
            <div>
              <button
                type="button"
                onClick={() =>
                  set({
                    items: [
                      ...form.items,
                      { uid: newUid("item"), key: "", label: "", stages: [newStage("not started"), newStage("done")], doneAt: "" },
                    ],
                  })
                }
                className={secondaryButton}
              >
                + Add item
              </button>
            </div>
          </SheetSection>

          <SheetSection title="Doesn't count">
            <TextList
              values={form.notCounted}
              onChange={(notCounted) => set({ notCounted })}
              label={(i) => `Doesn't count ${i + 1}`}
              addLabel="+ Add"
              placeholder="e.g. a build still processing"
            />
          </SheetSection>

          <SheetSection title="Where Hawk looks">
            <CheckList
              label="Threads Hawk reads"
              selected={form.sources}
              onChange={(sources) => set({ sources })}
              options={[
                ...threads.map((t) => ({
                  id: t.id,
                  label:
                    t.access === "forbidden" ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        {t.name}
                        <span className="flex items-center gap-1 font-medium text-blocked">
                          <AlertTriangleIcon size={14} />
                          Hawk can&apos;t read this thread
                        </span>
                      </span>
                    ) : (
                      t.name
                    ),
                })),
                ...unknownSources.map((id) => ({
                  id,
                  label: (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {id}
                      <span className="flex items-center gap-1 font-medium text-blocked">
                        <AlertTriangleIcon size={14} />
                        not a thread in the chat
                      </span>
                    </span>
                  ),
                })),
              ]}
            />
            <SubLabel>Whose messages count</SubLabel>
            <CheckList
              label="Whose messages count"
              selected={form.peopleWhoCount}
              onChange={(peopleWhoCount) => set({ peopleWhoCount })}
              options={people.map((p) => ({ id: p.id, label: p.name }))}
            />
          </SheetSection>

          <SheetSection title="Schedule">
            <SubLabel>Check on</SubLabel>
            <div role="group" aria-label="Check days" className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day, i) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={form.days.includes(i + 1)}
                  onClick={() => set({ days: toggle(form.days, i + 1).sort((a, b) => a - b) })}
                  className={toggleChip(form.days.includes(i + 1))}
                >
                  {day}
                </button>
              ))}
            </div>
            <SubLabel>At (Singapore time)</SubLabel>
            <TextList
              type="time"
              values={form.times}
              onChange={(times) => set({ times })}
              label={(i) => `Check time ${i + 1}`}
              addLabel="+ Add time"
            />
            <label className="flex flex-wrap items-center gap-2 text-body text-ink">
              “Stuck” after
              <input
                type="number"
                min={0}
                value={form.stuckAfterDays}
                onChange={(e) => set({ stuckAfterDays: e.target.value })}
                className={`${textField} w-20`}
              />
              days with no change (0 = off)
            </label>
            <label className="flex flex-wrap items-center gap-2 text-body text-ink">
              Stops when done, or at the end of
              <input
                type="date"
                value={form.expiresOn}
                onChange={(e) => set({ expiresOn: e.target.value })}
                className={`${textField} w-44`}
              />
            </label>
          </SheetSection>

          <SheetSection title="Alerts">
            <CheckList
              label="Alerts"
              selected={form.alertOn}
              onChange={(alertOn) => set({ alertOn })}
              options={AlertTypeSchema.options.map((type) => ({ id: type, label: alertWords(type) }))}
            />
          </SheetSection>

          <SheetSection title="Who sees it">
            <CheckList
              label="Who sees it"
              selected={form.visibleTo}
              onChange={(visibleTo) => set({ visibleTo })}
              options={hawkUsers.map((p) => ({ id: p.id, label: personName(people, p.id) }))}
            />
          </SheetSection>
        </section>

        <div className="rounded-card border border-line bg-card p-4">
          <SheetSection title="Checks" id="edit-checks" as="h2">
            <LintResult reasons={lint} />
            {lint.length > 0 ? (
              <p className="max-w-prose text-meta text-ink-muted">You can still save; the manager can approve only once there are no problems.</p>
            ) : null}
          </SheetSection>
        </div>
      </div>

      {/* Save sits last, bottom right, always in view; a refusal shows at the far left of the same row. */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
        {state?.ok === false ? (
          <p role="alert" className="mr-auto max-w-prose text-body font-medium text-blocked">{`Not saved: ${state.error ?? "unknown error"}`}</p>
        ) : null}
        <span aria-live="polite" className="text-meta text-ink-muted">
          {pending ? "Saving…" : ""}
        </span>
        <button type="submit" disabled={pending} className={primaryButton}>
          Save new version
        </button>
      </div>
    </form>
  );
}
