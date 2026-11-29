import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadHistoryPage, loadPageContext } from "@/app/page-data";
import { titleCase } from "@/app/components/format";
import { PageShell } from "@/app/components/page-shell";
import { Timeline } from "@/app/components/timeline";
import { VIEWER_COOKIE } from "@/lib/actions";

// History (spec §11 History page, ADR 0035): one block's timeline of checks,
// readings with code's verdict, alerts (R38) and missed checks, newest first.
// Shown to every Hawk user. An unknown block id is a 404.

export default async function HistoryPage({ params }: PageProps<"/blocks/[id]">) {
  const { id } = await params;
  const ctx = loadPageContext(process.env, process.cwd(), (await cookies()).get(VIEWER_COOKIE)?.value);
  const view = loadHistoryPage(ctx, id);
  if (view === null) notFound();

  return (
    <PageShell viewers={ctx.viewers} viewerId={ctx.viewer.id} now={ctx.now} title={titleCase(view.title)} meta={`${view.blockId} · history`} fill>
      <Timeline entries={view.entries} />
    </PageShell>
  );
}
