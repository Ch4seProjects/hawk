import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadPageContext, loadReviewPage } from "@/app/page-data";
import { ApproveDialog } from "@/app/components/approve-dialog";
import { BlockSheet, SheetSection, TechnicalDetails } from "@/app/components/block-sheet";
import { FieldDiff } from "@/app/components/field-diff";
import { stateLabel, titleCase } from "@/app/components/format";
import { LintResult } from "@/app/components/lint-result";
import { PageShell, RoleNotice } from "@/app/components/page-shell";
import { RejectDialog } from "@/app/components/reject-dialog";
import { VIEWER_COOKIE } from "@/lib/actions";

// Review (spec §11 Edit and approve, ADR 0035 §4–5): manager only. The field
// diff against the version it would replace (when there is one), the whole
// version in plain words, its lint at `now` under "Checks", then the decision
// bottom right: "Approve" opens the one confirm modal; "Reject" sends a version
// in review back to draft with a reason, even when lint fails (R39, ADR 0037).
// An unknown block or version is a 404.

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
    title: `Review: ${titleCase(data.title ?? "Untitled draft")}`,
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
    <PageShell {...shell} fill>
      {/* When the window is wide and tall enough (`tall`) the page stays still: this region scrolls and the decision row below is always in view. */}
      <div
        role="region"
        aria-label={`v${version} details and checks`}
        tabIndex={0}
        className="relative flex flex-col gap-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink tall:min-h-0 tall:flex-1 tall:overflow-y-auto"
      >
        {data.compare !== null && data.block !== null ? (
          <section aria-labelledby="review-diff" className="flex flex-col gap-3 rounded-card border border-line bg-card p-4">
            <h2 id="review-diff" className="text-list-heading text-ink">
              {`What changes from v${data.compare.against} to v${version}`}
            </h2>
            <FieldDiff
              changes={data.compare.changes}
              words={{ people: ctx.people, threads: data.threads, items: data.block.items }}
            />
          </section>
        ) : null}

        {/* The whole version in plain words; the JSON stays behind "Technical details". */}
        <section aria-labelledby="review-sheet" className="flex flex-col gap-4 rounded-card border border-line bg-card p-4">
          {data.compare === null ? (
            <h2 id="review-sheet" className="sr-only">{`v${version} of this block`}</h2>
          ) : (
            <h2 id="review-sheet" className="text-list-heading text-ink">{`The whole block as v${version}`}</h2>
          )}
          {data.block === null ? (
            <>
              <p className="max-w-prose text-body text-ink-muted">This version can&apos;t be read as a block, so only its JSON is shown.</p>
              <TechnicalDetails json={data.json} open />
            </>
          ) : (
            <>
              <BlockSheet block={data.block} people={ctx.people} threads={data.threads} />
              <TechnicalDetails json={data.json} />
            </>
          )}
        </section>

        <div className="rounded-card border border-line bg-card p-4">
          <SheetSection title="Checks" id="review-checks" as="h2">
            <LintResult reasons={data.lint} />
          </SheetSection>
        </div>
      </div>

      {/* The decision sits last, bottom right, after everything it decides on. */}
      <div className="flex shrink-0 justify-end">
        {data.canApprove ? (
          <ApproveDialog
            blockId={id}
            version={version}
            liveVersion={data.liveVersion}
            blockTitle={data.title ?? id}
            before={<RejectDialog blockId={id} version={version} />}
          />
        ) : data.canReject ? (
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <p className="max-w-prose text-right text-body text-ink-muted">Lint must pass before this can be approved.</p>
            <RejectDialog blockId={id} version={version} />
          </div>
        ) : (
          <p className="max-w-prose text-right text-body text-ink-muted">
            {`This version is ${status}. Only a version in review can be approved.`}
          </p>
        )}
      </div>
    </PageShell>
  );
}
