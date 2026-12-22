/**
 * Pure (no I/O) parts of the V1 -> V2 plan migration (V2-31, requirements §7).
 *
 * A V1 garden has a grid plan (`grid_cols x grid_rows` cells, beds at integer
 * cell positions). Linking overlays that grid on the map as ONE rigid block:
 * the owner picks the cell size in metres, a rotation and an offset, and every
 * bed becomes a `rect` object from the same transform. The server action and
 * the placement overlay both call `bedRect` / `blockCorners`, so what the owner
 * sees while dragging is exactly what is stored.
 *
 * Frames and conventions:
 * - Local metres relative to the garden origin: x EAST, y NORTH (y-up).
 * - The block is centred on `offset` (the centre of the whole grid, not of a
 *   bed) and rotated about that centre.
 * - `rotationDeg` is COUNTER-CLOCKWISE in the y-up frame, the same convention
 *   as `rect.rot`, so a bed's `rot` is simply the block's rotation.
 * - Grid y grows DOWN (screen convention), local y grows UP, hence the flip.
 */
import { z } from "zod";
import { boundarySchema, MAX_ORIGIN_DISTANCE_M } from "@/lib/garden-boundary";
import type { LocalPoint } from "@/lib/geo";

/** Smallest / largest cell: 10 cm .. 10 m. A 30 x 30 grid at 10 m is 300 m, still a garden. */
export const CELL_M_MIN = 0.1;
export const CELL_M_MAX = 10;
export const CELL_M_STEP = 0.1;
export const ROTATION_MIN_DEG = -180;
export const ROTATION_MAX_DEG = 180;

export const linkV1PlanSchema = z.object({
  cellM: z.number().finite().min(CELL_M_MIN).max(CELL_M_MAX),
  rotationDeg: z.number().finite().min(-360).max(360),
  /** Block centre, metres east / north of the garden origin. */
  offset: z.object({
    x: z.number().finite().min(-MAX_ORIGIN_DISTANCE_M).max(MAX_ORIGIN_DISTANCE_M),
    y: z.number().finite().min(-MAX_ORIGIN_DISTANCE_M).max(MAX_ORIGIN_DISTANCE_M),
  }),
  /**
   * The plot outline from wizard step 1. Required while the garden has none
   * (every V1 garden); sent in the same call so that a failure cannot leave a
   * half-migrated garden with a boundary but a grid plan.
   */
  boundary: boundarySchema,
});
export type LinkV1PlanInput = z.infer<typeof linkV1PlanSchema>;

export type Placement = Pick<LinkV1PlanInput, "cellM" | "rotationDeg" | "offset">;

export interface GridDims {
  cols: number;
  rows: number;
}

export interface GridBed {
  gridX: number;
  gridY: number;
  gridW: number;
  gridH: number;
}

export type BedRect = {
  type: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
};

/** Rounds to a millimetre so float noise never reaches the database. */
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Wraps to (-180, 180]. */
export function normalizeRotation(deg: number): number {
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

function rotate([x, y]: LocalPoint, deg: number): LocalPoint {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

/** Grid-local point (cells, y down, from the grid's top-left) -> local metres. */
export function gridToLocal(
  gx: number,
  gy: number,
  grid: GridDims,
  placement: Placement,
): LocalPoint {
  const centred: LocalPoint = [
    (gx - grid.cols / 2) * placement.cellM,
    (grid.rows / 2 - gy) * placement.cellM,
  ];
  const [x, y] = rotate(centred, placement.rotationDeg);
  return [x + placement.offset.x, y + placement.offset.y];
}

/** The rectangle stored for a V1 bed. A degenerate (0-size) V1 bed is treated as one cell. */
export function bedRect(bed: GridBed, grid: GridDims, placement: Placement): BedRect {
  const w = Math.max(1, bed.gridW);
  const h = Math.max(1, bed.gridH);
  const [x, y] = gridToLocal(bed.gridX + w / 2, bed.gridY + h / 2, grid, placement);
  return {
    type: "rect",
    x: mm(x),
    y: mm(y),
    w: mm(w * placement.cellM),
    h: mm(h * placement.cellM),
    rot: mm(normalizeRotation(placement.rotationDeg)),
  };
}

/** Corners of the whole grid block, clockwise on screen from the top-left. */
export function blockCorners(grid: GridDims, placement: Placement): LocalPoint[] {
  return [
    gridToLocal(0, 0, grid, placement),
    gridToLocal(grid.cols, 0, grid, placement),
    gridToLocal(grid.cols, grid.rows, grid, placement),
    gridToLocal(0, grid.rows, grid, placement),
  ];
}

/** Size of the grid in metres, for the "12 x 12 m" summary. */
export function blockSizeM(grid: GridDims, cellM: number): { w: number; h: number } {
  return { w: mm(grid.cols * cellM), h: mm(grid.rows * cellM) };
}

/** Clamps and rounds a typed or dragged cell size to the supported range (0.05 m resolution). */
export function clampCell(cellM: number): number {
  if (!Number.isFinite(cellM)) return 1;
  const rounded = Math.round(cellM * 20) / 20;
  return Math.min(CELL_M_MAX, Math.max(CELL_M_MIN, rounded));
}

/**
 * Starting placement: a block that fits inside the plot's bounding box with a
 * margin, centred on it, unrotated. `ringLocal` is the boundary in local metres.
 */
export function defaultPlacement(ringLocal: readonly LocalPoint[], grid: GridDims): Placement {
  const xs = ringLocal.map((p) => p[0]);
  const ys = ringLocal.map((p) => p[1]);
  if (xs.length === 0 || grid.cols <= 0 || grid.rows <= 0) {
    return { cellM: 1, rotationDeg: 0, offset: { x: 0, y: 0 } };
  }
  const bw = Math.max(...xs) - Math.min(...xs);
  const bh = Math.max(...ys) - Math.min(...ys);
  const fit = Math.min(bw / grid.cols, bh / grid.rows) * 0.8;
  return {
    cellM: Number.isFinite(fit) && fit > 0 ? clampCell(fit) : 1,
    rotationDeg: 0,
    offset: {
      x: mm((Math.max(...xs) + Math.min(...xs)) / 2),
      y: mm((Math.max(...ys) + Math.min(...ys)) / 2),
    },
  };
}

/**
 * "Later" on the banner is remembered per user and garden in a cookie whose
 * name carries the garden id and whose value is the user id: a different user
 * on the same browser still sees the card. No schema change is needed.
 */
export const V1_BANNER_COOKIE_PREFIX = "gj_v1_later_";
export const v1BannerCookieName = (gardenId: string) => `${V1_BANNER_COOKIE_PREFIX}${gardenId}`;
