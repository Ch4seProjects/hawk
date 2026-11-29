// Shared class strings for the design system's buttons and chips (design-system skill).
// Buttons: fully round, 32px tall; one primary (black) per screen, the rest secondary.

const BUTTON_BASE =
  "inline-flex h-8 min-w-6 items-center justify-center gap-1.5 rounded-full px-3 text-body font-medium whitespace-nowrap disabled:cursor-wait disabled:opacity-60";

export const primaryButton = `${BUTTON_BASE} bg-ink text-white hover:bg-ink/85`;

export const secondaryButton = `${BUTTON_BASE} border border-line bg-card text-ink hover:bg-well`;

const META_CHIP_BASE = "inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-meta font-medium";

/** Small outlined meta chip: last checked, version, "no change for N days". */
export const metaChip = `${META_CHIP_BASE} text-ink-muted`;

/** The meta chip for a late check: the same chip with `text-late` instead of the muted ink. */
export const metaChipLate = `${META_CHIP_BASE} text-late`;

/** A filled pill (item states, badges); colours are added per use. */
export const pill = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-meta font-medium";

/** A text, date, time or number field (edit page). */
export const textField =
  "w-full rounded-card border border-line bg-card px-3 py-1.5 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink";

/** A round on/off chip (days, "only these people"); the selected one is filled. */
export const toggleChip = (on: boolean): string =>
  `inline-flex h-7 items-center rounded-full border px-2.5 text-meta font-medium ${
    on ? "border-ink bg-ink text-white" : "border-line bg-card text-ink hover:bg-well"
  }`;

/** A round icon-only button (remove a row). */
export const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-well hover:text-ink";
