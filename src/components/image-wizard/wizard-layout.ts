/**
 * Shared sizing for the full-height wizard steps (scale, outline, place).
 *
 * The step is exactly as tall as the room between the top bar and the tab bar:
 * 4rem bar + 1rem main padding + 1rem breathing room, minus the tab bar's real
 * height. `BottomNav` publishes that height as `--bottom-nav-h` (measured, so
 * safe-area insets and larger system fonts are included); 4.75rem is only the
 * value before the first measurement. The negative bottom margin cancels the
 * shell's own bottom padding (`pb-28`, `md:pb-10`), which otherwise made the
 * page scroll behind the tab bar. Settings dialogs override height and margin.
 */
export const WIZARD_ROOT =
  "flex h-[calc(100dvh-6rem-var(--bottom-nav-h,4.75rem))] min-h-0 -mb-28 flex-col gap-3 md:-mb-10 landscape-short:flex-row landscape-short:gap-2";

/** The picture half: grows to fill whatever the panel leaves. */
export const WIZARD_MAP = "relative min-h-24 flex-1 overflow-hidden rounded-3xl bg-muted";

/** The controls half: capped in portrait, a fixed side column when turned sideways. */
export const WIZARD_PANEL =
  "flex max-h-[65%] flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl short:p-3 landscape-short:max-h-none landscape-short:w-[26rem] landscape-short:max-w-[60%] landscape-short:shrink-0";

/** The scrolling part of the panel; Back/Next stay pinned below it. */
export const WIZARD_SCROLLER = "flex min-h-0 flex-col gap-3 overflow-y-auto landscape-short:gap-2";
