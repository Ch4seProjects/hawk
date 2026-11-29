"use client";

import { useActionState, useRef, useState } from "react";
import { rejectAction } from "@/app/actions";
import { XIcon } from "@/app/components/icons";
import { primaryButton, secondaryButton } from "@/app/components/ui";
import { REJECTION_REASON_MAX } from "@/lib/schemas/block";

// "Reject" and its confirm modal, beside "Approve" on the review page (R39).
// Confirming posts `rejectAction`, which checks the role, the status and the
// reason again on the server, sends the version in review back to draft with
// the reason the coordinator sees, and goes back to the dashboard. The live
// version keeps running. A refusal keeps the dialog open with the reason
// inside it, so the typed text is not lost.

export function RejectDialog({ blockId, version }: { blockId: string; version: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(rejectAction, null);
  // Controlled, so the manager's text survives a refused send-back.
  const [reason, setReason] = useState("");
  const titleId = `reject-${blockId}-v${version}`;
  const reasonId = `${titleId}-reason`;
  const hintId = `${titleId}-hint`;
  const errorId = `${titleId}-error`;
  const refused = state?.ok === false;

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} className={secondaryButton}>
        Reject
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card border border-line bg-card p-0 text-ink shadow-lg backdrop:bg-ink/40"
      >
        <form action={action} className="flex flex-col">
          <input type="hidden" name="blockId" value={blockId} />
          <input type="hidden" name="version" value={version} />
          <div className="flex items-start gap-3 p-5">
            <h2 id={titleId} className="min-w-0 flex-1 text-card-title text-ink">
              Send this back to the coordinator?
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close"
              className="-mt-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-well hover:text-ink"
            >
              <XIcon size={16} />
            </button>
          </div>
          <div className="flex flex-col gap-1.5 px-5 pb-5">
            <label htmlFor={reasonId} className="text-body font-medium text-ink">
              Reason
            </label>
            <textarea
              id={reasonId}
              name="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              maxLength={REJECTION_REASON_MAX}
              rows={3}
              placeholder="What should the coordinator change?"
              aria-describedby={refused ? `${hintId} ${errorId}` : hintId}
              className="rounded-card border border-line bg-page px-3 py-2 text-body text-ink placeholder:text-ink-muted"
            />
            <p id={hintId} className="text-meta text-ink-muted">
              The coordinator sees this on the block.
            </p>
            {refused ? (
              <p id={errorId} role="alert" className="max-w-prose text-body font-medium text-blocked">
                {`Not sent back: ${state.error ?? "unknown error"}`}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "Sending back…" : "Reject"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
