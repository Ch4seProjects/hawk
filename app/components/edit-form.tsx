"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveEditAction } from "@/app/actions";
import { LintResult } from "@/app/components/lint-result";
import { HistoryIcon } from "@/app/components/icons";
import { primaryButton, secondaryButton } from "@/app/components/ui";

// The edit page's form (R12, spec §11 Edit and approve): the draft as JSON,
// saved through `saveEditAction`, which checks the role, the JSON and the
// version again on the server. Lint reasons are shown, not required: the gate
// is at approval. Works without JavaScript (the action posts the form).

export function EditForm({ blockId, initialJson }: { blockId: string; initialJson: string }) {
  const [state, action, pending] = useActionState(saveEditAction, null);
  // Controlled, so the coordinator's text survives a refused save.
  const [json, setJson] = useState(initialJson);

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

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="blockId" value={blockId} />
      <label htmlFor="block-json" className="text-list-heading text-ink">
        Block JSON
      </label>
      <textarea
        id="block-json"
        name="json"
        value={json}
        onChange={(event) => setJson(event.target.value)}
        rows={28}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-describedby={state?.ok === false ? "save-error" : undefined}
        className="w-full rounded-card border border-line bg-card p-3 font-mono text-meta text-ink"
      />
      {state?.ok === false ? (
        <div id="save-error" role="alert" className="flex flex-col gap-2 rounded-card border border-line bg-card p-4">
          <p className="max-w-prose text-body font-medium text-blocked">{`Not saved: ${state.error ?? "unknown error"}`}</p>
          {state.lint !== undefined && state.lint.length > 0 ? <LintResult reasons={state.lint} /> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={primaryButton}>
          Save new version
        </button>
        <span aria-live="polite" className="text-meta text-ink-muted">
          {pending ? "Saving…" : ""}
        </span>
      </div>
    </form>
  );
}
