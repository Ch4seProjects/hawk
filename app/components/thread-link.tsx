import { proofLabel } from "@/app/components/format";

/**
 * "Link to thread": goes to the message in the thread viewer. Shared by the
 * block card and Latest alerts. The screen-reader name says which item and
 * message, so several links on one screen are told apart.
 */
export function ThreadLink({ link, label }: { link: string; label: string }) {
  return (
    // A plain link (full load), so the thread page's CSS :target highlight applies on arrival.
    <a href={link} className="text-meta font-medium whitespace-nowrap text-ink underline underline-offset-2">
      Link to thread
      <span className="sr-only">{` for ${label} (${proofLabel(link).replace("Proof: ", "")})`}</span>
    </a>
  );
}
