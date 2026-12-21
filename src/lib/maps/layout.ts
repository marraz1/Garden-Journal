/**
 * Attribution contract (R1.8). Google renders its logo (bottom-left) and
 * copyright text (bottom-right) inside the map's own DOM, in the bottom
 * strip of the map box. Nothing of ours may cover that strip:
 *
 *  - the veil is masked out of the bottom MAP_ATTRIBUTION_SAFE_PX;
 *  - floating UI (sheets, cards, bottom nav) must either end above the map box
 *    (use PlanMapLayer's `insetBottom`) or stay out of the bottom strip;
 *  - overlay layers use `pointer-events-none` unless they hold controls.
 *
 * 32px covers the logo plus a one-line copyright; mobile may wrap it to two
 * lines, so keep this generous.
 */
export const MAP_ATTRIBUTION_SAFE_PX = 32;
