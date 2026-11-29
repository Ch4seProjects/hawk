import { cookies } from "next/headers";
import { loadPageContext, loadThreadPage } from "@/app/page-data";
import { formatTime } from "@/app/components/format";
import { LockIcon } from "@/app/components/icons";
import { PageShell } from "@/app/components/page-shell";
import { toSgtIso } from "@/lib/sgt";
import { VIEWER_COOKIE } from "@/lib/actions";

// Thread viewer (spec §11, ADR 0035 §12): where proof links go. Messages up to
// the simulated `now`; the linked one (e.g. `#M02`) is highlighted with CSS
// `:target`, no JavaScript. From `sm` up the page fits the window and only the
// message list scrolls. A forbidden thread shows no messages at all (R16),
// and a thread not in the chat says so (R17).

export default async function ThreadPage({ params }: PageProps<"/threads/[id]">) {
  const { id } = await params;
  const ctx = loadPageContext(process.env, process.cwd(), (await cookies()).get(VIEWER_COOKIE)?.value);
  const view = loadThreadPage(ctx, id);
  const shell = { viewers: ctx.viewers, viewerId: ctx.viewer.id, now: ctx.now };

  if (view.kind === "not_found") {
    return (
      <PageShell {...shell} title={id} meta={`${id} · not found`}>
        <p className="max-w-prose rounded-card border border-line bg-card p-4 text-body text-ink">
          This thread was not found in the chat. Hawk has no messages to show for it.
        </p>
      </PageShell>
    );
  }

  if (view.kind === "forbidden") {
    return (
      <PageShell {...shell} title={view.name} meta={`${id} · forbidden`}>
        <p className="flex max-w-prose items-start gap-2 rounded-card border border-line bg-card p-4 text-body text-ink">
          <LockIcon className="mt-0.5 shrink-0 text-blocked" />
          <span>Hawk can&apos;t read this thread (forbidden), so no messages are shown.</span>
        </p>
      </PageShell>
    );
  }

  const until = formatTime(toSgtIso(ctx.now));
  return (
    <PageShell {...shell} title={view.name} meta={`${id} · messages up to ${until}`} fill>
      {view.messages.length === 0 ? (
        <p className="max-w-prose rounded-card border border-line bg-card p-4 text-body text-ink-muted">
          {`No messages in this thread by ${until}.`}
        </p>
      ) : (
        // From `sm` up only this list scrolls (the page stays still); `#M02` still scrolls the
        // linked message into view inside it. `relative` keeps positioned children inside it;
        // focusable so the keyboard can scroll it.
        <ol
          aria-label="Messages"
          tabIndex={0}
          className="relative flex flex-col divide-y divide-dashed divide-line rounded-card border border-line bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:min-h-0 sm:overflow-y-auto"
        >
          {view.messages.map((message) => (
            <li
              key={message.id}
              id={message.id}
              className="group flex scroll-mt-4 flex-col gap-1 border-l-4 border-l-transparent px-4 py-3 target:border-l-accent-blue target:bg-page"
            >
              <p className="flex flex-wrap items-center gap-x-2 text-meta text-ink-muted tabular-nums">
                <span className="font-semibold text-ink">{message.id}</span>
                <span aria-hidden="true">·</span>
                <span>{message.author}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={message.at}>{formatTime(message.at)}</time>
                <span className="hidden font-semibold text-ink group-target:inline">· Linked message</span>
              </p>
              <p className="max-w-prose text-body break-words text-ink">{message.text}</p>
            </li>
          ))}
        </ol>
      )}
    </PageShell>
  );
}
