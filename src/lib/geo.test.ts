import { describe, expect, it } from "vitest";
import {
  EARTH_RADIUS_M,
  MIN_BOUNDARY_AREA_M2,
  isSelfIntersecting,
  ringAreaM2,
  ringPerimeterM,
  toLngLat,
  toLocal,
  validateBoundary,
  type GeoOrigin,
  type LngLat,
} from "./geo";

// Vilnius cathedral square, roughly.
const origin: GeoOrigin = { lat: 54.6857, lng: 25.2875 };

const rad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/**
 * Reference ~100 m x 100 m lot. Corners are a lat/lng box: 100 m of latitude is
 * 100 / R radians, 100 m of longitude at this latitude is 100 / (R cos(lat)).
 * Its true area on the sphere is analytic: R^2 * dLng * (sin(lat2) - sin(lat1)),
 * independent of both @turf/area and our projection. It is ~10 000 m².
 */
const dLat = toDeg(100 / EARTH_RADIUS_M);
const dLng = toDeg(100 / (EARTH_RADIUS_M * Math.cos(rad(origin.lat))));
const square: LngLat[] = [
  [origin.lng, origin.lat],
  [origin.lng + dLng, origin.lat],
  [origin.lng + dLng, origin.lat + dLat],
  [origin.lng, origin.lat + dLat],
  [origin.lng, origin.lat],
];
const analyticArea =
  EARTH_RADIUS_M ** 2 * rad(dLng) * (Math.sin(rad(origin.lat + dLat)) - Math.sin(rad(origin.lat)));

const bowTie: LngLat[] = [
  [origin.lng, origin.lat],
  [origin.lng + dLng, origin.lat + dLat],
  [origin.lng + dLng, origin.lat],
  [origin.lng, origin.lat + dLat],
  [origin.lng, origin.lat],
];

describe("toLocal / toLngLat", () => {
  it("maps the origin to [0, 0]", () => {
    const [x, y] = toLocal([origin.lng, origin.lat], origin);
    expect(x).toBe(0);
    expect(y).toBe(0);
  });

  it("uses x = east, y = north in metres", () => {
    const [x, y] = toLocal([origin.lng + dLng, origin.lat + dLat], origin);
    expect(x).toBeCloseTo(100, 6);
    expect(y).toBeCloseTo(100, 6);
    const [sx, sy] = toLocal([origin.lng - dLng, origin.lat - dLat], origin);
    expect(sx).toBeLessThan(0);
    expect(sy).toBeLessThan(0);
  });

  it("round-trips WGS84 -> metres -> WGS84 within 1 cm", () => {
    const points: LngLat[] = [
      [25.2875, 54.6857],
      [25.2901, 54.6869],
      [25.2799, 54.6802],
      [25.3, 54.69],
    ];
    for (const p of points) {
      const back = toLngLat(toLocal(p, origin), origin);
      const [dx, dy] = toLocal(back, { lat: p[1], lng: p[0] });
      expect(Math.hypot(dx, dy)).toBeLessThan(0.01);
    }
  });

  it("round-trips metres -> WGS84 -> metres within 1 cm for points up to 2 km out", () => {
    const locals: [number, number][] = [
      [0, 0],
      [12.345, -67.89],
      [-1500, 800],
      [2000, 2000],
    ];
    for (const l of locals) {
      const back = toLocal(toLngLat(l, origin), origin);
      expect(Math.hypot(back[0] - l[0], back[1] - l[1])).toBeLessThan(0.01);
    }
  });
});

describe("ringAreaM2", () => {
  it("is within 1 % of the 100 x 100 m reference (10 000 m²)", () => {
    expect(analyticArea).toBeGreaterThan(9990);
    expect(analyticArea).toBeLessThan(10010);
    const a = ringAreaM2(square);
    expect(Math.abs(a - analyticArea) / analyticArea).toBeLessThan(0.01);
    expect(Math.abs(a - 10000) / 10000).toBeLessThan(0.01);
  });

  it("gives the same area for open and closed rings", () => {
    expect(ringAreaM2(square.slice(0, -1))).toBeCloseTo(ringAreaM2(square), 6);
  });

  it("is independent of winding direction", () => {
    expect(ringAreaM2([...square].reverse())).toBeCloseTo(ringAreaM2(square), 6);
  });
});

describe("ringPerimeterM", () => {
  it("returns metres (~400 for the reference square)", () => {
    expect(ringPerimeterM(square, origin)).toBeCloseTo(400, 3);
  });

  it("includes the closing edge for an open ring", () => {
    expect(ringPerimeterM(square.slice(0, -1), origin)).toBeCloseTo(400, 3);
  });
});

describe("isSelfIntersecting", () => {
  it("does not flag a simple square", () => {
    expect(isSelfIntersecting(square, origin)).toBe(false);
  });

  it("does not flag a simple concave L shape", () => {
    const [o0, o1] = [origin.lng, origin.lat];
    const L: LngLat[] = [
      [o0, o1],
      [o0 + 2 * dLng, o1],
      [o0 + 2 * dLng, o1 + dLat],
      [o0 + dLng, o1 + dLat],
      [o0 + dLng, o1 + 2 * dLat],
      [o0, o1 + 2 * dLat],
      [o0, o1],
    ];
    expect(isSelfIntersecting(L, origin)).toBe(false);
  });

  it("flags a bow-tie", () => {
    expect(isSelfIntersecting(bowTie, origin)).toBe(true);
  });

  it("flags a ring that touches itself at a vertex", () => {
    const touching: LngLat[] = [
      [origin.lng, origin.lat],
      [origin.lng + dLng, origin.lat],
      [origin.lng + dLng, origin.lat + dLat],
      [origin.lng + dLng / 2, origin.lat], // lands on edge 0-1
      [origin.lng, origin.lat + dLat],
    ];
    expect(isSelfIntersecting(touching, origin)).toBe(true);
  });

  it("flags a spike that folds back over an adjacent edge", () => {
    const spike: LngLat[] = [
      [origin.lng, origin.lat],
      [origin.lng + dLng, origin.lat],
      [origin.lng + dLng / 2, origin.lat],
      [origin.lng + dLng / 2, origin.lat + dLat],
    ];
    expect(isSelfIntersecting(spike, origin)).toBe(true);
  });
});

describe("validateBoundary", () => {
  it("accepts the reference square and returns metrics", () => {
    const r = validateBoundary(square, origin);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.corners).toBe(4);
      expect(r.perimeterM).toBeCloseTo(400, 3);
      expect(Math.abs(r.areaM2 - 10000) / 10000).toBeLessThan(0.01);
    }
  });

  it("reports a self-intersecting ring as invalid", () => {
    expect(validateBoundary(bowTie, origin)).toEqual({ ok: false, error: "invalid" });
  });

  it("reports non-finite coordinates as invalid", () => {
    const bad: LngLat[] = [...square.slice(0, 3), [Number.NaN, 54]];
    expect(validateBoundary(bad, origin)).toEqual({ ok: false, error: "invalid" });
  });

  it("reports fewer than 3 corners as too small", () => {
    expect(validateBoundary([], origin)).toEqual({ ok: false, error: "tooSmall" });
    expect(validateBoundary([square[0]], origin)).toEqual({ ok: false, error: "tooSmall" });
    expect(validateBoundary([square[0], square[1]], origin)).toEqual({
      ok: false,
      error: "tooSmall",
    });
    // Closed ring with only 2 distinct corners.
    expect(validateBoundary([square[0], square[1], square[0]], origin)).toEqual({
      ok: false,
      error: "tooSmall",
    });
  });

  it("reports a near-zero-area polygon as too small", () => {
    // ~0.5 m x 0.5 m = 0.25 m² < MIN_BOUNDARY_AREA_M2
    const e = dLng / 200;
    const n = dLat / 200;
    const tiny: LngLat[] = [
      [origin.lng, origin.lat],
      [origin.lng + e, origin.lat],
      [origin.lng + e, origin.lat + n],
      [origin.lng, origin.lat + n],
    ];
    expect(ringAreaM2(tiny)).toBeLessThan(MIN_BOUNDARY_AREA_M2);
    expect(validateBoundary(tiny, origin)).toEqual({ ok: false, error: "tooSmall" });
  });

  it("does not report a collinear (zero-area) triangle as valid", () => {
    const flat: LngLat[] = [
      [origin.lng, origin.lat],
      [origin.lng + dLng, origin.lat],
      [origin.lng + 2 * dLng, origin.lat],
    ];
    expect(validateBoundary(flat, origin).ok).toBe(false);
  });
});

describe("hardening (untrusted input)", () => {
  const o: GeoOrigin = { lat: 55, lng: 25 };
  const ring = (pts: [number, number][]): LngLat[] => pts.map((p) => toLngLat(p, o));
  const invalid = { ok: false, error: "invalid" };
  const tooSmall = { ok: false, error: "tooSmall" };
  const sq = ring([
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ]);

  it("rejects non-finite or out-of-range origins, including near the poles", () => {
    expect(validateBoundary(sq, { lat: Number.NaN, lng: 25 })).toEqual(invalid);
    expect(validateBoundary(sq, { lat: 55, lng: Number.POSITIVE_INFINITY })).toEqual(invalid);
    expect(validateBoundary(sq, { lat: 90, lng: 0 })).toEqual(invalid);
    expect(validateBoundary(sq, { lat: -89.95, lng: 0 })).toEqual(invalid);
    expect(validateBoundary(sq, { lat: 55, lng: 181 })).toEqual(invalid);
  });

  it("rejects NaN / Infinity points", () => {
    expect(validateBoundary([[Number.NaN, 1], ...sq], o)).toEqual(invalid);
    expect(validateBoundary([[Number.POSITIVE_INFINITY, 1], ...sq], o)).toEqual(invalid);
  });

  it("rejects lat/lng out of range and huge coordinates", () => {
    expect(
      validateBoundary(
        [
          [400, 95],
          [401, 95],
          [401, 96],
        ],
        o,
      ),
    ).toEqual(invalid);
    expect(
      validateBoundary(
        [
          [1e300, 1e300],
          [2e300, 1e300],
          [2e300, 2e300],
        ],
        o,
      ),
    ).toEqual(invalid);
  });

  it("handles a ring straddling the antimeridian with correct metres", () => {
    const oa: GeoOrigin = { lat: 0, lng: 179.99995 };
    const r: LngLat[] = [
      [179.99995, 0],
      [-179.99995, 0],
      [-179.99995, 0.0001],
      [179.99995, 0.0001],
    ];
    const [x] = toLocal([-179.99995, 0], oa);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(20);
    const v = validateBoundary(r, oa);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.areaM2).toBeGreaterThan(50);
    if (v.ok) expect(v.areaM2).toBeLessThan(500);
    const back = toLocal(toLngLat([5, 5], oa), oa);
    expect(Math.hypot(back[0] - 5, back[1] - 5)).toBeLessThan(0.01);
  });

  it("reports collinear rings as tooSmall, not invalid", () => {
    expect(
      validateBoundary(
        ring([
          [0, 0],
          [5, 0],
          [10, 0],
        ]),
        o,
      ),
    ).toEqual(tooSmall);
    expect(
      validateBoundary(
        ring([
          [0, 0],
          [5, 0],
          [10, 0],
          [15, 0],
        ]),
        o,
      ),
    ).toEqual(tooSmall);
  });

  it("still reports real self-intersections as invalid", () => {
    const cases: [number, number][][] = [
      [
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ], // bow-tie
      [
        [0, 0],
        [10, 0],
        [5, 5],
        [10, 10],
        [0, 10],
        [5, 5],
      ], // pinched vertex
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 0],
      ], // fold-back over first edge
    ];
    for (const c of cases) expect(validateBoundary(ring(c), o)).toEqual(invalid);
  });

  it("accepts a valid square with an extra collinear vertex on a side", () => {
    const r = ring([
      [0, 0],
      [5, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    expect(validateBoundary(r, o)).toMatchObject({ ok: true, corners: 5 });
  });

  it("applies the 1 m² threshold to near-collinear slivers", () => {
    const rect = (w: number, h: number) =>
      ring([
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]);
    expect(validateBoundary(rect(100, 0.005), o)).toEqual(tooSmall); // 0.5 m²
    expect(validateBoundary(rect(100, 0.02), o).ok).toBe(true); // 2 m²
    expect(validateBoundary(rect(0.99, 0.99), o)).toEqual(tooSmall);
    expect(validateBoundary(rect(1.1, 1.1), o).ok).toBe(true);
  });

  it("ignores duplicate consecutive points and winding", () => {
    const dup = ring([
      [0, 0],
      [0, 0],
      [10, 0],
      [10, 10],
      [10, 10],
      [0, 10],
      [0, 0],
    ]);
    expect(validateBoundary(dup, o)).toMatchObject({ ok: true, corners: 4 });
    expect(validateBoundary([...dup].reverse(), o).ok).toBe(true);
  });

  it("keeps area and perimeter within 1 % across latitudes and sizes", () => {
    for (const lat of [0, 54.1, 56.5, 70, 85]) {
      for (const size of [10, 100, 500, 2000]) {
        const oo: GeoOrigin = { lat, lng: 25 };
        const h = toDeg(size / EARTH_RADIUS_M);
        const w = toDeg(size / (EARTH_RADIUS_M * Math.cos(rad(lat))));
        const r: LngLat[] = [
          [25, lat],
          [25 + w, lat],
          [25 + w, lat + h],
          [25, lat + h],
        ];
        const exact = EARTH_RADIUS_M ** 2 * rad(w) * (Math.sin(rad(lat + h)) - Math.sin(rad(lat)));
        expect(Math.abs(ringAreaM2(r) / exact - 1)).toBeLessThan(0.01);
        expect(Math.abs(ringPerimeterM(r, oo) / (4 * size) - 1)).toBeLessThan(0.01);
      }
    }
  });

  it("validates a 1000-vertex ring within a generous time budget", () => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 1000; i++) {
      const t = (2 * Math.PI * i) / 1000;
      pts.push([100 * Math.cos(t), 100 * Math.sin(t)]);
    }
    const t0 = performance.now();
    const v = validateBoundary(ring(pts), o);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(v.ok).toBe(true);
  });
});
