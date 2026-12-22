import { describe, expect, it } from "vitest";
import { validateObjectInput } from "@/lib/garden-objects";
import {
  bedRect,
  blockCorners,
  blockSizeM,
  clampCell,
  defaultPlacement,
  gridToLocal,
  linkV1PlanSchema,
  normalizeRotation,
  v1BannerCookieName,
  type Placement,
} from "./v1-migration";

const GRID = { cols: 12, rows: 12 };
const ID: Placement = { cellM: 1, rotationDeg: 0, offset: { x: 0, y: 0 } };
const boundary = {
  type: "Polygon" as const,
  coordinates: [
    [
      [25.28, 54.68],
      [25.2802, 54.68],
      [25.2802, 54.6802],
      [25.28, 54.6802],
    ],
  ],
};
const valid = { cellM: 1, rotationDeg: -8, offset: { x: 1, y: 2 }, boundary };

describe("linkV1PlanSchema", () => {
  it("accepts a normal request", () => {
    expect(linkV1PlanSchema.safeParse(valid).success).toBe(true);
  });
  it.each([
    ["zero cell", { cellM: 0 }],
    ["tiny cell", { cellM: 0.01 }],
    ["huge cell", { cellM: 11 }],
    ["NaN cell", { cellM: Number.NaN }],
    ["string cell", { cellM: "1" }],
    ["rotation out of range", { rotationDeg: 361 }],
    ["Infinity rotation", { rotationDeg: Infinity }],
    ["offset too far", { offset: { x: 5001, y: 0 } }],
    ["offset missing y", { offset: { x: 0 } }],
    ["no boundary", { boundary: undefined }],
    ["boundary of junk", { boundary: "x" }],
  ])("rejects %s", (_name, patch) => {
    expect(linkV1PlanSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe("bedRect", () => {
  it("maps grid cells to metres: y flips, centre of the grid is the offset", () => {
    // 12x12 at 1 m: bed 2x1 at the top-left cell (0,0).
    const r = bedRect({ gridX: 0, gridY: 0, gridW: 2, gridH: 1 }, GRID, ID);
    expect(r).toEqual({ type: "rect", x: -5, y: 5.5, w: 2, h: 1, rot: 0 });
  });
  it("scales by the cell size and applies the offset", () => {
    const r = bedRect({ gridX: 6, gridY: 6, gridW: 1, gridH: 1 }, GRID, {
      cellM: 2.5,
      rotationDeg: 0,
      offset: { x: 10, y: -4 },
    });
    expect(r).toMatchObject({ x: 11.25, y: -5.25, w: 2.5, h: 2.5 });
  });
  it("rotates counter-clockwise about the block centre and stores the same rot", () => {
    const r = bedRect({ gridX: 0, gridY: 0, gridW: 2, gridH: 1 }, GRID, {
      ...ID,
      rotationDeg: 90,
    });
    // (-5, 5.5) rotated 90 deg CCW is (-5.5, -5).
    expect(r.x).toBeCloseTo(-5.5, 3);
    expect(r.y).toBeCloseTo(-5, 3);
    expect(r.rot).toBe(90);
  });
  it("keeps beds rigid: neighbouring cells stay one cell apart whatever the rotation", () => {
    const a = bedRect({ gridX: 3, gridY: 3, gridW: 1, gridH: 1 }, GRID, {
      ...ID,
      rotationDeg: 33,
      cellM: 1.5,
    });
    const b = bedRect({ gridX: 4, gridY: 3, gridW: 1, gridH: 1 }, GRID, {
      ...ID,
      rotationDeg: 33,
      cellM: 1.5,
    });
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(1.5, 2);
  });
  it("normalises the rotation into (-180, 180] and is valid bed geometry", () => {
    const r = bedRect({ gridX: 0, gridY: 0, gridW: 2, gridH: 1 }, GRID, {
      ...ID,
      rotationDeg: 270,
    });
    expect(r.rot).toBe(-90);
    expect(validateObjectInput("bed", r, {}).success).toBe(true);
  });
  it("treats a degenerate 0x0 bed as one cell instead of producing a 0 size", () => {
    const r = bedRect({ gridX: 0, gridY: 0, gridW: 0, gridH: 0 }, GRID, ID);
    expect(r).toMatchObject({ w: 1, h: 1 });
  });
  it("rounds to a millimetre", () => {
    const r = bedRect({ gridX: 1, gridY: 1, gridW: 1, gridH: 1 }, GRID, {
      cellM: 0.3333,
      rotationDeg: 17,
      offset: { x: 0.123456, y: 0 },
    });
    for (const v of [r.x, r.y, r.w, r.h]) expect(v * 1000).toBeCloseTo(Math.round(v * 1000), 6);
  });
});

describe("blockCorners / blockSizeM / gridToLocal", () => {
  it("returns the four corners of the whole grid, top-left first", () => {
    expect(blockCorners({ cols: 4, rows: 2 }, ID)).toEqual([
      [-2, 1],
      [2, 1],
      [2, -1],
      [-2, -1],
    ]);
  });
  it("agrees with bedRect for a bed covering the whole grid", () => {
    const grid = { cols: 5, rows: 3 };
    const p: Placement = { cellM: 0.8, rotationDeg: 25, offset: { x: 3, y: 4 } };
    const r = bedRect({ gridX: 0, gridY: 0, gridW: 5, gridH: 3 }, grid, p);
    expect(r.x).toBeCloseTo(3, 3);
    expect(r.y).toBeCloseTo(4, 3);
    const [x, y] = gridToLocal(0, 0, grid, p);
    expect(Number.isFinite(x + y)).toBe(true);
  });
  it("reports the size in metres", () => {
    expect(blockSizeM(GRID, 1)).toEqual({ w: 12, h: 12 });
    expect(blockSizeM({ cols: 10, rows: 4 }, 0.55)).toEqual({ w: 5.5, h: 2.2 });
  });
});

describe("normalizeRotation / clampCell", () => {
  it.each([
    [0, 0],
    [180, 180],
    [-180, 180],
    [190, -170],
    [-190, 170],
    [360, 0],
    [725, 5],
  ])("normalizeRotation(%s) = %s", (input, out) => {
    expect(normalizeRotation(input)).toBe(out);
  });
  it("clamps and rounds the cell size, and falls back on NaN", () => {
    expect(clampCell(0)).toBe(0.1);
    expect(clampCell(99)).toBe(10);
    expect(clampCell(1.234)).toBe(1.25);
    expect(clampCell(Number.NaN)).toBe(1);
  });
});

describe("defaultPlacement", () => {
  it("fits the block inside the plot, centred, unrotated", () => {
    const ring: [number, number][] = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ];
    const p = defaultPlacement(ring, GRID);
    expect(p.rotationDeg).toBe(0);
    expect(p.offset).toEqual({ x: 0, y: 0 });
    expect(p.cellM * 12).toBeLessThanOrEqual(20);
    expect(p.cellM).toBeGreaterThan(1);
  });
  it("falls back to 1 m for an empty ring or an empty grid", () => {
    expect(defaultPlacement([], GRID).cellM).toBe(1);
    expect(defaultPlacement([[0, 0]], { cols: 0, rows: 0 }).cellM).toBe(1);
  });
});

describe("banner cookie", () => {
  it("is per garden", () => {
    expect(v1BannerCookieName("g1")).not.toBe(v1BannerCookieName("g2"));
  });
});
