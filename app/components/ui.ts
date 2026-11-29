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
