import { describe, expect, it } from "vitest";
import {
  boundaryPayload,
  normalizeBearing,
  planRotationSchema,
  ringFromStoredBoundary,
  rotateBearing,
  sameRing,
  settingsPlotKind,
  updateGardenSettingsSchema,
} from "@/lib/garden-settings";

const open = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
] as const;

describe("bearing", () => {
  it("normalises into [0, 360)", () => {
    expect(normalizeBearing(-90)).toBe(270);
    expect(normalizeBearing(360)).toBe(0);
    expect(normalizeBearing(725)).toBe(5);
    expect(normalizeBearing(Number.NaN)).toBe(0);
  });
  it("rotates in quarter turns and wraps", () => {
    expect(rotateBearing(0, -90)).toBe(270);
    expect(rotateBearing(270, 90)).toBe(0);
    expect(rotateBearing(null, 90)).toBe(90);
  });
  it("schema rounds, wraps and rejects non-finite", () => {
    expect(planRotationSchema.parse({ bearingDeg: -90 }).bearingDeg).toBe(270);
    expect(planRotationSchema.parse({ bearingDeg: 359.99 }).bearingDeg).toBe(0);
    expect(planRotationSchema.safeParse({ bearingDeg: Infinity }).success).toBe(false);
    expect(planRotationSchema.safeParse({ bearingDeg: "90" }).success).toBe(false);
  });
});

describe("updateGardenSettingsSchema", () => {
  const ok = { name: " Sodas ", address: " Vilnius ", mapVeil: 55 };
  it("trims and accepts", () => {
    expect(updateGardenSettingsSchema.parse(ok)).toEqual({
      name: "Sodas",
      address: "Vilnius",
      mapVeil: 55,
    });
  });
  it("blank address becomes null", () => {
    expect(updateGardenSettingsSchema.parse({ ...ok, address: "  " }).address).toBeNull();
  });
  it("rejects empty name, long name, bad veil", () => {
    expect(updateGardenSettingsSchema.safeParse({ ...ok, name: " " }).success).toBe(false);
    expect(updateGardenSettingsSchema.safeParse({ ...ok, name: "x".repeat(81) }).success).toBe(
      false,
    );
    expect(updateGardenSettingsSchema.safeParse({ ...ok, mapVeil: 101 }).success).toBe(false);
    expect(updateGardenSettingsSchema.safeParse({ ...ok, mapVeil: -1 }).success).toBe(false);
    expect(updateGardenSettingsSchema.safeParse({ ...ok, mapVeil: 5.5 }).success).toBe(false);
  });
  it("strips client-sent grid/area fields", () => {
    const r = updateGardenSettingsSchema.parse({ ...ok, gridCols: 99, areaM2: 5 });
    expect(r).not.toHaveProperty("gridCols");
    expect(r).not.toHaveProperty("areaM2");
  });
});

describe("ring helpers", () => {
  const stored = {
    type: "Polygon" as const,
    coordinates: [[...open.map((p) => [...p]), [...open[0]]]],
  };
  it("drops the closing point", () => {
    expect(ringFromStoredBoundary(stored)).toEqual(open.map((p) => [...p]));
  });
  it("returns null for V1 or malformed boundaries", () => {
    expect(ringFromStoredBoundary(null)).toBeNull();
    expect(ringFromStoredBoundary({ type: "Polygon", coordinates: [] })).toBeNull();
    expect(
      ringFromStoredBoundary({
        type: "Polygon",
        coordinates: [
          [
            [1, 1],
            [2, 2],
            [1, 1],
          ],
        ],
      }),
    ).toBeNull();
  });
  it("sameRing detects moves and length changes", () => {
    const a = ringFromStoredBoundary(stored)!;
    expect(
      sameRing(
        a,
        a.map((p) => [...p] as [number, number]),
      ),
    ).toBe(true);
    expect(sameRing(a, [[25.28, 54.68], ...a.slice(1, 2), [0, 0]])).toBe(false);
    expect(sameRing(a, a.slice(0, 2))).toBe(false);
  });
  it("boundaryPayload closes the ring", () => {
    const p = boundaryPayload(ringFromStoredBoundary(stored)!);
    expect(p.coordinates[0]).toHaveLength(4);
    expect(p.coordinates[0][3]).toEqual(p.coordinates[0][0]);
  });
});

describe("settingsPlotKind", () => {
  const ring = [
    [0, 0],
    [1, 0],
    [1, 1],
  ] as const;
  it("routes an image garden to the image section whether or not its outline is readable", () => {
    expect(settingsPlotKind({ hasImagePlan: true, hasBackgroundUrl: true, ring })).toBe("image");
    expect(settingsPlotKind({ hasImagePlan: true, hasBackgroundUrl: true, ring: null })).toBe(
      "image",
    );
  });
  it("never sends an image garden to the V1 form", () => {
    expect(settingsPlotKind({ hasImagePlan: false, hasBackgroundUrl: true, ring: null })).toBe(
      "none",
    );
  });
  it("keeps map and V1 gardens as they were", () => {
    expect(settingsPlotKind({ hasImagePlan: false, hasBackgroundUrl: false, ring })).toBe("map");
    expect(settingsPlotKind({ hasImagePlan: false, hasBackgroundUrl: false, ring: null })).toBe(
      "v1",
    );
  });
});
