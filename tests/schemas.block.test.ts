import { describe, it, expect } from "vitest";
import {
  BlockSchema,
  ProofRuleSchema,
  ItemSchema,
  DoneWhenSchema,
  AlertTypeSchema,
  BlockStatusSchema,
  StopReasonSchema,
  RejectionSchema,
  REJECTION_REASON_MAX,
  type Block,
} from "@/lib/schemas";

// Shape only (ADR 0023): these tests check types, enums, literals and required
// fields. R2–R8 semantics belong to lint (M2) and are deliberately NOT checked here.

type Obj = Record<string, unknown>;

// Spec §7 H-001 block, verbatim. A fresh object on every call.
const h001 = (): Obj => ({
  id: "H-001",
  version: 1,
  request: "Tell me when I can test both of our mobile apps.",
  requested_by: "u_maya",
  status: "in_review",
  approved_by: null,
  approved_at: null,
  visible_to: ["u_maya", "u_leo"],
  title: "Mobile apps test readiness",
  goal: "Maya has confirmed in the thread that she can log in and test both the iPhone and Android builds.",
  not_counted: [
    "build submitted for store or beta review",
    "build uploaded but still processing",
    "a test link posted without a login",
    "someone other than Maya saying the apps are done",
  ],
  sources: ["T-101", "T-102", "T-103"],
  people_who_count: ["u_maya", "u_raj", "u_kim"],
  items: {
    iphone: {
      label: "iPhone app",
      values: {
        in_review: { requires: [] },
        link_only: { requires: ["url"] },
        access_ready: { requires: ["url", "login"] },
        claimed: { requires: [] },
        confirmed: { author_in: ["u_maya"] },
      },
    },
    android: {
      label: "Android app",
      values: {
        in_review: { requires: [] },
        link_only: { requires: ["url"] },
        access_ready: { requires: ["url", "login"] },
        claimed: { requires: [] },
        confirmed: { author_in: ["u_maya"] },
      },
    },
  },
  done_when: {
    all: [
      { item: "iphone", is: "confirmed" },
      { item: "android", is: "confirmed" },
    ],
  },
  alert_on: ["value_changed", "claim_without_proof", "source_blocked", "check_missed", "done", "expired"],
  check_times: { days: [1, 2, 3, 4, 5], times: ["09:00", "13:00", "17:00"] },
  stuck_after_days: 2,
  stop_when: "done_or_expired",
  expires_on: "2026-12-18",
  stop_reason: null,
});

const block = (overrides: Obj = {}): Obj => ({ ...h001(), ...overrides });

const item = (overrides: Obj = {}): Obj => ({
  label: "iPhone app",
  values: {
    in_review: { requires: [] },
    confirmed: { author_in: ["u_maya"] },
  },
  ...overrides,
});

const omit = (obj: Obj, key: string): Obj => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

// Paths of every issue in a failed parse, e.g. [["expires_on"]].
const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : (result.error?.issues ?? []).map((i) => i.path);

const BLOCK_FIELDS = [
  "id",
  "version",
  "request",
  "requested_by",
  "status",
  "approved_by",
  "approved_at",
  "visible_to",
  "title",
  "goal",
  "not_counted",
  "sources",
  "people_who_count",
  "items",
  "done_when",
  "alert_on",
  "check_times",
  "stuck_after_days",
  "stop_when",
  "expires_on",
  "stop_reason",
] as const;

describe("ProofRuleSchema", () => {
  it.each([
    ["requires: [] (no proof needed)", { requires: [] }],
    ["requires url and login", { requires: ["url", "login"] }],
    ["requires url only", { requires: ["url"] }],
    ["author_in only", { author_in: ["u_maya"] }],
    ["requires and author_in together", { requires: ["url"], author_in: ["u_maya"] }],
  ])("schema: accepts a proof rule with %s", (_label, rule) => {
    expect(ProofRuleSchema.safeParse(rule).success).toBe(true);
  });

  it("schema: rejects a requires entry other than url or login", () => {
    expect(ProofRuleSchema.safeParse({ requires: ["phone"] }).success).toBe(false);
    expect(ProofRuleSchema.safeParse({ requires: ["url", "screenshot"] }).success).toBe(false);
  });

  it("schema: rejects requires given as a single string instead of a list", () => {
    expect(ProofRuleSchema.safeParse({ requires: "url" }).success).toBe(false);
  });

  it("schema: rejects author_in with an empty person id", () => {
    expect(ProofRuleSchema.safeParse({ author_in: [""] }).success).toBe(false);
  });

  it("schema: rejects a proof rule with an unknown key", () => {
    expect(ProofRuleSchema.safeParse({ requires: [], min_count: 2 }).success).toBe(false);
  });
});

describe("ItemSchema", () => {
  it("schema: accepts an item with a label and a values map of proof rules", () => {
    expect(ItemSchema.safeParse(item()).success).toBe(true);
  });

  it("schema: rejects an item with an empty label", () => {
    expect(ItemSchema.safeParse(item({ label: "" })).success).toBe(false);
  });

  it.each(["label", "values"])("schema: rejects an item missing %s", (key) => {
    expect(ItemSchema.safeParse(omit(item(), key)).success).toBe(false);
  });

  it("schema: rejects an item whose value has an invalid proof rule", () => {
    expect(
      ItemSchema.safeParse(item({ values: { in_review: { requires: ["phone"] } } })).success,
    ).toBe(false);
  });

  it("schema: rejects the old separate allowed list (ADR 0019) as an unknown key", () => {
    expect(ItemSchema.safeParse(item({ allowed: ["in_review", "confirmed"] })).success).toBe(
      false,
    );
  });
});

describe("DoneWhenSchema", () => {
  it("schema: accepts an all-list with one condition", () => {
    expect(DoneWhenSchema.safeParse({ all: [{ item: "iphone", is: "confirmed" }] }).success).toBe(
      true,
    );
  });

  it("schema: accepts the H-001 all-list with two conditions", () => {
    expect(DoneWhenSchema.safeParse(h001().done_when).success).toBe(true);
  });

  it("schema: rejects an any-list (only all is supported, ADR 0011)", () => {
    expect(DoneWhenSchema.safeParse({ any: [{ item: "iphone", is: "confirmed" }] }).success).toBe(
      false,
    );
  });

  it("schema: rejects an empty all-list", () => {
    expect(DoneWhenSchema.safeParse({ all: [] }).success).toBe(false);
  });

  it("schema: rejects an expression string (ADR 0011, no eval)", () => {
    expect(DoneWhenSchema.safeParse("iphone == confirmed").success).toBe(false);
  });

  it("schema: rejects a condition with an unknown key", () => {
    expect(
      DoneWhenSchema.safeParse({ all: [{ item: "iphone", is: "confirmed", not: true }] }).success,
    ).toBe(false);
  });

  it.each([
    ["is", { item: "iphone" }],
    ["item", { is: "confirmed" }],
  ])("schema: rejects a condition missing %s", (_key, condition) => {
    expect(DoneWhenSchema.safeParse({ all: [condition] }).success).toBe(false);
  });

  it("schema: rejects done_when with an unknown top-level key", () => {
    expect(
      DoneWhenSchema.safeParse({ all: [{ item: "iphone", is: "confirmed" }], none: [] }).success,
    ).toBe(false);
  });
});

describe("AlertTypeSchema", () => {
  it.each(["value_changed", "claim_without_proof", "source_blocked", "check_missed", "done", "expired"])(
    "R36: accepts alert type %s",
    (type) => {
      expect(AlertTypeSchema.safeParse(type).success).toBe(true);
    },
  );

  it("R36: has exactly the six events, in order, with expired last (ADR 0033)", () => {
    expect(AlertTypeSchema.options).toEqual([
      "value_changed",
      "claim_without_proof",
      "source_blocked",
      "check_missed",
      "done",
      "expired",
    ]);
  });

  it("R36: a block whose alert_on is only expired parses", () => {
    expect(BlockSchema.safeParse(block({ alert_on: ["expired"] })).success).toBe(true);
  });

  it.each(["daily_digest", "stuck", "Done", ""])("schema: rejects alert type %j", (type) => {
    expect(AlertTypeSchema.safeParse(type).success).toBe(false);
  });
});

describe("BlockStatusSchema", () => {
  it.each(["draft", "in_review", "live", "paused", "stopped"])(
    "schema: accepts block status %s",
    (status) => {
      expect(BlockStatusSchema.safeParse(status).success).toBe(true);
    },
  );

  it.each(["approved", "done", "expired", "Live"])("schema: rejects block status %s", (status) => {
    expect(BlockStatusSchema.safeParse(status).success).toBe(false);
  });
});

describe("StopReasonSchema", () => {
  it.each(["done", "expired", "superseded", "manual"])(
    "schema: accepts stop reason %s",
    (reason) => {
      expect(StopReasonSchema.safeParse(reason).success).toBe(true);
    },
  );

  it.each(["finished", "stopped", "paused"])("schema: rejects stop reason %s", (reason) => {
    expect(StopReasonSchema.safeParse(reason).success).toBe(false);
  });
});

describe("BlockSchema accepts", () => {
  it("schema: accepts the spec §7 H-001 block and returns it unchanged", () => {
    const parsed: Block = BlockSchema.parse(h001());
    expect(parsed).toEqual(h001());
  });

  it("schema: accepts an approved live block (approved_by an id, approved_at +08:00)", () => {
    const result = BlockSchema.safeParse(
      block({ status: "live", approved_by: "u_maya", approved_at: "2026-11-18T10:00:00+08:00" }),
    );
    expect(result.success).toBe(true);
  });

  it("schema: accepts a stopped block with a stop_reason", () => {
    const result = BlockSchema.safeParse(
      block({
        status: "stopped",
        approved_by: "u_maya",
        approved_at: "2026-11-16T08:30:00+08:00",
        stop_reason: "done",
      }),
    );
    expect(result.success).toBe(true);
  });

  it("schema: accepts stuck_after_days of 0", () => {
    expect(BlockSchema.safeParse(block({ stuck_after_days: 0 })).success).toBe(true);
  });
});

describe("BlockSchema rejects", () => {
  it("schema: rejects an unknown top-level key", () => {
    const result = BlockSchema.safeParse(block({ owner: "u_leo" }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.code === "unrecognized_keys")).toBe(true);
  });

  it("schema: rejects a top-level proof_rules key (removed by ADR 0019)", () => {
    const result = BlockSchema.safeParse(
      block({ proof_rules: { confirmed: { author_in: ["u_maya"] } } }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.code === "unrecognized_keys")).toBe(true);
  });

  it.each(BLOCK_FIELDS)("schema: rejects a block missing %s (every §7 field is required)", (key) => {
    const result = BlockSchema.safeParse(omit(h001(), key));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual([key]);
  });

  it("schema: rejects stop_when other than done_or_expired (ADR 0021)", () => {
    const result = BlockSchema.safeParse(block({ stop_when: "done" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["stop_when"]);
  });

  it("schema: rejects an alert_on entry that is not an alert type", () => {
    const result = BlockSchema.safeParse(block({ alert_on: ["daily_digest"] }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["alert_on", 0]);
  });

  it("schema: rejects status approved (not a block status)", () => {
    const result = BlockSchema.safeParse(block({ status: "approved" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["status"]);
  });

  it.each([
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ['"1" as a string', "1"],
  ])("schema: rejects version %s (must be a positive integer)", (_label, version) => {
    const result = BlockSchema.safeParse(block({ version }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["version"]);
  });

  it("schema: rejects approved_at with a Z timestamp (+08:00 only, ADR 0010)", () => {
    const result = BlockSchema.safeParse(
      block({ status: "live", approved_by: "u_maya", approved_at: "2026-11-18T02:00:00Z" }),
    );
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["approved_at"]);
  });

  it("schema: rejects approved_by as an empty string (an id or null)", () => {
    const result = BlockSchema.safeParse(block({ approved_by: "" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["approved_by"]);
  });

  it("schema: rejects an empty request", () => {
    const result = BlockSchema.safeParse(block({ request: "" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["request"]);
  });

  it("schema: rejects expires_on given as a full timestamp instead of YYYY-MM-DD", () => {
    const result = BlockSchema.safeParse(block({ expires_on: "2026-12-18T00:00:00+08:00" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["expires_on"]);
  });

  it("schema: rejects a stop_reason outside done, expired, superseded, manual", () => {
    const result = BlockSchema.safeParse(block({ stop_reason: "finished" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["stop_reason"]);
  });

  it.each([
    ["-1", -1],
    ["1.5", 1.5],
  ])("schema: rejects stuck_after_days %s (non-negative integer)", (_label, days) => {
    const result = BlockSchema.safeParse(block({ stuck_after_days: days }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["stuck_after_days"]);
  });

  it("schema: rejects check_times with an unknown key", () => {
    const result = BlockSchema.safeParse(
      block({ check_times: { days: [1], times: ["09:00"], timezone: "UTC" } }),
    );
    expect(result.success).toBe(false);
  });

  it("schema: rejects check_times with a non-integer day", () => {
    const result = BlockSchema.safeParse(block({ check_times: { days: [1.5], times: ["09:00"] } }));
    expect(result.success).toBe(false);
  });

  it("schema: rejects done_when written as an expression string (ADR 0011)", () => {
    const result = BlockSchema.safeParse(block({ done_when: "iphone == confirmed" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["done_when"]);
  });

  it("schema: rejects an item whose proof rule requires something other than url or login", () => {
    const result = BlockSchema.safeParse(
      block({
        items: { iphone: { label: "iPhone app", values: { ok: { requires: ["phone"] } } } },
      }),
    );
    expect(result.success).toBe(false);
  });
});

describe("BlockSchema checks shape only, not R2–R8 semantics (ADR 0023)", () => {
  it.each([
    ["5 sources including a search term (R3)", { sources: ["T-101", "T-102", "T-103", "T-104", "mobile release"] }],
    ["a vague goal (R4)", { goal: "Keep an eye on the apps and follow up soon." }],
    [
      "an item with a single value (R5)",
      { items: { apps: { label: "Mobile apps", values: { ready: { requires: [] } } } } },
    ],
    ["done_when naming an undefined item (R6)", { done_when: { all: [{ item: "website", is: "ready" }] } }],
    [
      "author_in naming a person not in people.json (R7)",
      {
        items: {
          iphone: {
            label: "iPhone app",
            values: { claimed: { requires: [] }, confirmed: { author_in: ["u_nobody"] } },
          },
        },
        done_when: { all: [{ item: "iphone", is: "confirmed" }] },
      },
    ],
    ["an expiry date in the past (R2)", { expires_on: "2020-01-01" }],
  ])("schema: still parses a block with %s", (_label, overrides) => {
    expect(BlockSchema.safeParse(block(overrides)).success).toBe(true);
  });

  it("schema: still parses a block with 5 sources incl. a search term, a vague goal and a single-value item together", () => {
    const result = BlockSchema.safeParse(
      block({
        sources: ["T-101", "T-102", "T-103", "T-104", "mobile release"],
        goal: "Keep an eye on the apps and follow up soon.",
        items: { apps: { label: "Mobile apps", values: { ready: { requires: [] } } } },
        done_when: { all: [{ item: "apps", is: "ready" }] },
      }),
    );
    expect(result.success).toBe(true);
  });
});

// Plan milestone 8 decision 11: a required `title`, 1–60 characters, written by
// the coordinator and approved with the block. Lint R1–R8 are unchanged.
describe("BlockSchema title", () => {
  it("schema: rejects a block with no title", () => {
    const result = BlockSchema.safeParse(omit(h001(), "title"));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["title"]);
  });

  it('schema: rejects title "" (at least 1 character)', () => {
    const result = BlockSchema.safeParse(block({ title: "" }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["title"]);
  });

  it("schema: rejects a 61-character title (at most 60)", () => {
    const title = "a".repeat(61);
    expect(title).toHaveLength(61);
    const result = BlockSchema.safeParse(block({ title }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["title"]);
  });

  it("schema: accepts a 1-character title and returns it unchanged", () => {
    const result = BlockSchema.safeParse(block({ title: "A" }));
    expect(result.success).toBe(true);
    expect(result.data?.title).toBe("A");
  });

  it("schema: accepts a 60-character title and returns it unchanged", () => {
    const title = "b".repeat(60);
    expect(title).toHaveLength(60);
    const result = BlockSchema.safeParse(block({ title }));
    expect(result.success).toBe(true);
    expect(result.data?.title).toBe(title);
  });

  // Confirmed by the user at the M8 check-in (2026-11-29): a blank title is no title.
  it.each([
    ["one space", " "],
    ["spaces", "   "],
    ["a tab and a newline", "\t\n"],
  ])("schema: rejects a title that is only whitespace (%s)", (_label, title) => {
    const result = BlockSchema.safeParse(block({ title }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["title"]);
  });

  it("schema: accepts a title with text and surrounding spaces, and returns it unchanged", () => {
    const result = BlockSchema.safeParse(block({ title: " Apps follow-up " }));
    expect(result.success).toBe(true);
    expect(result.data?.title).toBe(" Apps follow-up ");
  });

  it.each([
    ["a number", 7],
    ["null", null],
    ["a list", ["Mobile apps test readiness"]],
  ])("schema: rejects title as %s (must be a string)", (_label, title) => {
    const result = BlockSchema.safeParse(block({ title }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["title"]);
  });
});

// Plan milestone 6 decision 4 (ADR 0034): approved_by and approved_at are set
// together or not at all, so an approved block always has a go-live time (R10, R33).
describe("BlockSchema approval fields (R10)", () => {
  it("R10: rejects approved_by set with approved_at null", () => {
    const result = BlockSchema.safeParse(block({ status: "live", approved_by: "u_maya", approved_at: null }));
    expect(result.success).toBe(false);
  });

  it("R10: rejects approved_at set with approved_by null", () => {
    const result = BlockSchema.safeParse(
      block({ status: "live", approved_by: null, approved_at: "2026-11-16T08:00:00+08:00" }),
    );
    expect(result.success).toBe(false);
  });

  it("R10: rejects approved_at set with approved_by null even when the block is not live", () => {
    const result = BlockSchema.safeParse(
      block({ status: "in_review", approved_by: null, approved_at: "2026-11-16T08:00:00+08:00" }),
    );
    expect(result.success).toBe(false);
  });

  it("R10: accepts approved_by and approved_at both null", () => {
    const result = BlockSchema.safeParse(block({ status: "in_review", approved_by: null, approved_at: null }));
    expect(result.success).toBe(true);
  });

  it("R10: accepts approved_by and approved_at both set", () => {
    const result = BlockSchema.safeParse(
      block({ status: "live", approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00" }),
    );
    expect(result.success).toBe(true);
  });
});

// R39 (user-approved 2026-11-29): the manager can send a version in review
// back to draft with a short reason the coordinator sees. `rejection` is the
// one optional block field, so every existing seed file stays valid. It may
// only sit on a `draft`; the reason is 1–280 characters after trimming.
describe("BlockSchema rejection (R39)", () => {
  const REJECTED_AT = "2026-11-18T10:30:00+08:00";

  const rejection = (overrides: Obj = {}): Obj => ({
    by: "u_maya",
    at: REJECTED_AT,
    reason: "Please keep T-103 in the sources.",
    ...overrides,
  });

  const rejectedDraft = (overrides: Obj = {}): Obj =>
    block({ version: 2, status: "draft", rejection: rejection(overrides) });

  it("R39: REJECTION_REASON_MAX is 280", () => {
    expect(REJECTION_REASON_MAX).toBe(280);
  });

  it("R39: RejectionSchema accepts { by, at (+08:00), reason } and returns it unchanged", () => {
    const result = RejectionSchema.safeParse(rejection());
    expect(result.success).toBe(true);
    expect(result.data).toEqual(rejection());
  });

  it("R39: a draft with a valid rejection parses and keeps the rejection", () => {
    const result = BlockSchema.safeParse(rejectedDraft());
    expect(result.success).toBe(true);
    expect(result.data?.rejection).toEqual(rejection());
  });

  it("R39: a block without rejection still parses (the existing seed shape)", () => {
    const result = BlockSchema.safeParse(h001());
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty("rejection");
  });

  it.each([
    ["in_review", {}],
    ["live", { approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00" }],
    ["stopped", { approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00", stop_reason: "superseded" }],
    ["paused", { approved_by: "u_maya", approved_at: "2026-11-16T08:00:00+08:00" }],
  ])("R39: a %s block that carries a rejection fails at path rejection", (status, extra) => {
    const result = BlockSchema.safeParse(block({ status, ...extra, rejection: rejection() }));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContainEqual(["rejection"]);
  });

  it.each([
    ["empty", ""],
    ["one space", " "],
    ["spaces, a tab and a newline", "  \t\n "],
  ])("R39: a rejection reason that is %s fails", (_label, reason) => {
    expect(RejectionSchema.safeParse(rejection({ reason })).success).toBe(false);
    const result = BlockSchema.safeParse(rejectedDraft({ reason }));
    expect(result.success).toBe(false);
    expect(issuePaths(result).some((p) => p[0] === "rejection")).toBe(true);
  });

  it("R39: a 281-character reason fails (at most 280)", () => {
    const reason = "a".repeat(281);
    expect(RejectionSchema.safeParse(rejection({ reason })).success).toBe(false);
    const result = BlockSchema.safeParse(rejectedDraft({ reason }));
    expect(result.success).toBe(false);
    expect(issuePaths(result).some((p) => p[0] === "rejection")).toBe(true);
  });

  it("R39: a 280-character reason passes", () => {
    const reason = "a".repeat(280);
    expect(RejectionSchema.safeParse(rejection({ reason })).success).toBe(true);
    expect(BlockSchema.safeParse(rejectedDraft({ reason })).success).toBe(true);
  });

  it("R39: a 1-character reason passes", () => {
    expect(RejectionSchema.safeParse(rejection({ reason: "x" })).success).toBe(true);
  });

  it("R39: a rejection with an extra key fails", () => {
    expect(RejectionSchema.safeParse(rejection({ note: "also check T-104" })).success).toBe(false);
    expect(BlockSchema.safeParse(rejectedDraft({ note: "also check T-104" })).success).toBe(false);
  });

  it.each(["by", "at", "reason"])("R39: a rejection missing %s fails", (key) => {
    expect(RejectionSchema.safeParse(omit(rejection(), key)).success).toBe(false);
  });

  it("R39: a rejection whose at is a Z timestamp fails (+08:00 only, ADR 0010)", () => {
    expect(RejectionSchema.safeParse(rejection({ at: "2026-11-18T02:30:00Z" })).success).toBe(false);
  });

  it("R39: a rejection whose by is empty fails", () => {
    expect(RejectionSchema.safeParse(rejection({ by: "" })).success).toBe(false);
  });

  it("R39: a rejection given as a string instead of an object fails", () => {
    const result = BlockSchema.safeParse(block({ status: "draft", rejection: "Please keep T-103." }));
    expect(result.success).toBe(false);
    expect(issuePaths(result).some((p) => p[0] === "rejection")).toBe(true);
  });
});
