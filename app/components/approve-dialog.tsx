"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { approveAction } from "@/app/actions";
import { titleCase } from "@/app/components/format";
import { XIcon } from "@/app/components/icons";
import { primaryButton, secondaryButton } from "@/app/components/ui";

// "Approve" and its one confirm modal, a native <dialog> (spec §11, ADR
// 0035 §5). Confirming posts `approveAction`, which checks the role and lint
// again (R11) and goes back to the dashboard on success. A refusal closes the
// dialog and shows the reason beside the button.

export function ApproveDialog({
  blockId,
  version,
  liveVersion,
  blockTitle,
  before,
}: {
  /** Buttons shown left of "Approve" in the same row (e.g. "Reject"). */
  before?: ReactNode;
  blockId: string;
  version: number;
  /** The live version approval would stop, if any. */
  liveVersion: number | null;
  /** The block's title, for the one-line context in the description. */
  blockTitle: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(approveAction, null);
  const titleId = `approve-${blockId}-v${version}`;
  const descriptionId = `${titleId}-description`;
  // A general title, one line of context, then Cancel / Confirm (the "vM will stop" wording, ADR 0035 §5, stays in the context).
  const name = `“${titleCase(blockTitle)}”`;
  const description =
    liveVersion === null
      ? `v${version} of ${name} goes live.`
      : `v${version} of ${name} goes live and v${liveVersion} will stop.`;

  useEffect(() => {
    if (state?.ok === false) dialog.current?.close();
  }, [state]);

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {before}
        <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} className={primaryButton}>
          Approve
        </button>
      </div>
      {state?.ok === false ? (
        <p role="alert" className="max-w-prose text-right text-body font-medium text-blocked">
          {`Not approved: ${state.error ?? "unknown error"}`}
        </p>
      ) : null}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card border border-line bg-card p-0 text-ink shadow-lg backdrop:bg-ink/40"
      >
        <form action={action} className="flex flex-col">
          <input type="hidden" name="blockId" value={blockId} />
          <input type="hidden" name="version" value={version} />
          <div className="flex items-start gap-3 p-5">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <h2 id={titleId} className="text-card-title text-ink">
                Are you sure you want to approve this?
              </h2>
              <p id={descriptionId} className="text-body text-ink-muted">
                {description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className="-mt-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-well hover:text-ink"
            >
              <XIcon size={16} />
            </button>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "Approving…" : "Confirm"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
