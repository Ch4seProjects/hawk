import type { StepAlert } from "@/lib/dev";
import type { LintReason } from "@/lib/lint";

// Shapes the Server Actions in app/actions.ts return to client components.
// Kept apart because a "use server" file may export only async functions.

/** Where a dev step was started: the dev panel, or a card's "Run check now" (its block id). */
export type DevSource = "panel" | (string & {});

/** The dev panel's `useActionState` state: the last step's new alerts (the toasts) or its refusal. */
export type DevActionState = {
  /** Counts steps on this page, so each step's toasts get their own keys. */
  seq: number;
  /** Only the alerts the last step appended that the viewer may see (R38). */
  alerts: StepAlert[];
  /** A refused step's plain message (e.g. "No live block: …"), else null. */
  error: string | null;
  source: DevSource | null;
};

export const INITIAL_DEV_STATE: DevActionState = { seq: 0, alerts: [], error: null, source: null };

/** What the edit, approve and send-back actions return (approve and send back redirect to `/` on success instead). */
export type ActionResult = {
  ok: boolean;
  error?: string;
  /** The saved version (save only). */
  version?: number;
  /** Lint reasons for the saved draft (save only); shown, not required (R12). */
  lint?: LintReason[];
};
