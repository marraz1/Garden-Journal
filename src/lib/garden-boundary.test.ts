import { describe, expect, it } from "vitest";
import { toLngLat } from "@/lib/geo";
import {
  boundaryLimitError,
  MAX_BOUNDARY_AREA_M2,
  MAX_ORIGIN_DISTANCE_M,
  boundarySchema,
  computeBoundary,
  createGardenFromMapSchema,
  originFromRing,
} from "@/lib/garden-boundary";

// ~20 m x ~20 m square near Vilnius.
const sq = [
  [25.28, 54.68],
  [25.2802, 54.68],
  [25.2802, 54.6802],
  [25.28, 54.6802],
];
const closed = [...sq, sq[0]];
const poly = (ring: number[][]) => ({ type: "Polygon" as const, coordinates: [ring] });
const parse = (b: unknown) => boundarySchema.safeParse(b);

describe("boundarySchema", () => {
  it("accepts open and closed rings", () => {
    expect(parse(poly(sq)).success).toBe(true);
    expect(parse(poly(closed)).success).toBe(true);
  });
  it("rejects holes, wrong type, non-objects", () => {
    expect(parse({ type: "Polygon", coordinates: [sq, sq] }).success).toBe(false);
    expect(parse({ type: "MultiPolygon", coordinates: [sq] }).success).toBe(false);
    expect(parse(null).success).toBe(false);
    expect(parse("x").success).toBe(false);
    expect(parse({ type: "Polygon", coordinates: [] }).success).toBe(false);
  });
  it("rejects NaN, Infinity, out-of-range and altitude positions", () => {
    expect(parse(poly([[NaN, 1], ...sq])).success).toBe(false);
    expect(parse(poly([[Infinity, 1], ...sq])).success).toBe(false);
    expect(parse(poly([[181, 1], ...sq])).success).toBe(false);
    expect(parse(poly([[1, 91], ...sq])).success).toBe(false);
    expect(parse(poly([[1, 1, 5], ...sq])).success).toBe(false);
    expect(parse(poly([["1", 1], ...sq] as never)).success).toBe(false);
  });
  it("caps the vertex count (literal limits, independent of the constant)", () => {
    const ring = (n: number) =>
      Array.from({ length: n }, (_, i) => [25 + i * 1e-6, 54 + (i % 2) * 1e-6]);
    expect(parse(poly(ring(199))).success).toBe(true);
    expect(parse(poly(ring(200))).success).toBe(true);
    expect(parse(poly(ring(201))).success).toBe(false);
    expect(parse(poly(ring(10000))).success).toBe(false);
    // closing point does not count towards the cap
    const r200 = ring(200);
    expect(parse(poly([...r200, r200[0]])).success).toBe(true);
  });
  it("strips extra client keys", () => {
    const r = parse({ ...poly(sq), area: 99999, areaM2: 1, properties: {} });
    expect(r.success && Object.keys(r.data).sort()).toEqual(["coordinates", "type"]);
  });
});

describe("createGardenFromMapSchema", () => {
  const base = { name: "Sodas", address: "Sodų g. 12", boundary: poly(sq) };
  it("trims name and address, supports unicode", () => {
    const r = createGardenFromMapSchema.safeParse({
      ...base,
      name: "  Sodas Šilainiuose ąčęė  ",
      address: " x ",
    });
    expect(r.success && r.data.name).toBe("Sodas Šilainiuose ąčęė");
    expect(r.success && r.data.address).toBe("x");
  });
  it("rejects missing, blank, whitespace and overlong names", () => {
    for (const name of [undefined, "", "   ", "a".repeat(81)]) {
      expect(createGardenFromMapSchema.safeParse({ ...base, name }).success).toBe(false);
    }
    expect(createGardenFromMapSchema.safeParse({ ...base, name: "a".repeat(80) }).success).toBe(
      true,
    );
  });
  it("treats blank/missing address as null and caps length", () => {
    const blank = createGardenFromMapSchema.safeParse({ ...base, address: "  " });
    expect(blank.success && blank.data.address).toBeNull();
    const none = createGardenFromMapSchema.safeParse({ name: "a", boundary: poly(sq) });
    expect(none.success && none.data.address).toBeNull();
    expect(createGardenFromMapSchema.safeParse({ ...base, address: "a".repeat(201) }).success).toBe(
      false,
    );
  });
  it("rejects NUL and other control characters in name and address", () => {
    for (const bad of ["a\u0000b", "a\tb", "a\nb", "a\u001fb", "a\u007fb", "a\u0085b"]) {
      expect(createGardenFromMapSchema.safeParse({ ...base, name: bad }).success).toBe(false);
      expect(createGardenFromMapSchema.safeParse({ ...base, address: bad }).success).toBe(false);
    }
  });
  it("accepts plain unicode, emoji and Lithuanian letters", () => {
    const r = createGardenFromMapSchema.safeParse({
      ...base,
      name: "Močiutės sodas 🌱",
      address: "Žvejų g. 5, Šiauliai",
    });
    expect(r.success && r.data.name).toBe("Močiutės sodas 🌱");
  });
  it("accepts null and undefined address as no address", () => {
    const n = createGardenFromMapSchema.safeParse({ ...base, address: null });
    expect(n.success && n.data.address).toBeNull();
    const u = createGardenFromMapSchema.safeParse({ ...base, address: undefined });
    expect(u.success && u.data.address).toBeNull();
  });
  it("rejects invisible-only names and treats invisible-only address as null", () => {
    for (const name of ["\u200b", "\u200b\u200c\u200d", "\u2060", "\ufeff", "\u00a0", " \u200b "]) {
      expect(createGardenFromMapSchema.safeParse({ ...base, name }).success).toBe(false);
    }
    const r = createGardenFromMapSchema.safeParse({ ...base, address: "\u200b\u00a0" });
    expect(r.success && r.data.address).toBeNull();
    const ok = createGardenFromMapSchema.safeParse({ ...base, name: "\u200bSodas" });
    expect(ok.success).toBe(true);
  });
  it("ignores client-supplied area and owner", () => {
    const r = createGardenFromMapSchema.safeParse({ ...base, areaM2: 5, ownerId: "evil" });
    expect(r.success && Object.keys(r.data).sort()).toEqual(["address", "boundary", "name"]);
  });
});

describe("computeBoundary", () => {
  const parsed = (ring: number[][]) => boundarySchema.parse(poly(ring));

  it("computes area server-side, closes the ring, centres the origin", () => {
    const r = computeBoundary(parsed(sq));
    if (!r.ok) throw new Error("expected ok");
    expect(Number(r.areaM2)).toBeGreaterThan(250);
    expect(Number(r.areaM2)).toBeLessThan(350);
    expect(r.areaM2).toMatch(/^\d+\.\d{2}$/);
    const ring = r.boundary.coordinates[0];
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
    expect(r.origin.lng).toBeCloseTo(25.2801, 6);
    expect(r.origin.lat).toBeCloseTo(54.6801, 6);
  });
  it("gives identical results for open and closed input", () => {
    expect(computeBoundary(parsed(sq))).toEqual(computeBoundary(parsed(closed)));
  });
  it("keeps a supplied origin", () => {
    const keep = { lat: 54.68, lng: 25.28 };
    const r = computeBoundary(parsed(sq), keep);
    expect(r.ok && r.origin).toEqual(keep);
  });
  it("maps self-intersection to boundaryInvalid", () => {
    const bow = [
      [25.28, 54.68],
      [25.2802, 54.6802],
      [25.2802, 54.68],
      [25.28, 54.6802],
    ];
    expect(computeBoundary(parsed(bow))).toEqual({ ok: false, error: "boundaryInvalid" });
  });
  it("maps too few points, collinear and tiny to boundaryTooSmall", () => {
    expect(computeBoundary(parsed(sq.slice(0, 2)))).toEqual({
      ok: false,
      error: "boundaryTooSmall",
    });
    expect(
      computeBoundary(
        parsed([
          [25, 54],
          [25.0001, 54],
          [25.0002, 54],
        ]),
      ),
    ).toEqual({
      ok: false,
      error: "boundaryTooSmall",
    });
    const tiny = [
      [25, 54],
      [25.000001, 54],
      [25.000001, 54.000001],
    ];
    expect(computeBoundary(parsed(tiny))).toEqual({ ok: false, error: "boundaryTooSmall" });
  });
  it("rejects a near-pole origin as invalid", () => {
    const polar = [
      [10, 89.95],
      [10.1, 89.95],
      [10.1, 89.96],
    ];
    expect(computeBoundary(parsed(polar))).toEqual({ ok: false, error: "boundaryInvalid" });
  });
});

describe("originFromRing", () => {
  it("handles the antimeridian", () => {
    const o = originFromRing([
      [179.9999, 10],
      [-179.9999, 10],
      [-179.9999, 10.0002],
      [179.9999, 10.0002],
    ]);
    expect(Math.abs(Math.abs(o.lng) - 180)).toBeLessThan(1e-6);
    expect(o.lat).toBeCloseTo(10.0001, 6);
  });
});

describe("computeBoundary limits (edited boundary)", () => {
  const parsedRing = (ring: number[][]) => boundarySchema.parse(poly(ring));
  const origin = { lat: 54.68, lng: 25.28 };
  const square = (lng: number, lat: number, d: number) => [
    [lng, lat],
    [lng + d, lat],
    [lng + d, lat + d],
    [lng, lat + d],
  ];

  it("accepts a nearby shape when the origin is kept", () => {
    expect(computeBoundary(parsedRing(sq), origin).ok).toBe(true);
  });
  it("rejects a boundary whose centre is far from the kept origin", () => {
    // ~0.1 deg of latitude is ~11 km.
    expect(computeBoundary(parsedRing(square(25.28, 54.78, 0.0002)), origin)).toEqual({
      ok: false,
      error: "boundaryTooFar",
    });
  });
  it("does not apply the distance rule when there is no origin yet", () => {
    expect(computeBoundary(parsedRing(square(25.28, 54.78, 0.0002))).ok).toBe(true);
  });
  it("rejects an absurdly large area", () => {
    // ~0.1 deg square is ~ 70 km2.
    expect(computeBoundary(parsedRing(square(25.2, 54.6, 0.1)))).toEqual({
      ok: false,
      error: "boundaryTooLarge",
    });
  });
});

describe("boundaryLimitError exact edges", () => {
  const ringAt = (lat: number, lng: number) =>
    [
      [lng, lat],
      [lng + 0.0001, lat],
      [lng + 0.0001, lat + 0.0001],
    ] as [number, number][];
  const kept = { lat: 54.68, lng: 25.28 };

  it("accepts an area of exactly 10_000_000 m2 and rejects 10_000_001", () => {
    expect(boundaryLimitError(ringAt(54.68, 25.28), MAX_BOUNDARY_AREA_M2)).toBeNull();
    expect(boundaryLimitError(ringAt(54.68, 25.28), MAX_BOUNDARY_AREA_M2 + 1)).toBe(
      "boundaryTooLarge",
    );
  });

  it("accepts a centre at the 5000 m edge (minus float noise) and rejects 5001 m", () => {
    // Centre 5000 m / 5001 m due north of the kept origin (local frame is exact on this axis).
    const north = (m: number) => {
      const [, lat] = toLngLat([0, m], kept);
      const ring: [number, number][] = [
        [kept.lng - 0.0001, lat - 0.0001],
        [kept.lng + 0.0001, lat - 0.0001],
        [kept.lng + 0.0001, lat + 0.0001],
        [kept.lng - 0.0001, lat + 0.0001],
      ];
      return ring;
    };
    expect(boundaryLimitError(north(MAX_ORIGIN_DISTANCE_M - 0.001), 100, kept)).toBeNull();
    expect(boundaryLimitError(north(MAX_ORIGIN_DISTANCE_M + 1), 100, kept)).toBe("boundaryTooFar");
  });

  it("skips the distance check without an origin (V1 garden)", () => {
    expect(boundaryLimitError(ringAt(10, 10), 100, null)).toBeNull();
    expect(boundaryLimitError(ringAt(10, 10), 100)).toBeNull();
  });
});
