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

/** One reading and its verdict; `block_version` is the version that produced it (R14). */
export const ObservationSchema = z.strictObject({
  message_id: Id,
  thread_id: Id,
  author_id: Id,
  timestamp: SgtTimestamp,
  block_version: z.number().int().positive(),
  item: Id,
  ai_value: z.string().min(1),
  stored_value: Id.nullable(),
  quote: z.string().min(1),
  link: z.string().min(1),
  verdict: VerdictSchema,
  reason: z.string().min(1).optional(),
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
