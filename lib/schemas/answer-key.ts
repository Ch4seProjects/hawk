import { z } from "zod";
import { AlertTypeSchema, BlockStatusSchema } from "./block";
import { Id, SgtTimestamp } from "./common";
import { CheckRunSchema, VerdictSchema } from "./history";

// docs/answer-key.json, per check slot (ADR 0025, M1 plan §3.1). Shape only.

const Version = z.number().int().positive();

/** A block version event: created (Wed edit) or approved (by a manager). */
export const AnswerKeyEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("version_created"),
    version: Version,
    at: SgtTimestamp.optional(),
  }),
  z.strictObject({
    type: z.literal("version_approved"),
    version: Version,
    by: Id,
    at: SgtTimestamp.optional(),
  }),
]);
export type AnswerKeyEvent = z.infer<typeof AnswerKeyEventSchema>;

/** One expected reading and its verdict. `or_no_readings`: no reading also passes (M07). */
export const ExpectedObservationSchema = z.strictObject({
  message_id: Id,
  item: Id,
  verdict: VerdictSchema,
  stored_value: Id.optional(),
  reason: z.string().min(1).optional(),
  or_no_readings: z.boolean().optional(),
});
export type ExpectedObservation = z.infer<typeof ExpectedObservationSchema>;

/** An expected alert: type and item only; wording is M5. */
export const ExpectedAlertSchema = z.strictObject({
  type: AlertTypeSchema,
  item: Id.optional(),
});
export type ExpectedAlert = z.infer<typeof ExpectedAlertSchema>;

/** Expected outcome of one check slot. `block_version`, `stuck` and `check_status` are null when skipped. */
export const AnswerKeySlotSchema = z.strictObject({
  at: SgtTimestamp,
  run: z.boolean(),
  block_version: Version.nullable(),
  messages_read: z.array(Id),
  observations: z.array(ExpectedObservationSchema),
  no_reading_messages: z.array(Id),
  items_after: z.record(Id, Id),
  alerts: z.array(ExpectedAlertSchema),
  blocked_sources: z.array(Id),
  // The check run's status; null when the slot did not run (ADR 0030).
  check_status: CheckRunSchema.shape.status.nullable(),
  missed_checks_new: z.array(SgtTimestamp),
  stuck: z.boolean().nullable(),
  status_after: BlockStatusSchema,
  events_after: z.array(AnswerKeyEventSchema),
});
export type AnswerKeySlot = z.infer<typeof AnswerKeySlotSchema>;

/** The whole answer key for one block. */
export const AnswerKeySchema = z.strictObject({
  block_id: Id,
  start: SgtTimestamp,
  start_events: z.array(AnswerKeyEventSchema),
  slots: z.array(AnswerKeySlotSchema),
});
export type AnswerKey = z.infer<typeof AnswerKeySchema>;
