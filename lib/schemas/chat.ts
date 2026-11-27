import { z } from "zod";
import { Id, SgtTimestamp } from "./common";

/** Spec §7 People. */
export const PersonSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  role: z.enum(["manager", "coordinator", "dev_lead", "developer"]),
  in_chat: z.boolean(),
  uses_hawk: z.boolean(),
});
export type Person = z.infer<typeof PersonSchema>;

/** Spec §7 Threads; `access` marks threads the reader may not read (ADR 0024). */
export const ThreadSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  access: z.enum(["allowed", "forbidden"]),
});
export type Thread = z.infer<typeof ThreadSchema>;

/** Spec §7/§12 chat message. */
export const MessageSchema = z.strictObject({
  id: Id,
  thread_id: Id,
  author_id: Id,
  timestamp: SgtTimestamp,
  text: z.string().min(1),
});
export type ChatMessage = z.infer<typeof MessageSchema>;
