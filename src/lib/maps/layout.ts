/**
 * Bottom strip the boundary projection keeps clear (it used to hold the map
 * provider's attribution). The outline editors and the veil still reserve it,
 * so the geometry in `lib/boundary/screen.ts` and its tests stay as they are.
 */
export const MAP_ATTRIBUTION_SAFE_PX = 32;
