import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadPageContext, loadReviewPage } from "@/app/page-data";
import { ApproveDialog } from "@/app/components/approve-dialog";
import { FieldDiff } from "@/app/components/field-diff";
import { stateLabel } from "@/app/components/format";
import { LintResult } from "@/app/components/lint-result";
import { PageShell, RoleNotice } from "@/app/components/page-shell";
import { VIEWER_COOKIE } from "@/lib/actions";

// Review and approve (spec §11 Edit and approve, ADR 0035 §4–5): manager only.
// The version's lint at `now`, then the field diff against the version it
// would replace, or its JSON when there is none (v1). "Approve vN" opens the
// one confirm modal. An unknown block or version is a 404.

const VERSION = /^[1-9]\d*$/;

function statusText(status: string | null, stopReason: string | null): string {
  if (status === null) return "no status";
  if (status === "stopped" && stopReason !== null) return `stopped (${stopReason})`;
  return stateLabel(status);
}

export default async function ReviewPage({ params }: PageProps<"/blocks/[id]/review/[version]">) {
  const { id, version: versionParam } = await params;
  if (!VERSION.test(versionParam)) notFound();
  const version = Number(versionParam);

  const ctx = loadPageContext(process.env, process.cwd(), (await cookies()).get(VIEWER_COOKIE)?.value);
  const data = loadReviewPage(ctx, id, version);
  if (data === null) notFound();

  const status = statusText(data.status, data.stopReason);
  const shell = {
    viewers: ctx.viewers,
    viewerId: ctx.viewer.id,
    now: ctx.now,
    title: `Review: ${data.title ?? "Untitled draft"}`,
    meta: `${id} · v${version} · ${status}`,
  };

  if (ctx.viewer.role !== "manager") {
    return (
      <PageShell {...shell}>
        <RoleNotice>Only the manager can approve. Switch “Viewing as” to the manager to review this version.</RoleNotice>
      </PageShell>
    );
  }

  return (
    <PageShell {...shell}>
      <section aria-labelledby="review-summary" className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
        <h2 id="review-summary" className="text-list-heading text-ink">
          {`v${version} · ${status}`}
        </h2>
        <LintResult reasons={data.lint} />
        {data.canApprove ? (
          <ApproveDialog blockId={id} version={version} liveVersion={data.liveVersion} />
        ) : data.status === "in_review" ? (
          <p className="max-w-prose text-body text-ink-muted">Lint must pass before this can be approved.</p>
        ) : (
          <p className="max-w-prose text-body text-ink-muted">
            {`This version is ${status}. Only a version in review can be approved.`}
          </p>
        )}
      </section>

      {data.compare === null ? (
        <section aria-labelledby="review-json" className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
          <h2 id="review-json" className="text-list-heading text-ink">
            {`v${version} as JSON`}
          </h2>
          <p className="max-w-prose text-body text-ink-muted">There is no earlier version to compare with, so here is the whole block.</p>
          <pre className="overflow-x-auto rounded-card border border-line bg-page p-3 font-mono text-meta text-ink">{data.json}</pre>
        </section>
      ) : (
        <section aria-labelledby="review-diff" className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
          <h2 id="review-diff" className="text-list-heading text-ink">
            {`Changes from v${data.compare.against} to v${version}`}
          </h2>
          <FieldDiff changes={data.compare.changes} />
        </section>
      )}
    </PageShell>
  );
}
