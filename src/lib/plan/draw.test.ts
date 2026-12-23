import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { geometriesFitFrame } from "@/lib/garden-image";
import { describe, expect, it } from "vitest";
import { OBJECT_KINDS, USER_CREATABLE_KINDS } from "@/lib/garden-objects";
import { isLocalRingSelfIntersecting } from "@/lib/geo";
import { MAX_GEOMETRY_POINTS } from "@/lib/validation";
import {
  addPoint,
  measuredBand,
  cleanName,
  draftAsObject,
  draftGeometry,
  drawClassOf,
  drawIssue,
  drawKindsLike,
  drawMetrics,
  isDrawKind,
  newDraft,
  removeLastPoint,
  setRectSide,
  stepRectSide,
  toCreateInput,
  withName,
  withRect,
  type DrawDraft,
} from "./draw";

const poly = (kind: "patch" | "path" = "patch") => newDraft(kind, [0, 0])!;
function withPoints(d: DrawDraft, pts: [number, number][]): DrawDraft {
  return pts.reduce((acc, [x, y]) => addPoint(acc, x, y).draft, d);
}

describe("which kinds are drawn how", () => {
  it("follows the ticket", () => {
    expect(["bed", "greenhouse"].map(drawClassOf)).toEqual(["rect", "rect"]);
    expect(["patch", "building", "water", "other"].map(drawClassOf)).toEqual([
      "polygon",
      "polygon",
      "polygon",
      "polygon",
    ]);
    expect(["path", "hedge"].map(drawClassOf)).toEqual(["line", "line"]);
  });

  it("never draws the lawn, points or junk", () => {
    expect(isDrawKind("lawn")).toBe(false);
    for (const k of ["tree", "bush", "plant", "nope", "__proto__", "", null, undefined, 3]) {
      expect(isDrawKind(k)).toBe(false);
    }
    for (const k of OBJECT_KINDS) {
      if (!USER_CREATABLE_KINDS.includes(k)) expect(drawClassOf(k)).toBeNull();
    }
  });

  it("switches only among kinds drawn the same way", () => {
    expect(drawKindsLike("bed")).toEqual(["bed", "greenhouse"]);
    expect([...drawKindsLike("water")].sort()).toEqual(["building", "other", "patch", "water"]);
    expect([...drawKindsLike("hedge")].sort()).toEqual(["hedge", "path"]);
    expect(drawKindsLike("lawn")).toEqual([]);
  });
});

describe("rectangle", () => {
  it("starts centred with the kind's size and never dirty", () => {
    const d = newDraft("greenhouse", [3.123, -4.567])!;
    expect(d.rect).toEqual({ type: "rect", x: 3.12, y: -4.57, w: 6, h: 3, rot: 0 });
    expect(d.dirty).toBe(false);
    expect(drawMetrics(d)).toEqual({ type: "area", m2: 18 });
    expect(drawIssue("greenhouse", d)).toBeNull();
  });

  it("is larger at low zoom so its handles do not overlap", () => {
    const d = newDraft("bed", [0, 0], 5)!; // 5 px per metre: 2 m would be 10 px
    expect(d.rect!.w * 5).toBeGreaterThanOrEqual(120);
    expect(d.rect!.w / d.rect!.h).toBe(2);
  });

  it("starts inside the picture and the visible part of it (image garden)", () => {
    // A wide, short picture; the tap-aimed centre is far above it.
    const picture = { halfW: 50, halfH: 15 };
    const d = newDraft("greenhouse", [0, 44], 3, {
      picture,
      visible: { minX: -62, maxX: 62, minY: -12, maxY: 40 },
    })!;
    const r = d.rect!;
    expect(r.y + r.h / 2).toBeLessThanOrEqual(picture.halfH);
    expect(r.y - r.h / 2).toBeGreaterThanOrEqual(-12); // inside the visible span too
    expect(Math.abs(r.x) + r.w / 2).toBeLessThanOrEqual(picture.halfW);
  });

  it("never starts past the picture edge once rounded to cm (server slack is 1 mm)", () => {
    const frames = [
      { widthM: 300 * 0.016723, heightM: 1200 * 0.016723 }, // 5.0169 x 20.0676 m
      { widthM: 7.3333, heightM: 2.1111 },
    ];
    let seed = 42;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 400; i++) {
      frames.push({ widthM: 1 + rnd() * 80, heightM: 1 + rnd() * 80 });
    }
    for (const f of frames) {
      for (const kind of ["bed", "greenhouse"] as const) {
        const d = newDraft(kind, [(rnd() - 0.5) * 200, (rnd() - 0.5) * 200], 0.5 + rnd() * 30, {
          picture: { halfW: f.widthM / 2, halfH: f.heightM / 2 },
        })!;
        const frame = { ok: true as const, mpp: 1, ...f };
        expect(geometriesFitFrame([d.rect], frame), JSON.stringify({ f, rect: d.rect })).toBe(true);
      }
    }
  });

  it("lets the picture win when the visible span lies outside it", () => {
    const d = newDraft("bed", [200, 200], 40, {
      picture: { halfW: 10, halfH: 5 },
      visible: { minX: 150, maxX: 250, minY: 150, maxY: 250 },
    })!;
    expect(d.rect!.x + d.rect!.w / 2).toBeLessThanOrEqual(10);
    expect(d.rect!.y + d.rect!.h / 2).toBeLessThanOrEqual(5);
  });

  it("shrinks a rectangle larger than a tiny picture", () => {
    const d = newDraft("greenhouse", [0, 0], undefined, { picture: { halfW: 2, halfH: 1 } })!;
    expect(d.rect!.w).toBeLessThanOrEqual(4);
    expect(d.rect!.h).toBeLessThanOrEqual(2);
  });

  it("is unchanged without a fit (map gardens)", () => {
    expect(newDraft("bed", [900, -900])!.rect).toMatchObject({ x: 900, y: -900 });
  });

  it("steps and sets sides within limits", () => {
    let d = newDraft("bed", [0, 0])!;
    d = stepRectSide(d, "w", 1);
    expect(d.rect!.w).toBe(2.5);
    expect(d.dirty).toBe(true);
    d = setRectSide(d, "h", 0);
    expect(d.rect!.h).toBe(0.1);
    d = setRectSide(d, "h", 99999);
    expect(d.rect!.h).toBe(500);
    expect(setRectSide(d, "h", Number.NaN)).toBe(d);
    // never below the minimum even by stepping
    let tiny = setRectSide(d, "w", 0.1);
    tiny = stepRectSide(tiny, "w", -1);
    expect(tiny.rect!.w).toBe(0.1);
  });

  it("takes a dragged rect but ignores other geometry", () => {
    const d = newDraft("bed", [0, 0])!;
    const dragged = withRect(d, { type: "rect", x: 1, y: 1, w: 4, h: 2, rot: 0 });
    expect(dragged.rect!.w).toBe(4);
    expect(dragged.dirty).toBe(true);
    expect(withRect(d, { type: "point", x: 0, y: 0 })).toBe(d);
    expect(withRect(d, { type: "rect", x: 1, y: 1, w: 4, h: 2, rot: 0 }, false).dirty).toBe(false);
  });

  it("does not take taps for points", () => {
    const d = newDraft("bed", [0, 0])!;
    expect(addPoint(d, 1, 1)).toEqual({ draft: d, refused: "notDrawn" });
  });

  it("is what createObject receives", () => {
    const d = withName(newDraft("bed", [1, 2])!, "  Morkvos ");
    expect(toCreateInput("bed", d)).toEqual({
      kind: "bed",
      geometry: { type: "rect", x: 1, y: 2, w: 2, h: 1, rot: 0 },
      name: "Morkvos",
    });
  });
});

describe("polygon", () => {
  it("needs three corners and is not closed by repeating the first", () => {
    let d = poly();
    expect(drawIssue("patch", d)).toEqual({ type: "needMore", remaining: 3 });
    d = withPoints(d, [
      [0, 0],
      [4, 0],
    ]);
    expect(drawIssue("patch", d)).toEqual({ type: "needMore", remaining: 1 });
    expect(draftAsObject("patch", d)!.geometry.type).toBe("line");
    d = withPoints(d, [[4, 3]]);
    expect(drawIssue("patch", d)).toBeNull();
    expect(draftAsObject("patch", d)!.geometry).toEqual({
      type: "polygon",
      points: [
        [0, 0],
        [4, 0],
        [4, 3],
      ],
    });
    expect(toCreateInput("patch", d)!.geometry).toMatchObject({ type: "polygon" });
  });

  it("shows the live area", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ]);
    expect(drawMetrics(d)).toEqual({ type: "area", m2: 12, corners: 4 });
    expect(drawMetrics(poly())).toEqual({ type: "area", m2: 0, corners: 0 });
  });

  it("rejects a bow-tie and cannot be saved", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [4, 4],
      [4, 0],
      [0, 4],
    ]);
    expect(isLocalRingSelfIntersecting(d.points)).toBe(true);
    expect(drawIssue("patch", d)).toEqual({ type: "selfIntersecting" });
    expect(draftGeometry("patch", d)).toBeNull();
    expect(toCreateInput("patch", d)).toBeNull();
  });

  it("rejects a revisited corner and a fold-back as self-intersecting", () => {
    const touch = withPoints(poly(), [
      [0, 0],
      [4, 0],
      [4, 4],
      [2, 0], // lands on an edge
    ]);
    expect(drawIssue("patch", touch)).toEqual({ type: "selfIntersecting" });
  });

  it("rejects collinear corners and slivers as too small", () => {
    const line = withPoints(poly(), [
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(drawIssue("patch", line)).toEqual({ type: "collinear" });
    const sliver = withPoints(poly(), [
      [0, 0],
      [0.1, 0],
      [0.1, 0.1],
    ]);
    expect(drawIssue("patch", sliver)).toEqual({ type: "tooSmall" });
    expect(toCreateInput("patch", sliver)).toBeNull();
  });

  it("agrees with the server rules for every kind it can be saved as", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [4, 0],
      [4, 3],
    ]);
    for (const k of drawKindsLike("patch")) expect(toCreateInput(k, d)).not.toBeNull();
    // A polygon is not a bed.
    expect(draftGeometry("bed", d)).toBeNull();
  });
});

describe("line", () => {
  it("needs two points and shows its length", () => {
    let d = poly("path");
    expect(drawIssue("path", d)).toEqual({ type: "needMore", remaining: 2 });
    d = withPoints(d, [[0, 0]]);
    expect(drawIssue("path", d)).toEqual({ type: "needMore", remaining: 1 });
    d = withPoints(d, [
      [3, 0],
      [3, 4],
    ]);
    expect(drawIssue("path", d)).toBeNull();
    expect(drawMetrics(d)).toEqual({ type: "length", m: 7, points: 3 });
    expect(toCreateInput("path", d)!.geometry).toEqual({
      type: "line",
      points: [
        [0, 0],
        [3, 0],
        [3, 4],
      ],
    });
  });

  it("may cross itself (a path can loop)", () => {
    const d = withPoints(poly("path"), [
      [0, 0],
      [4, 4],
      [4, 0],
      [0, 4],
    ]);
    expect(drawIssue("path", d)).toBeNull();
  });
});

describe("placing points", () => {
  it("refuses a double tap on the same spot, non-finite and out-of-range taps", () => {
    const d = withPoints(poly(), [[1, 1]]);
    expect(addPoint(d, 1.01, 1).refused).toBe("tooClose");
    expect(addPoint(d, Number.NaN, 1).refused).toBe("outOfRange");
    expect(addPoint(d, 1e9, 1).refused).toBe("outOfRange");
    expect(addPoint(d, 2, 1).refused).toBeUndefined();
  });

  it("stops at the server's point limit", () => {
    let d = poly("path");
    for (let i = 0; i < MAX_GEOMETRY_POINTS; i++) d = addPoint(d, i, i % 2).draft;
    expect(d.points).toHaveLength(MAX_GEOMETRY_POINTS);
    expect(addPoint(d, 9999, 0).refused).toBe("tooMany");
    expect(drawIssue("path", d)).toBeNull();
  });

  it("undoes the last point only", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [1, 0],
    ]);
    expect(removeLastPoint(d).points).toEqual([[0, 0]]);
    expect(removeLastPoint(poly())).toEqual(poly());
  });

  it("marks the draft dirty only once something changed", () => {
    expect(poly().dirty).toBe(false);
    expect(addPoint(poly(), 1, 1).draft.dirty).toBe(true);
  });
});

describe("name", () => {
  it("is optional, single line and bounded", () => {
    expect(cleanName("a\nb\tc")).toBe("a b c");
    expect(cleanName("x".repeat(500))).toHaveLength(120);
    const d = newDraft("bed", [0, 0])!;
    expect(toCreateInput("bed", d)!.name).toBeNull();
    expect(toCreateInput("bed", withName(d, "   "))!.name).toBeNull();
  });
});

describe("copy", () => {
  const keys = (o: unknown, p = ""): string[] =>
    o && typeof o === "object"
      ? Object.entries(o).flatMap(([k, v]) => keys(v, `${p}${k}.`))
      : [p.slice(0, -1)];

  it("has the same planDraw keys in lt and en, and a title for every drawable kind", () => {
    expect(keys(lt.planDraw).sort()).toEqual(keys(en.planDraw).sort());
    for (const k of OBJECT_KINDS.filter(isDrawKind)) {
      expect(en.planDraw.title).toHaveProperty(k);
      expect(lt.planDraw.title).toHaveProperty(k);
    }
  });
});

describe("collinear corners and the first point", () => {
  it("says the corners are in a line, not that the outline crosses itself", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(drawIssue("patch", d)).toEqual({ type: "collinear" });
    const four = withPoints(poly(), [
      [0, 0],
      [1, 1],
      [2, 2],
      [5, 5],
    ]);
    expect(drawIssue("patch", four)).toEqual({ type: "collinear" });
  });
  it("refuses a tap on the first point as well as the last", () => {
    const d = withPoints(poly(), [
      [0, 0],
      [4, 0],
      [4, 3],
    ]);
    expect(addPoint(d, 0.01, 0.01).refused).toBe("tooClose");
  });
});

describe("measuredBand", () => {
  it("is the span between the lowest top element and the sheet, inset by the margin", () => {
    expect(measuredBand(667, [112, 160], 300, 28)).toEqual({ top: 188, bottom: 272 });
  });
  it("is null when something is missing, not finite, outside the layer or too thin", () => {
    expect(measuredBand(667, [], 300, 28)).toBeNull();
    expect(measuredBand(667, [100], null, 28)).toBeNull();
    expect(measuredBand(667, [Number.NaN], 300, 28)).toBeNull();
    expect(measuredBand(0, [100], 300, 28)).toBeNull();
    expect(measuredBand(667, [100], 700, 28)).toBeNull();
    expect(measuredBand(667, [100], 150, 28)).toBeNull();
  });
  it("docked to the right (#217): the column's own top and bottom, and its left edge as right", () => {
    // Real numbers: bar to 130, hint to 202, sheet from 255: undocked, no usable band.
    expect(measuredBand(295, [130, 202], 255, 28)).toBeNull();
    expect(measuredBand(295, [130, 202], 255, 28, { left: 334, top: 72, bottom: 255 })).toEqual({
      top: 100,
      bottom: 227,
      right: 306,
    });
    expect(measuredBand(295, [130, 202], 255, 28, { left: 40, top: 72, bottom: 255 })).toBeNull();
  });
});
