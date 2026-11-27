import { z } from "zod";
import { SgtTimestamp } from "./common";

/** Spec §7 Clock (`data/state/clock.json`): the single simulated `now` (ADR 0009). */
export const ClockSchema = z.strictObject({
  now: SgtTimestamp,
});
export type Clock = z.infer<typeof ClockSchema>;
