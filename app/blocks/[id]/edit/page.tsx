import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadEditPage, loadPageContext, loadThreads } from "@/app/page-data";
import { EditForm } from "@/app/components/edit-form";
import { formatTime, titleCase } from "@/app/components/format";
import { DevPanelLabel, PageShell, RoleNotice } from "@/app/components/page-shell";
import { secondaryButton } from "@/app/components/ui";
import { PencilIcon, RotateCcwIcon } from "@/app/components/icons";
import { VIEWER_COOKIE } from "@/lib/actions";
import { isDemo } from "@/lib/app-env";
import { toSgtIso } from "@/lib/sgt";

// Edit (spec §11 Edit and approve, ADR 0035 §3, ADR 0038): coordinator only. The block
// as real form fields (`EditForm`), starting from the latest version made into
// the next draft, or, in demo mode only, from the prepared Wednesday edit
// (`?load=wednesday`, opened from the dev panel's "Load Wednesday edit").
// Saving is `saveEditAction` (R12). When the latest
// version is a draft the manager sent back, its reason shows here; it is not
// carried into the new version (R39).

export default async function EditPage({ params, searchParams }: PageProps<"/blocks/[id]/edit">) {
  const { id } = await params;
  const { load: loadParam } = await searchParams;
  // The Wednesday edit is demo scaffolding (spec §13): outside demo mode the parameter is ignored.
  const demo = isDemo(process.env);
  const load = demo && typeof loadParam === "string" ? loadParam : undefined;
  const ctx = loadPageContext(process.env, process.cwd(), (await cookies()).get(VIEWER_COOKIE)?.value);
  const data = loadEditPage(ctx, id, load);
  if (data === null) notFound();

  const shell = { viewers: ctx.viewers, viewerId: ctx.viewer.id, now: ctx.now, title: `Edit: ${data.title === null ? id : titleCase(data.title)}` };

  if (ctx.viewer.role !== "coordinator") {
    return (
      <PageShell {...shell} meta={`${id} · edit`}>
        <RoleNotice>Only the coordinator can edit blocks. Switch “Viewing as” to the coordinator to edit this block.</RoleNotice>
      </PageShell>
    );
  }

  const next = data.latest + 1;
  // This page's dev panel (demo only): load the prepared Wednesday edit, or go back from it.
  const devPanel =
    demo && (data.hasWednesday || data.source === "wednesday") ? (
      <>
        <DevPanelLabel />
        {data.source === "wednesday" ? (
          <Link href={`/blocks/${id}/edit`} className={secondaryButton}>
            <RotateCcwIcon />
            {`Start from v${data.latest} instead`}
          </Link>
        ) : (
          <Link href={`/blocks/${id}/edit?load=wednesday`} className={secondaryButton}>
            <PencilIcon />
            Load Wednesday edit
          </Link>
        )}
      </>
    ) : undefined;
  return (
    <PageShell {...shell} meta={`${id} · latest v${data.latest} · this saves v${next}`} devPanel={devPanel} fill>
      <EditForm
        // Keyed by the link clicked, not the source it resolved to: after saving the Wednesday
        // edit it no longer counts as ahead, and a new key would reset the "Saved as vN" message.
        key={load === "wednesday" ? "wednesday" : "latest"}
        blockId={id}
        initialJson={data.json}
        nowIso={toSgtIso(ctx.now)}
        people={ctx.people}
        threads={loadThreads(ctx)}
        intro={
          // Only when there is something to say: the manager's send-back reason (R39), or that
          // the form holds the demo's prepared Wednesday change. The meta line already names the versions.
          data.rejection !== null || data.source === "wednesday" ? (
            <section key="intro" aria-label="About this draft" className="flex flex-col gap-2 rounded-card border border-line bg-card p-4">
              {data.source === "wednesday" ? (
                <p className="max-w-prose text-body text-ink-muted">
                  <span className="font-medium text-ink">Demo:</span>
                  {` the form holds the coordinator's prepared Wednesday change for ${id}.`}
                </p>
              ) : null}
              {data.rejection !== null ? (
                <div className="flex flex-col gap-1">
                  <p className="text-meta text-ink-muted">
                    {`${data.rejection.by} sent v${data.rejection.version} back · `}
                    <time dateTime={data.rejection.at} className="tabular-nums">
                      {formatTime(data.rejection.at)}
                    </time>
                  </p>
                  <blockquote className="max-w-prose text-body wrap-break-word text-ink">“{data.rejection.reason}”</blockquote>
                </div>
              ) : null}
            </section>
          ) : undefined
        }
      />
    </PageShell>
  );
}
