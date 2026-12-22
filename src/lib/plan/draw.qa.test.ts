import { describe, expect, it } from "vitest";
import { isLocalRingSelfIntersecting, isSelfIntersecting, toLocal } from "@/lib/geo";
import { MAX_GEOMETRY_POINTS, polygonArea } from "@/lib/validation";
import { createObjectInputShapeOk } from "./draw.qa.helpers";
import {
  addPoint,
  draftGeometry,
  drawIssue,
  drawMetrics,
  lineLengthM,
  newDraft,
  toCreateInput,
} from "./draw";
import type { DrawDraft } from "./draw";

type P = [number, number];
const ring = (pts: P[], kind: "patch" | "path" = "patch"): DrawDraft => ({
  cls: kind === "patch" ? "polygon" : "line",
  rect: null,
  points: pts,
  name: "",
  dirty: true,
});
const add = (d: DrawDraft, pts: P[]) => pts.reduce((a, [x, y]) => addPoint(a, x, y).draft, d);

describe("V2-19 QA: isLocalRingSelfIntersecting", () => {
  it("simple shapes are fine in both windings", () => {
    const sq: P[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    expect(isLocalRingSelfIntersecting(sq)).toBe(false);
    expect(isLocalRingSelfIntersecting([...sq].reverse())).toBe(false);
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 0],
        [0, 3],
      ]),
    ).toBe(false);
  });
  it("bow-tie, vertex touching an edge, repeated vertex, collinear", () => {
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 4],
        [4, 0],
        [0, 4],
      ]),
    ).toBe(true);
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 0],
        [4, 4],
        [2, 0],
        [0, 4],
      ]),
    ).toBe(true);
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 0],
        [0, 4],
      ]),
    ).toBe(true);
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [1, 0],
        [3, 0],
      ]),
    ).toBe(true);
    // collinear extra vertex on an edge is still a simple square
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, 2],
      ]),
    ).toBe(false);
    // genuine fold-back: last point beyond the first on the closing line
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, -2],
      ]),
    ).toBe(true);
  });
  it("concave and star shapes", () => {
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [6, 0],
        [6, 6],
        [3, 2],
        [0, 6],
      ]),
    ).toBe(false);
    // pentagram order
    const pent: P[] = [0, 2, 4, 1, 3].map(
      (i) => [Math.cos((i * 2 * Math.PI) / 5), Math.sin((i * 2 * Math.PI) / 5)] as P,
    );
    expect(isLocalRingSelfIntersecting(pent)).toBe(true);
  });
  it("matches the lng/lat version on identical geometry", () => {
    const origin = { lat: 54.7, lng: 25.3 };
    const cases: P[][] = [
      [
        [0, 0],
        [4, 4],
        [4, 0],
        [0, 4],
      ],
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
      [
        [0, 0],
        [6, 0],
        [6, 6],
        [3, 2],
        [0, 6],
      ],
    ];
    // toLocal(fromLocal(p)) round trip: build lng/lat via inverse approx using toLocal linearity
    for (const c of cases) {
      const ll = c.map(([x, y]) => {
        // invert toLocal numerically
        let lng = origin.lng + x / 65000;
        let lat = origin.lat + y / 111000;
        for (let i = 0; i < 5; i++) {
          const [lx, ly] = toLocal([lng, lat], origin);
          lng += (x - lx) / 65000;
          lat += (y - ly) / 111000;
        }
        return [lng, lat] as [number, number];
      });
      expect(isSelfIntersecting(ll, origin)).toBe(isLocalRingSelfIntersecting(c));
    }
  });
  it("does not crash on 0/1/2 points and 500 points", () => {
    expect(isLocalRingSelfIntersecting([])).toBe(false);
    expect(isLocalRingSelfIntersecting([[0, 0]])).toBe(false);
    expect(
      isLocalRingSelfIntersecting([
        [0, 0],
        [1, 1],
      ]),
    ).toBe(false);
    const circle: P[] = Array.from({ length: MAX_GEOMETRY_POINTS }, (_, i) => [
      100 * Math.cos((i / MAX_GEOMETRY_POINTS) * 2 * Math.PI),
      100 * Math.sin((i / MAX_GEOMETRY_POINTS) * 2 * Math.PI),
    ]);
    const t = performance.now();
    expect(isLocalRingSelfIntersecting(circle)).toBe(false);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("V2-19 QA: draw rules", () => {
  it("area and length against hand calculations", () => {
    const d = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [4, 0],
      [4, 3],
    ]);
    expect(drawMetrics(d)).toEqual({ type: "area", m2: 6, corners: 3 });
    const l = add(newDraft("path", [0, 0])!, [
      [0, 0],
      [3, 4],
      [3, 10],
    ]);
    expect(lineLengthM(l.points)).toBe(11);
    expect(drawMetrics(l)).toEqual({ type: "length", m: 11, points: 3 });
  });
  it("3 collinear taps get their own collinear issue", () => {
    const d = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [1, 0],
      [3, 0],
    ]);
    expect(drawIssue("patch", d)).toEqual({ type: "collinear" });
  });
  it("sliver triangle under 0.01 m2 is tooSmall; just above is ok", () => {
    const small = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [0.2, 0],
      [0, 0.09],
    ]);
    expect(polygonArea(small.points)).toBeCloseTo(0.009);
    expect(drawIssue("patch", small)).toEqual({ type: "tooSmall" });
    const ok = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [0.2, 0],
      [0, 0.11],
    ]);
    expect(drawIssue("patch", ok)).toBeNull();
  });
  it("a tap 1 cm from the FIRST point is refused too (R4)", () => {
    // 4th tap 1 cm from the first point: client check only looks at the LAST point
    const d = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [4, 0],
      [4, 4],
      [0.01, 0.01],
    ]);
    expect(d.points.length).toBe(3);
    expect(drawIssue("patch", d)).toBeNull();
  });
  it("coordinate limits: +-10000 accepted, beyond refused; 500 cap", () => {
    let d = newDraft("patch", [0, 0])!;
    expect(addPoint(d, 10000, 0).refused).toBeUndefined();
    expect(addPoint(d, 10000.01, 0).refused).toBe("outOfRange");
    expect(addPoint(d, NaN, 0).refused).toBe("outOfRange");
    d = add(
      d,
      Array.from({ length: 500 }, (_, i) => [i, (i * i) % 97] as P),
    );
    expect(d.points.length).toBe(500);
    expect(addPoint(d, 9000, 9000).refused).toBe("tooMany");
  });
  it("huge polygon at the limits is valid for the server schema", () => {
    const d = add(newDraft("patch", [0, 0])!, [
      [-10000, -10000],
      [10000, -10000],
      [10000, 10000],
      [-10000, 10000],
    ]);
    expect(drawIssue("patch", d)).toBeNull();
    expect(drawMetrics(d)).toMatchObject({ m2: 4e8 });
  });
  it("kind/class mismatch never yields geometry", () => {
    const d = add(newDraft("patch", [0, 0])!, [
      [0, 0],
      [4, 0],
      [4, 4],
    ]);
    expect(draftGeometry("path", d)).toBeNull();
    expect(toCreateInput("bed", d)).toBeNull();
    expect(toCreateInput("lawn" as never, d)).toBeNull();
  });
  it("name is trimmed and single line", () => {
    const d = {
      ...add(newDraft("patch", [0, 0])!, [
        [0, 0],
        [4, 0],
        [4, 4],
      ]),
      name: "  Ąžuolas  ",
    };
    expect(toCreateInput("patch", d)).toMatchObject({ name: "Ąžuolas" });
    expect(createObjectInputShapeOk(toCreateInput("patch", d))).toBe(true);
  });
  it("unused ring helper", () => {
    expect(ring([]).cls).toBe("polygon");
  });
});
