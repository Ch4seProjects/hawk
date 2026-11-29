import { z } from "zod";
import { Id, IsoDate, SgtTimestamp } from "./common";

// Shape only (ADR 0023): types, enums, literals and required fields.
// R2–R8 semantics belong to lint, which reads the raw JSON.

/** Proof rule for one item value (ADR 0019); `requires` entries per ADR 0018. */
export const ProofRuleSchema = z.strictObject({
  requires: z.array(z.enum(["url", "login"])).optional(),
  author_in: z.array(Id).optional(),
});
export type ProofRule = z.infer<typeof ProofRuleSchema>;

/** An item; the keys of `values` are its allowed list (ADR 0019). */
export const ItemSchema = z.strictObject({
  label: z.string().min(1),
  values: z.record(Id, ProofRuleSchema),
});
export type Item = z.infer<typeof ItemSchema>;

/** Structured done condition; only `all` in this build (ADR 0011). */
export const DoneWhenSchema = z.strictObject({
  all: z
    .array(
      z.strictObject({
        item: Id,
        is: Id,
      }),
    )
    .min(1),
});
export type DoneWhen = z.infer<typeof DoneWhenSchema>;

/** Spec §8 R36: the six alert events; `expired` added by ADR 0033. */
export const AlertTypeSchema = z.enum([
  "value_changed",
  "claim_without_proof",
  "source_blocked",
  "check_missed",
  "done",
  "expired",
]);
export type AlertType = z.infer<typeof AlertTypeSchema>;

/** Spec §7 Block status. */
export const BlockStatusSchema = z.enum(["draft", "in_review", "live", "paused", "stopped"]);
export type BlockStatus = z.infer<typeof BlockStatusSchema>;

/** Spec §7 `stop_reason`. */
export const StopReasonSchema = z.enum(["done", "expired", "superseded", "manual"]);
export type StopReason = z.infer<typeof StopReasonSchema>;

/**
 * Check slots: weekday numbers and times (Asia/Singapore). Shape only;
 * valid day numbers and `HH:MM` times are lint's job (R8, ADR 0023).
 */
export const CheckTimesSchema = z.strictObject({
  days: z.array(z.number().int()),
  times: z.array(z.string()),
});
export type CheckTimes = z.infer<typeof CheckTimesSchema>;

/** R39: the longest reason a manager can give when sending a version back. */
export const REJECTION_REASON_MAX = 280;

/**
 * R39: who sent a version in review back to draft, when (`+08:00`) and why.
 * The reason is 1–280 characters after trimming; it is checked, not changed.
 */
export const RejectionSchema = z.strictObject({
  by: Id,
  at: SgtTimestamp,
  reason: z.string().refine((reason) => {
    const length = reason.trim().length;
    return length >= 1 && length <= REJECTION_REASON_MAX;
  }, `Reason must be 1–${REJECTION_REASON_MAX} characters after trimming`),
});
export type Rejection = z.infer<typeof RejectionSchema>;

/**
 * Spec §7 Block; every field is required (nullable ones may be null) except
 * `rejection` (R39), which only a sent-back `draft` carries.
 * `approved_by` and `approved_at` are both null or both set, so an approved
 * block always has a go-live time (R10, R33; ADR 0034).
 */
export const BlockSchema = z
  .strictObject({
    id: Id,
    version: z.number().int().positive(),
    request: z.string().min(1),
    requested_by: Id,
    status: BlockStatusSchema,
    approved_by: Id.nullable(),
    approved_at: SgtTimestamp.nullable(),
    visible_to: z.array(Id),
    /** Card title, 1–60 characters, not only whitespace; written by the coordinator, approved with the block (ADR 0035). */
    title: z
      .string()
      .min(1)
      .max(60)
      .refine((title) => title.trim() !== "", { message: "Title must not be only whitespace" }),
    goal: z.string().min(1),
    not_counted: z.array(z.string().min(1)),
    sources: z.array(z.string().min(1)),
    people_who_count: z.array(Id),
    items: z.record(Id, ItemSchema),
    done_when: DoneWhenSchema,
    alert_on: z.array(AlertTypeSchema),
    check_times: CheckTimesSchema,
    stuck_after_days: z.number().int().nonnegative(),
    stop_when: z.literal("done_or_expired"),
    expires_on: IsoDate,
    stop_reason: StopReasonSchema.nullable(),
    rejection: RejectionSchema.optional(),
  })
  .refine((block) => (block.approved_by === null) === (block.approved_at === null), {
    message: "`approved_by` and `approved_at` must be both null or both set.",
    path: ["approved_at"],
  })
  .refine((block) => block.rejection === undefined || block.status === "draft", {
    message: "Only a draft can carry a `rejection` (R39).",
    path: ["rejection"],
  });
export type Block = z.infer<typeof BlockSchema>;
