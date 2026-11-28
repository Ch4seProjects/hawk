import type { Block, ChatMessage } from "@/lib/schemas";
import type { AiInput } from "./types";

/**
 * Builds the AI's input for one message (R18, R19). Only the message's id
 * and text, the goal, each item's label and allowed values (the keys of its
 * `values`, in block order) and `not_counted`. Everything is copied, so the
 * result shares no arrays or objects with the block. The text is passed
 * through unchanged, as data.
 */
export function buildAiInput(message: ChatMessage, block: Block): AiInput {
  const items: AiInput["items"] = {};
  for (const [name, item] of Object.entries(block.items)) {
    items[name] = { label: item.label, allowed: Object.keys(item.values) };
  }
  return {
    message: { id: message.id, text: message.text },
    goal: block.goal,
    items,
    not_counted: [...block.not_counted],
  };
}
