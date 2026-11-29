// The AI reader interface (spec §9, ADR 0006, ADR 0031). The AI only reads:
// it gets one message as data plus what to look for, and returns raw output
// that code validates with `ReadingsSchema` (R20). Code decides everything.

/** What the AI sees for one message (R18): no author, time, thread or rules. */
export type AiInput = {
  message: { id: string; text: string };
  goal: string;
  items: Record<string, { label: string; allowed: string[] }>;
  not_counted: string[];
};

/** Token totals across every response a reader received. */
export type AiUsage = {
  calls: number;
  input_tokens: number;
  output_tokens: number;
};

/** Reads one message. Resolves raw, unvalidated output; may reject. */
export interface MessageReader {
  read(input: AiInput): Promise<unknown>;
  /** Totals so far; only readers that call a model have it. */
  usage?(): AiUsage;
}
