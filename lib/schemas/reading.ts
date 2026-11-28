import { z } from "zod";
import { Id } from "./common";

// The AI reader's output contract (spec §9, R20, ADR 0006). Code validates
// the reader's raw output with these schemas; anything else is invalid.

/** One reading: an item, the value the message supports, and a quote from it. */
export const ReadingSchema = z.strictObject({
  item: Id,
  value: Id,
  quote: z.string().min(1),
});
export type Reading = z.infer<typeof ReadingSchema>;

/** The reader's whole output for one message; `readings` may be empty. */
export const ReadingsSchema = z.strictObject({
  readings: z.array(ReadingSchema),
});
export type Readings = z.infer<typeof ReadingsSchema>;
