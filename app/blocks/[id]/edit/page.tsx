import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadEditPage, loadPageContext } from "@/app/page-data";
import { EditForm } from "@/app/components/edit-form";
import { formatTime } from "@/app/components/format";
import { PageShell, RoleNotice } from "@/app/components/page-shell";
import { secondaryButton } from "@/app/components/ui";
import { VIEWER_COOKIE } from "@/lib/actions";

// Edit (spec §11 Edit and approve, ADR 0035 §3): coordinator only. A JSON
// textarea that starts from the latest version made into the next draft, or
// from the prepared Wednesday edit (`?load=wednesday`, a plain link so it
// works without JavaScript). Saving is `saveEditAction` (R12). When the latest
// version is a draft the manager sent back, its reason shows here; it is not
// carried into the new version (R39).

export default async function EditPage({ params, searchParams }: PageProps<"/blocks/[id]/edit">) {
  const { id } = await params;
  const { load } = await searchParams;
  const ctx = loadPageContext(process.env, process.cwd(), (await cookies()).get(VIEWER_COOKIE)?.value);
  const data = loadEditPage(ctx, id, typeof load === "string" ? load : undefined);
  if (data === null) notFound();

  const shell = { viewers: ctx.viewers, viewerId: ctx.viewer.id, now: ctx.now, title: `Edit: ${data.title ?? id}` };

  if (ctx.viewer.role !== "coordinator") {
    return (
      <PageShell {...shell} meta={`${id} · edit`}>
        <RoleNotice>Only the coordinator can edit blocks. Switch “Viewing as” to the coordinator to edit this block.</RoleNotice>
      </PageShell>
    );
  }

  const next = data.latest + 1;
  return (
    <PageShell {...shell} meta={`${id} · latest v${data.latest} · this saves v${next}`}>
      <section aria-labelledby="draft-source" className="flex flex-col gap-2 rounded-card border border-line bg-card p-4">
        <h2 id="draft-source" className="text-list-heading text-ink">
          {data.source === "wednesday" ? "Loaded the Wednesday edit" : `Starting from v${data.latest}`}
        </h2>
        <p className="max-w-prose text-body text-ink-muted">
          {data.source === "wednesday"
            ? `From the seed's prepared edit for ${id}. Saving creates the next version, in review, until the manager approves it.`
            : `The JSON is v${data.latest} with version set to ${next}, status in review, and approval and stop reason cleared. Change what you need, then save; the manager approves it.`}
        </p>
        {data.rejection !== null ? (
          <div className="flex flex-col gap-1 rounded-card bg-well px-3 py-2">
            <p className="text-meta text-ink-muted">
              {`${data.rejection.by} sent v${data.rejection.version} back · `}
              <time dateTime={data.rejection.at} className="tabular-nums">
                {formatTime(data.rejection.at)}
              </time>
            </p>
            <blockquote className="max-w-prose text-body wrap-break-word text-ink">“{data.rejection.reason}”</blockquote>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {data.source === "latest" && data.hasWednesday ? (
            <Link href={`/blocks/${id}/edit?load=wednesday`} className={secondaryButton}>
              Load Wednesday edit
            </Link>
          ) : null}
          {data.source === "wednesday" ? (
            <Link href={`/blocks/${id}/edit`} className={secondaryButton}>
              {`Start from v${data.latest} instead`}
            </Link>
          ) : null}
        </div>
      </section>
      <EditForm key={data.source} blockId={id} initialJson={data.json} />
    </PageShell>
  );
}
