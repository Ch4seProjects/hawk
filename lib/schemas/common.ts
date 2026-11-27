import { z } from "zod";

/**
 * ISO 8601 timestamp in Singapore time. Every stored timestamp must end in
 * exactly `+08:00` (ADR 0010); zod's built-in rejects impossible dates.
 */
export const SgtTimestamp = z.iso
  .datetime({ offset: true })
  .refine((value) => value.endsWith("+08:00"), {
    message: "Timestamp must end in +08:00 (Asia/Singapore)",
  });

/** Calendar date as `YYYY-MM-DD`; zod's built-in rejects impossible dates. */
export const IsoDate = z.iso.date();

/** A non-empty identifier (person, thread, message, block). */
export const Id = z.string().min(1);
