"use client";

import { useActionState, useEffect, useRef } from "react";
import { approveAction } from "@/app/actions";
import { CheckIcon } from "@/app/components/icons";
import { primaryButton, secondaryButton } from "@/app/components/ui";

// "Approve vN" and its one confirm modal, a native <dialog> (spec §11, ADR
// 0035 §5). Confirming posts `approveAction`, which checks the role and lint
// again (R11) and goes back to the dashboard on success. A refusal closes the
// dialog and shows the reason beside the button.

export function ApproveDialog({
  blockId,
  version,
  liveVersion,
}: {
  blockId: string;
  version: number;
  /** The live version approval would stop, if any. */
  liveVersion: number | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(approveAction, null);
  const label = `Approve v${version}`;
  const question =
    liveVersion === null ? `Approve v${version}? It will go live.` : `Approve v${version}? v${liveVersion} will stop.`;
  const titleId = `approve-${blockId}-v${version}`;

  useEffect(() => {
    if (state?.ok === false) dialog.current?.close();
  }, [state]);

  return (
    <div className="flex flex-col gap-2">
      <div>
        <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} className={primaryButton}>
          <CheckIcon />
          {label}
        </button>
      </div>
      {state?.ok === false ? (
        <p role="alert" className="max-w-prose text-body font-medium text-blocked">
          {`Not approved: ${state.error ?? "unknown error"}`}
        </p>
      ) : null}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-md rounded-card border border-line bg-card p-4 text-ink backdrop:bg-ink/40"
      >
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="blockId" value={blockId} />
          <input type="hidden" name="version" value={version} />
          <h2 id={titleId} className="text-card-title text-ink">
            {question}
          </h2>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "Approving…" : label}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
