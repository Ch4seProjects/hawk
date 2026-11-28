import { z } from "zod";
import { AlertTypeSchema } from "./block";
import { Id, SgtTimestamp } from "./common";

// Spec §7 History: shape only (ADR 0023). Every timestamp is SgtTimestamp (ADR 0010).

/** Where a value came from: the message that proved it. */
export const ProofRefSchema = z.strictObject({
  message_id: Id,
  thread_id: Id,
  author_id: Id,
  timestamp: SgtTimestamp,
  quote: z.string().min(1),
  link: z.string().min(1),
});
export type ProofRef = z.infer<typeof ProofRefSchema>;

/**
 * Current state of one item: an allowed value or `not_recorded`.
 * `since` is required and null until something is recorded (R34).
 */
export const ItemStateSchema = z.strictObject({
  value: Id,
  since: SgtTimestamp.nullable(),
  proof: ProofRefSchema.optional(),
  /** R29 proof fingerprint of `value`, set whenever a value is stored (ADR 0032). */
  fingerprint: z.string().min(1).optional(),
});
export type ItemState = z.infer<typeof ItemStateSchema>;

/** What code decided about one reading. */
export const VerdictSchema = z.enum([
  "accepted",
  "duplicate",
  "downgraded_to_claimed",
  "rejected",
  "unclear",
]);
export type Verdict = z.infer<typeof VerdictSchema>;

/** Reason recorded when the AI's output fails `ReadingsSchema` (R20, ADR 0031). */
export const INVALID_AI_OUTPUT = "invalid_ai_output";

/**
 * One reading and its verdict; `block_version` is the version that produced it (R14).
 * `item`, `ai_value` and `quote` are null only for an invalid AI output (R20,
 * ADR 0031): then the verdict is `unclear` and nothing is stored. The keys are
 * always required.
 */
export const ObservationSchema = z
  .strictObject({
    message_id: Id,
    thread_id: Id,
    author_id: Id,
    timestamp: SgtTimestamp,
    block_version: z.number().int().positive(),
    item: Id.nullable(),
    ai_value: z.string().min(1).nullable(),
    stored_value: Id.nullable(),
    quote: z.string().min(1).nullable(),
    link: z.string().min(1),
    verdict: VerdictSchema,
    reason: z.string().min(1).optional(),
  })
  .superRefine((obs, ctx) => {
    const readingKeys = ["item", "ai_value", "quote"] as const;
    if (obs.reason === INVALID_AI_OUTPUT) {
      if (obs.verdict !== "unclear") {
        ctx.addIssue({ code: "custom", path: ["verdict"], message: "invalid_ai_output must be unclear." });
      }
      for (const key of [...readingKeys, "stored_value"] as const) {
        if (obs[key] !== null) {
          ctx.addIssue({ code: "custom", path: [key], message: `invalid_ai_output must have ${key} null.` });
        }
      }
      return;
    }
    for (const key of readingKeys) {
      if (obs[key] === null) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} may be null only for invalid_ai_output.` });
      }
    }
  });
export type Observation = z.infer<typeof ObservationSchema>;

/** One check that ran. */
export const CheckRunSchema = z.strictObject({
  at: SgtTimestamp,
  block_version: z.number().int().positive(),
  status: z.enum(["ok", "partial"]),
  blocked_sources: z.array(Id),
});
export type CheckRun = z.infer<typeof CheckRunSchema>;

/** A slot that did not run, and when that was noticed. */
export const MissedCheckSchema = z.strictObject({
  slot: SgtTimestamp,
  detected_at: SgtTimestamp,
});
export type MissedCheck = z.infer<typeof MissedCheckSchema>;

/** One alert sent to the watcher. */
export const AlertSchema = z.strictObject({
  at: SgtTimestamp,
  type: AlertTypeSchema,
  item: Id.optional(),
  text: z.string().min(1),
  observation_ref: Id.optional(),
});
export type Alert = z.infer<typeof AlertSchema>;

/** Spec §7 History for one block; append-only, written by code only. */
export const HistorySchema = z.strictObject({
  block_id: Id,
  last_seen: z.record(Id, Id.nullable()),
  items: z.record(Id, ItemStateSchema),
  observations: z.array(ObservationSchema),
  checks: z.array(CheckRunSchema),
  missed_checks: z.array(MissedCheckSchema),
  alerts: z.array(AlertSchema),
});
export type History = z.infer<typeof HistorySchema>;
