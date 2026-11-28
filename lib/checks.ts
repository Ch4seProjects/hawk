import type { Block, ChatMessage, ItemState, ProofRule, Reading, Verdict } from "@/lib/schemas";

// Code checks for one AI reading (spec §8 R22–R30, ADR 0018, ADR 0032).
// The AI only reads; this module decides. Pure: no I/O, no time.
// Order, first failure decides:
//   R22 quote → R23 author → R24 allowed value → R27 author_in
//   → R25/R26 requires (downgrade to claimed, or proof_missing)
//   → R28 no backsliding → R29 repeat → accepted.
// URL and login detection runs on the message text, never on the quote.

/** Item value before anything is recorded (R34); never an allowed value. */
const NOT_RECORDED = "not_recorded";
const CLAIMED = "claimed";
const CONFIRMED = "confirmed";
/** Values `claimed` may never overwrite (R28). */
const ABOVE_CLAIMED: readonly string[] = ["access_ready", CONFIRMED];

const URL_PATTERN = /https?:\/\/\S+/i;
const LOGIN_PATTERN = /login:\s*\S+\s*\/\s*\S+/i;

export type CheckResult = {
  verdict: Verdict;
  /** The value stored (or kept, for a duplicate); null when nothing is stored. */
  stored_value: string | null;
  reason?: string;
  /** R29 proof fingerprint of `stored_value`, when there is one. */
  fingerprint?: string;
};

export type CheckInput = {
  reading: Reading;
  message: ChatMessage;
  block: Block;
  /** The item's current state; undefined means not recorded. */
  current: ItemState | undefined;
  /** The fingerprint stored with `current` (R29). */
  currentFingerprint?: string;
};

/** The first http(s) URL in `text`, or null (ADR 0018). */
export function findUrl(text: string): string | null {
  return URL_PATTERN.exec(text)?.[0] ?? null;
}

/** True when `text` has `login: <user> / <password>` (ADR 0018). */
export function hasLogin(text: string): boolean {
  return LOGIN_PATTERN.test(text);
}

/** The proof rule for `item`/`value`, own keys only; undefined if not allowed (R24). */
function ruleFor(block: Block, item: string, value: string): ProofRule | undefined {
  if (!Object.hasOwn(block.items, item)) return undefined;
  const values = block.items[item]?.values;
  if (values === undefined || !Object.hasOwn(values, value)) return undefined;
  return values[value];
}

/**
 * R29 fingerprint from the value's proof rule: `requires` includes "url" →
 * the first URL in the message; `author_in` → the author; otherwise the value.
 */
export function fingerprintFor(
  block: Block,
  item: string,
  value: string,
  message: ChatMessage,
): string {
  const rule = ruleFor(block, item, value);
  if (rule?.requires?.includes("url")) {
    const url = findUrl(message.text);
    if (url !== null) return url;
  }
  if (rule?.author_in !== undefined) return message.author_id;
  return value;
}

/** Collapses whitespace runs to one space and trims (R22). */
function normaliseSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** R25: every `requires` entry is found in the message text. */
function meetsRequires(rule: ProofRule, text: string): boolean {
  return (rule.requires ?? []).every((need) =>
    need === "url" ? findUrl(text) !== null : hasLogin(text),
  );
}

const refuse = (verdict: Verdict, reason: string): CheckResult => ({
  verdict,
  stored_value: null,
  reason,
});

/** Gives one reading its verdict (R22–R29). Does not change its inputs. */
export function checkReading({
  reading,
  message,
  block,
  current,
  currentFingerprint,
}: CheckInput): CheckResult {
  const { item, value, quote } = reading;

  // R22: the quote is in the message text, word for word (whitespace-normalised).
  const normalisedQuote = normaliseSpace(quote);
  if (normalisedQuote === "" || !normaliseSpace(message.text).includes(normalisedQuote)) {
    return refuse("rejected", "quote_not_found");
  }

  // R23: the author counts.
  if (!block.people_who_count.includes(message.author_id)) {
    return refuse("rejected", "author_not_counted");
  }

  // R24: the item exists and the value is one of its own allowed keys.
  const rule = ruleFor(block, item, value);
  if (rule === undefined) return refuse("unclear", "value_not_allowed");

  // R27: author_in includes the author.
  if (rule.author_in !== undefined && !rule.author_in.includes(message.author_id)) {
    return refuse("rejected", "confirm_requires_manager");
  }

  // R25/R26: a failed `requires` is stored as claimed, never as the value.
  let candidate = value;
  let downgraded = false;
  if (!meetsRequires(rule, message.text)) {
    if (ruleFor(block, item, CLAIMED) === undefined) return refuse("unclear", "proof_missing");
    candidate = CLAIMED;
    downgraded = true;
  }

  const fingerprint = fingerprintFor(block, item, candidate, message);
  const currentValue = current?.value ?? NOT_RECORDED;

  // R28: claimed never overwrites access_ready or confirmed.
  if (candidate === CLAIMED && ABOVE_CLAIMED.includes(currentValue)) {
    return refuse("rejected", "would_downgrade");
  }

  // R29: same value and same proof fingerprint as now → duplicate.
  if (candidate === currentValue && fingerprint === currentFingerprint) {
    return { verdict: "duplicate", stored_value: currentValue, fingerprint };
  }

  // R28: confirmed is final for its item.
  if (currentValue === CONFIRMED) return refuse("rejected", "confirmed_is_final");

  return {
    verdict: downgraded ? "downgraded_to_claimed" : "accepted",
    stored_value: candidate,
    fingerprint,
  };
}
