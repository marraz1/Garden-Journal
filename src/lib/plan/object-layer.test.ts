import { describe, expect, it } from "vitest";
import { project } from "@/lib/boundary/screen";
import { toLngLat } from "@/lib/geo";
import type { Geometry } from "@/lib/validation";
import {
  areaHitReach,
  containsPoint,
  cssMatrix,
  inBounds,
  interiorPoint,
  uprightMatrix,
  viewBounds,
  geometryPath,
  hitTestObjects,
  labelAnchor,
  localToScreen,
  objectTransform,
  pixelsPerMetre,
  pointRadius,
  screenToLocal,
  shapeClass,
  sortForRender,
  type ObjectCamera,
  type PlanObject,
} from "./object-layer";

const origin = { lat: 54.7, lng: 25.3 };
const cam = (over: Partial<ObjectCamera> = {}): ObjectCamera => ({
  center: origin,
  zoom: 20,
  width: 400,
  height: 600,
  heading: 0,
  ...over,
});
const obj = (
  id: string,
  kind: PlanObject["kind"],
  geometry: PlanObject["geometry"],
): PlanObject => ({
  id,
  kind,
  name: null,
  geometry,
  family: null,
});

describe("objectTransform", () => {
  it("puts the origin at the box centre when the map is centred on it", () => {
    const t = objectTransform(cam(), origin);
    expect(t.ox).toBeCloseTo(200, 6);
    expect(t.oy).toBeCloseTo(300, 6);
  });

  it("agrees with per-vertex Web Mercator projection at garden scale", () => {
    const c = cam({ center: { lat: 54.7002, lng: 25.3003 } });
    const t = objectTransform(c, origin);
    for (const [x, y] of [
      [10, 5],
      [-20, 30],
      [40, -40],
    ] as const) {
      const direct = project(c, toLngLat([x, y], origin));
      const viaMatrix = localToScreen(t, x, y);
      expect(viaMatrix.x).toBeCloseTo(direct.x, 0);
      expect(viaMatrix.y).toBeCloseTo(direct.y, 0);
    }
  });

  it("north is up at heading 0 and east is up at heading 90", () => {
    const t0 = objectTransform(cam(), origin);
    const north = localToScreen(t0, 0, 10);
    expect(north.x).toBeCloseTo(t0.ox, 6);
    expect(north.y).toBeLessThan(t0.oy);

    const t90 = objectTransform(cam({ heading: 90 }), origin);
    const east = localToScreen(t90, 10, 0);
    expect(east.x).toBeCloseTo(t90.ox, 6);
    expect(east.y).toBeLessThan(t90.oy);
  });

  it("rotating the heading keeps the box centre fixed", () => {
    const c = cam({ center: { lat: 54.7001, lng: 25.3002 } });
    const centreLocal = screenToLocal(objectTransform({ ...c, heading: 0 }, origin), 200, 300);
    for (const heading of [30, 135, 270]) {
      const t = objectTransform({ ...c, heading }, origin);
      const p = localToScreen(t, centreLocal[0], centreLocal[1]);
      expect(p.x).toBeCloseTo(200, 4);
      expect(p.y).toBeCloseTo(300, 4);
    }
  });

  it("screenToLocal inverts localToScreen", () => {
    const t = objectTransform(cam({ heading: 37 }), origin);
    const p = localToScreen(t, 12.5, -7);
    const [x, y] = screenToLocal(t, p.x, p.y);
    expect(x).toBeCloseTo(12.5, 6);
    expect(y).toBeCloseTo(-7, 6);
  });

  it("scale doubles per zoom level", () => {
    expect(pixelsPerMetre(54.7, 20) / pixelsPerMetre(54.7, 19)).toBeCloseTo(2, 9);
  });
});

describe("rect rotation on screen", () => {
  it("rot 90 CCW turns the long axis from east-west to north-south", () => {
    const t = objectTransform(cam(), origin);
    const rect = { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 90 } as const;
    const nums = geometryPath(rect)!
      .match(/-?\d+(\.\d+)?/g)!
      .map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    // w=4 now spans y, h=2 spans x
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2);
    // and appears taller than wide on a north-up screen
    const c = localToScreen(t, 2, 1);
    const d = localToScreen(t, 2, -1);
    expect(Math.abs(c.y - d.y)).toBeGreaterThan(0);
  });
});

describe("geometryPath", () => {
  it("returns null for points and open paths for lines", () => {
    expect(geometryPath({ type: "point", x: 1, y: 2 })).toBeNull();
    expect(
      geometryPath({
        type: "line",
        points: [
          [0, 0],
          [3, 4],
        ],
      }),
    ).toBe("M0 0L3 4");
  });

  it("closes polygons and draws every lawn ring (holes included)", () => {
    const sq = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [0, 0],
    ] as [number, number][];
    const hole = [
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 1],
    ] as [number, number][];
    const d = geometryPath({ type: "multipolygon", polygons: [{ outer: sq, holes: [hole] }] })!;
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d.match(/Z/g)).toHaveLength(2);
  });
});

describe("ordering", () => {
  it("paints lawn, then areas (big first), then lines, then points", () => {
    const lawn = obj("lawn", "lawn", {
      type: "multipolygon",
      polygons: [
        {
          outer: [
            [0, 0],
            [9, 0],
            [9, 9],
            [0, 0],
          ],
          holes: [],
        },
      ],
    });
    const small = obj("small", "bed", { type: "rect", x: 0, y: 0, w: 1, h: 1, rot: 0 });
    const big = obj("big", "patch", {
      type: "polygon",
      points: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
    });
    const line = obj("line", "path", {
      type: "line",
      points: [
        [0, 0],
        [5, 5],
      ],
    });
    const tree = obj("tree", "tree", { type: "point", x: 1, y: 1 });
    const order = sortForRender([tree, line, small, lawn, big]).map((o) => o.id);
    expect(order).toEqual(["lawn", "big", "small", "line", "tree"]);
  });

  it("does not mutate its input", () => {
    const a = obj("a", "tree", { type: "point", x: 0, y: 0 });
    const b = obj("b", "bed", { type: "rect", x: 0, y: 0, w: 1, h: 1, rot: 0 });
    const input = [a, b];
    sortForRender(input);
    expect(input.map((o) => o.id)).toEqual(["a", "b"]);
  });

  it("classifies shapes", () => {
    expect(shapeClass(obj("x", "tree", { type: "point", x: 0, y: 0 }))).toBe("point");
    expect(shapeClass(obj("x", "bed", { type: "rect", x: 0, y: 0, w: 1, h: 1, rot: 0 }))).toBe(
      "area",
    );
  });
});

describe("hit testing", () => {
  const bed = obj("bed", "bed", { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 0 });
  const lawn = obj("lawn", "lawn", {
    type: "multipolygon",
    polygons: [
      {
        outer: [
          [-10, -10],
          [10, -10],
          [10, 10],
          [-10, 10],
          [-10, -10],
        ],
        holes: [
          [
            [-2, -1],
            [2, -1],
            [2, 1],
            [-2, 1],
            [-2, -1],
          ],
        ],
      },
    ],
  });

  it("picks the bed over the lawn and the lawn outside the bed", () => {
    expect(hitTestObjects([lawn, bed], 0, 0, 0.1)?.id).toBe("bed");
    expect(hitTestObjects([lawn, bed], 6, 6, 0.1)?.id).toBe("lawn");
    expect(hitTestObjects([lawn, bed], 50, 50, 0.1)).toBeNull();
  });

  it("honours rect rotation", () => {
    const rot = obj("r", "bed", { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 90 });
    expect(containsPoint(rot, 0, 1.8, 0)).toBe(true);
    expect(containsPoint(rot, 1.8, 0, 0)).toBe(false);
  });

  it("makes thin lines and tiny points tappable via finger tolerance", () => {
    const hedge = obj("h", "hedge", {
      type: "line",
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    expect(containsPoint(hedge, 5, 0.5, 0.1)).toBe(false);
    expect(containsPoint(hedge, 5, 0.5, 0.6)).toBe(true);
    const plant = obj("p", "plant", { type: "point", x: 0, y: 0 });
    expect(containsPoint(plant, 0.4, 0, 0)).toBe(false);
    expect(containsPoint(plant, 0.4, 0, 0.5)).toBe(true);
  });

  it("points win over the area beneath them", () => {
    const tree = obj("tree", "tree", { type: "point", x: 0, y: 0, r: 1 });
    expect(hitTestObjects([tree, bed], 0.2, 0.2, 0.1)?.id).toBe("tree");
  });
});

describe("small area hit halo", () => {
  // 3 px per metre (fit zoom on a phone): a 4x2 m bed is 12x6 px, so the halo
  // must grow it to a 44px target.
  const S = 3;
  const TOL = 22 / S;
  const MIN = 44 / S;
  const bed = obj("bed", "bed", { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 0 });
  const lawn = obj("lawn", "lawn", { type: "rect", x: 0, y: 0, w: 80, h: 80, rot: 0 });

  it("reaches half the shortfall on each side, in metres", () => {
    expect(areaHitReach(bed, MIN)).toBeCloseTo((MIN - 2) / 2, 6);
    // 44px across on the narrow side after growing by the reach.
    expect((2 + 2 * areaHitReach(bed, MIN)) * S).toBeCloseTo(44, 6);
  });

  it("adds nothing for big areas, lines, points, the lawn or when disabled", () => {
    const big = obj("big", "bed", { type: "rect", x: 0, y: 0, w: 30, h: 30, rot: 0 });
    expect(areaHitReach(big, MIN)).toBe(0);
    expect(areaHitReach(lawn, MIN)).toBe(0);
    expect(areaHitReach(bed, 0)).toBe(0);
    const hedge = obj("h", "hedge", {
      type: "line",
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    expect(areaHitReach(hedge, MIN)).toBe(0);
    expect(areaHitReach(obj("p", "tree", { type: "point", x: 0, y: 0 }), MIN)).toBe(0);
  });

  it("selects a tiny bed from a tap that misses it by finger distance", () => {
    // 15 px (5 m) beside the 4 m wide bed: a miss without the halo.
    expect(hitTestObjects([bed], 7, 0, TOL)).toBeNull();
    expect(hitTestObjects([bed], 7, 0, TOL, MIN)?.id).toBe("bed");
    // The halo is bounded: 30 px away is still empty ground.
    expect(hitTestObjects([bed], 12, 0, TOL, MIN)).toBeNull();
    expect(hitTestObjects([bed], 0, 8, TOL, MIN)).toBeNull();
  });

  it("works for polygons and rotated rects", () => {
    const poly = obj("poly", "bed", {
      type: "polygon",
      points: [
        [0, 0],
        [4, 0],
        [4, 2],
        [0, 2],
      ],
    });
    expect(hitTestObjects([poly], 8, 1, TOL, MIN)?.id).toBe("poly");
    const rot = obj("rot", "bed", { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 90 });
    expect(hitTestObjects([rot], 0, 7, TOL, MIN)?.id).toBe("rot");
    expect(hitTestObjects([rot], 9, 0, TOL, MIN)).toBeNull();
  });

  it("beats the lawn behind it, but never a point or a neighbouring bed under the finger", () => {
    expect(hitTestObjects([lawn, bed], 7, 0, TOL, MIN)?.id).toBe("bed");
    // Without the option the lawn would take this tap.
    expect(hitTestObjects([lawn, bed], 7, 0, TOL)?.id).toBe("lawn");
    const tree = obj("tree", "tree", { type: "point", x: 6, y: 0, r: 0.5 });
    expect(hitTestObjects([lawn, bed, tree], 6, 0, TOL, MIN)?.id).toBe("tree");
    const next = obj("next", "bed", { type: "rect", x: 8, y: 0, w: 4, h: 2, rot: 0 });
    // Inside `next`, though also within `bed`'s halo.
    expect(hitTestObjects([bed, next], 7, 0, TOL, MIN)?.id).toBe("next");
  });

  it("picks the nearest outline when halos overlap, whatever the paint order", () => {
    // Smaller areas paint later (on top). `bed` (small, on top) is 1.5 m from the tap;
    // `wide` (bigger, lower) is 3.5 m away yet its halo reaches too, and it comes last in the
    // top-down scan, so only the nearest-outline rule keeps the tap on `bed`.
    const wide = obj("wide", "bed", { type: "rect", x: 10, y: 0, w: 6, h: 3, rot: 0 });
    expect(areaHitReach(wide, MIN)).toBeGreaterThan(3.5);
    expect(hitTestObjects([wide, bed], 3.5, 0, TOL, MIN)?.id).toBe("bed");
    // Mirror: nearer to the lower, bigger one.
    expect(hitTestObjects([wide, bed], 6.2, 0, TOL, MIN)?.id).toBe("wide");
  });

  it("leaves a tap on empty background alone", () => {
    expect(hitTestObjects([lawn, bed], 200, 200, TOL, MIN)).toBeNull();
  });
});

describe("helpers", () => {
  it("uses the explicit radius, else the catalog default", () => {
    expect(pointRadius("tree", { type: "point", x: 0, y: 0, r: 3 })).toBe(3);
    expect(pointRadius("tree", { type: "point", x: 0, y: 0 })).toBe(2);
  });

  it("anchors names inside shapes", () => {
    expect(labelAnchor({ type: "rect", x: 3, y: 4, w: 1, h: 1, rot: 0 })).toEqual([3, 4]);
    expect(
      labelAnchor({
        type: "polygon",
        points: [
          [0, 0],
          [4, 0],
          [4, 2],
        ],
      }),
    ).toEqual([2, 1]);
  });
});

describe("hit testing details", () => {
  const lawn = obj("lawn", "lawn", {
    type: "multipolygon",
    polygons: [
      {
        outer: [
          [-10, -10],
          [10, -10],
          [10, 10],
          [-10, 10],
          [-10, -10],
        ],
        holes: [
          [
            [-2, -2],
            [2, -2],
            [2, 2],
            [-2, 2],
            [-2, -2],
          ],
        ],
      },
    ],
  });

  it("a point inside a lawn hole is not on the lawn", () => {
    expect(containsPoint(lawn, 0, 0, 0)).toBe(false);
    expect(hitTestObjects([lawn], 0, 0, 0)).toBeNull();
    expect(containsPoint(lawn, 5, 5, 0)).toBe(true);
  });

  it("rect rot is counter-clockwise (a sign flip would fail)", () => {
    // w=4,h=2 rotated +30deg: the (2,1) corner lands at (1.232, 1.866).
    const r = obj("r", "bed", { type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 30 });
    expect(containsPoint(r, 1.2, 1.8, 0)).toBe(true);
    // the mirror image (rot -30) would contain this instead
    expect(containsPoint(r, 1.2, -1.8, 0)).toBe(false);
    expect(containsPoint(r, 2.2, -0.1, 0)).toBe(false);
  });
});

describe("css matrices", () => {
  const parse = (m: string) => m.match(/-?[\d.e-]+/g)!.map(Number);
  const apply = (m: number[], x: number, y: number) => ({
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  });

  it("cssMatrix equals localToScreen for any heading (b and y signs)", () => {
    for (const heading of [0, 30, 90, 200]) {
      const t = objectTransform(cam({ heading }), origin);
      const m = parse(cssMatrix(t));
      const direct = localToScreen(t, 7, -3);
      const viaCss = apply(m, 7, -3);
      expect(viaCss.x).toBeCloseTo(direct.x, 3);
      expect(viaCss.y).toBeCloseTo(direct.y, 3);
    }
  });

  it("heading 0 flips y only: matrix(s, 0, 0, -s, ox, oy)", () => {
    const t = objectTransform(cam(), origin);
    const [a, b, c, d] = parse(cssMatrix(t));
    expect(a).toBeCloseTo(t.s, 4);
    expect(b).toBeCloseTo(0, 6);
    expect(c).toBeCloseTo(0, 6);
    expect(d).toBeCloseTo(-t.s, 4);
  });

  it("heading 90 puts the sign on b and c (east becomes up)", () => {
    const t = objectTransform(cam({ heading: 90 }), origin);
    const [a, b, c, d] = parse(cssMatrix(t));
    expect(a).toBeCloseTo(0, 4);
    expect(b).toBeCloseTo(-t.s, 4);
    expect(c).toBeCloseTo(-t.s, 4);
    expect(d).toBeCloseTo(0, 4);
  });

  it("uprightMatrix undoes the linear part so icons stay upright and screen-sized", () => {
    for (const heading of [0, 45, 137]) {
      const t = objectTransform(cam({ heading, zoom: 21 }), origin);
      const L = parse(cssMatrix(t));
      const U = parse(uprightMatrix(t));
      // U * L = identity
      expect(U[0] * L[0] + U[2] * L[1]).toBeCloseTo(1, 5);
      expect(U[0] * L[2] + U[2] * L[3]).toBeCloseTo(0, 5);
      expect(U[1] * L[0] + U[3] * L[1]).toBeCloseTo(0, 5);
      expect(U[1] * L[2] + U[3] * L[3]).toBeCloseTo(1, 5);
    }
  });
});

describe("culling bounds", () => {
  it("covers the visible box (plus padding) in local metres", () => {
    const t = objectTransform(cam(), origin);
    const b = viewBounds(t, 400, 600, 0);
    expect(inBounds(b, 0, 0)).toBe(true);
    expect(inBounds(b, 1000, 0)).toBe(false);
    const wide = viewBounds(t, 400, 600, 200);
    expect(wide.maxX - wide.minX).toBeGreaterThan(b.maxX - b.minX);
  });

  it("still bounds the view when rotated", () => {
    const t = objectTransform(cam({ heading: 45 }), origin);
    const b = viewBounds(t, 400, 600, 0);
    const p = screenToLocal(t, 399, 599);
    expect(inBounds(b, p[0], p[1])).toBe(true);
  });
});

describe("interiorPoint", () => {
  it("returns a point inside a concave L shape (bbox centre is outside)", () => {
    const L: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 2],
      [2, 2],
      [2, 10],
      [0, 10],
    ];
    const [x, y] = interiorPoint(L);
    expect(containsPoint(obj("l", "patch", { type: "polygon", points: L }), x, y, 0)).toBe(true);
  });

  it("respects holes: the anchor of a lawn with a central hole is on the lawn", () => {
    const outer: [number, number][] = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
      [-10, -10],
    ];
    const hole: [number, number][] = [
      [-4, -4],
      [4, -4],
      [4, 4],
      [-4, 4],
      [-4, -4],
    ];
    const lawn = obj("lawn", "lawn", {
      type: "multipolygon",
      polygons: [{ outer, holes: [hole] }],
    });
    const [x, y] = labelAnchor(lawn.geometry);
    expect(containsPoint(lawn, x, y, 0)).toBe(true);
  });

  it("finds a point inside a thin diagonal sliver", () => {
    const sliver: [number, number][] = [
      [0, 0],
      [100, 99],
      [100, 99.2],
      [0, 0.2],
    ];
    const [x, y] = interiorPoint(sliver);
    expect(containsPoint(obj("s", "patch", { type: "polygon", points: sliver }), x, y, 0)).toBe(
      true,
    );
  });

  it("anchors a multipolygon on its biggest NET piece", () => {
    const sq = (x0: number, size: number): [number, number][] => [
      [x0, 0],
      [x0 + size, 0],
      [x0 + size, size],
      [x0, size],
      [x0, 0],
    ];
    const g: Geometry = {
      type: "multipolygon",
      // piece A is bigger by outline but mostly hole; piece B is the real lawn
      polygons: [
        { outer: sq(0, 20), holes: [sq(1, 18)] },
        { outer: sq(100, 10), holes: [] },
      ],
    };
    const [x] = labelAnchor(g);
    expect(x).toBeGreaterThan(100);
  });
});
