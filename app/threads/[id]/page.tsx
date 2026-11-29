import { cookies } from "next/headers";
import { loadPageContext, loadThreadPage } from "@/app/page-data";
import { formatTime } from "@/app/components/format";
import { LockIcon, UserIcon } from "@/app/components/icons";
import { PageShell } from "@/app/components/page-shell";
import { toSgtIso } from "@/lib/sgt";
import { VIEWER_COOKIE } from "@/lib/actions";

// Thread viewer (spec §11, ADR 0035 §12): where proof links go. Messages up to
// the simulated `now`, each as avatar, author and text, with the id and date top
// right; the linked one (e.g. `#M02`) gets a blue dot after the name and a faint
// tint, with CSS `:target`, no JavaScript. When the window is wide and tall enough (`tall`) the page fits the window and only the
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
        // When the window is wide and tall enough (`tall`) only this list scrolls (the page stays still); `#M02` still scrolls the
        // linked message into view inside it. `relative` keeps positioned children inside it;
        // focusable so the keyboard can scroll it.
        <ol
          aria-label="Messages"
          tabIndex={0}
          className="relative flex flex-col divide-y divide-dashed divide-line rounded-card border border-line bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink tall:min-h-0 tall:overflow-y-auto"
        >
          {view.messages.map((message) => (
            <li
              key={message.id}
              id={message.id}
              className="group flex scroll-mt-4 items-start justify-between gap-4 px-4 py-3 target:bg-page"
            >
              {/* Left: a round avatar placeholder, then the author with the message under it.
                  The linked message gets a blue dot just right of the name. */}
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-well text-ink-muted"
                >
                  <UserIcon size={18} />
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex items-center gap-2 text-body font-semibold text-ink">
                    <span>{message.author}</span>
                    <span aria-hidden="true" className="hidden size-2 shrink-0 rounded-full bg-accent-blue group-target:inline-block" />
                    <span className="sr-only hidden group-target:inline">(linked message)</span>
                  </p>
                  <p className="max-w-prose text-body break-words text-ink">{message.text}</p>
                </div>
              </div>
              {/* Top right: the message id and date, both quiet meta text. */}
              <p className="flex shrink-0 items-center gap-1.5 text-meta whitespace-nowrap text-ink-muted tabular-nums">
                <span>{message.id}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={message.at}>{formatTime(message.at)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </PageShell>
  );
}
