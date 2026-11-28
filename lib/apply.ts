import { alertText, type ChangeAlertEvent } from "@/lib/alerts";
import { checkReading, type CheckResult } from "@/lib/checks";
import {
  INVALID_AI_OUTPUT,
  ReadingsSchema,
  type Alert,
  type Block,
  type ChatMessage,
  type DoneWhen,
  type ItemState,
  type Observation,
  type Person,
  type Reading,
} from "@/lib/schemas";
import { toSgtIso } from "@/lib/sgt";

// Applies one message's AI output (spec §8 R20, R22–R29, R34, R36, R37;
// ADR 0031–0033). The AI only reads; code decides here. Pure: no I/O, the
// time comes in as `now`, and the inputs are never changed. The `done`
// alert (R31) is the worker's: `isDone` only answers the question.

const NOT_RECORDED = "not_recorded";
const CLAIMED = "claimed";

export type ApplyInput = {
  block: Block;
  people: Person[];
  /** Item states before this message. */
  items: Record<string, ItemState>;
  message: ChatMessage;
  /** The reader's raw output, validated here with `ReadingsSchema` (R20). */
  output: unknown;
  now: Date;
};

export type ApplyResult = {
  items: Record<string, ItemState>;
  observations: Observation[];
  alerts: Alert[];
};

/** Every block item `not_recorded`, `since` null (R34). */
export function emptyItems(block: Block): Record<string, ItemState> {
  return Object.fromEntries(
    Object.keys(block.items).map((name): [string, ItemState] => [name, { value: NOT_RECORDED, since: null }]),
  );
}

/** R31: every `done_when.all` item is present with its `is` value. */
export function isDone(doneWhen: DoneWhen, items: Record<string, ItemState>): boolean {
  return doneWhen.all.every(
    (condition) => Object.hasOwn(items, condition.item) && items[condition.item]?.value === condition.is,
  );
}

/** `/threads/<thread_id>#<message_id>` (ADR 0033). */
function linkTo(message: ChatMessage): string {
  return `/threads/${message.thread_id}#${message.id}`;
}

/** The item's state, own keys only; undefined means not recorded. */
function stateOf(items: Record<string, ItemState>, item: string): ItemState | undefined {
  return Object.hasOwn(items, item) ? items[item] : undefined;
}

/** R36: which alert a verdict raises, before `alert_on` filtering. */
function alertTypeFor(result: CheckResult, previous: string): ChangeAlertEvent["type"] | null {
  if (result.verdict === "downgraded_to_claimed") return "claim_without_proof";
  if (result.verdict !== "accepted") return null;
  if (result.stored_value === CLAIMED) return "claim_without_proof";
  // An accepted repeat of the same value with new proof (e.g. a new link) is not news.
  return result.stored_value !== previous ? "value_changed" : null;
}

function baseObservation(block: Block, message: ChatMessage) {
  return {
    message_id: message.id,
    thread_id: message.thread_id,
    author_id: message.author_id,
    timestamp: message.timestamp,
    block_version: block.version,
  };
}

/** R20: invalid output gives one `unclear` observation with nothing read and nothing stored. */
function invalidOutput(input: ApplyInput): ApplyResult {
  const { block, message, items } = input;
  return {
    items: { ...items },
    observations: [
      {
        ...baseObservation(block, message),
        item: null,
        ai_value: null,
        stored_value: null,
        quote: null,
        link: linkTo(message),
        verdict: "unclear",
        reason: INVALID_AI_OUTPUT,
      },
    ],
    alerts: [],
  };
}

/**
 * Turns one message's raw AI output into observations, item states and
 * alerts. Readings run in the AI's order on the running item states, so a
 * later reading sees an earlier one's effect (R29). A stored reading always
 * moves proof and fingerprint, but `since` only moves when the value changes:
 * the same value with new proof keeps the time it was first set (R34).
 */
export function applyMessage(input: ApplyInput): ApplyResult {
  const parsed = ReadingsSchema.safeParse(input.output);
  if (!parsed.success) return invalidOutput(input);

  const { block, people, message, now } = input;
  const link = linkTo(message);
  const authorName = people.find((p) => p.id === message.author_id)?.name ?? message.author_id;
  const at = toSgtIso(now);

  const items: Record<string, ItemState> = { ...input.items };
  const observations: Observation[] = [];
  const alerts: Alert[] = [];

  const record = (reading: Reading, result: CheckResult): void => {
    observations.push({
      ...baseObservation(block, message),
      item: reading.item,
      ai_value: reading.value,
      stored_value: result.stored_value,
      quote: reading.quote,
      link,
      verdict: result.verdict,
      ...(result.reason !== undefined ? { reason: result.reason } : {}),
    });
  };

  for (const reading of parsed.data.readings) {
    const current = stateOf(items, reading.item);
    const result = checkReading({
      reading,
      message,
      block,
      current,
      currentFingerprint: current?.fingerprint,
    });
    record(reading, result);

    const stores = result.verdict === "accepted" || result.verdict === "downgraded_to_claimed";
    if (!stores || result.stored_value === null) continue;

    const previous = current?.value ?? NOT_RECORDED;
    // R34: `since` marks the last change of value, not the latest proof.
    const sameValue = current !== undefined && current.value === result.stored_value;
    const since = (sameValue ? current.since : null) ?? message.timestamp;
    items[reading.item] = {
      value: result.stored_value,
      since,
      proof: {
        message_id: message.id,
        thread_id: message.thread_id,
        author_id: message.author_id,
        timestamp: message.timestamp,
        quote: reading.quote,
        link,
      },
      ...(result.fingerprint !== undefined ? { fingerprint: result.fingerprint } : {}),
    };

    const type = alertTypeFor(result, previous);
    if (type === null || !block.alert_on.includes(type)) continue;
    const event: ChangeAlertEvent = {
      type,
      itemLabel: block.items[reading.item]?.label ?? reading.item,
      from: previous,
      to: result.stored_value,
      quote: reading.quote,
      authorName,
      timestamp: message.timestamp,
      link,
      version: block.version,
    };
    alerts.push({ at, type, item: reading.item, text: alertText(event), observation_ref: message.id });
  }

  return { items, observations, alerts };
}
