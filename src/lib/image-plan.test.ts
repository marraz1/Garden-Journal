import { describe, expect, it } from "vitest";
import { ringAreaM2 } from "@/lib/geo";
import { boundaryLimitError } from "@/lib/garden-boundary";
import {
  IMAGE_GARDEN_ORIGIN,
  frameFromScale,
  frameFromWidth,
  MAX_FRAME_SIDE_M,
  isAllowedBackgroundUrl,
  normalizeBackgroundUrl,
  lngLatToPixel,
  localToPixel,
  pixelToLngLat,
  pixelToLocal,
  ringInsideImage,
  scaleFromReferenceLine,
  type ImageSize,
  type PixelPoint,
} from "@/lib/image-plan";
import { toLocal, toLngLat } from "@/lib/geo";

const size: ImageSize = { widthPx: 1000, heightPx: 800 };

describe("scaleFromReferenceLine (AC-1)", () => {
  it("returns L/N", () => {
    const r = scaleFromReferenceLine([100, 100], [400, 500], 25, size); // N = 500
    expect(r).toEqual({ ok: true, mpp: 25 / 500 });
  });
  it("rejects L <= 0 and non-finite", () => {
    for (const l of [0, -1, NaN, Infinity]) {
      expect(scaleFromReferenceLine([0, 0], [100, 0], l, size)).toEqual({
        ok: false,
        error: "lengthInvalid",
      });
    }
  });
  it("rejects N < 20 px, accepts exactly 20", () => {
    expect(scaleFromReferenceLine([0, 0], [19.9, 0], 5, size)).toEqual({
      ok: false,
      error: "referenceTooShort",
    });
    expect(scaleFromReferenceLine([0, 0], [20, 0], 5, size).ok).toBe(true);
  });
  it("rejects an end outside the image, accepts the edge", () => {
    for (const [a, b] of [
      [
        [-1, 10],
        [200, 10],
      ],
      [
        [10, 10],
        [1001, 10],
      ],
      [
        [10, -0.1],
        [200, 10],
      ],
      [
        [10, 10],
        [200, 800.1],
      ],
    ] as [PixelPoint, PixelPoint][]) {
      expect(scaleFromReferenceLine(a, b, 5, size)).toEqual({
        ok: false,
        error: "referenceOutsideImage",
      });
    }
    expect(scaleFromReferenceLine([0, 0], [1000, 800], 50, size).ok).toBe(true);
  });
  it("rejects non-finite points and a resulting scale out of range", () => {
    expect(scaleFromReferenceLine([NaN, 0], [100, 0], 5, size)).toEqual({
      ok: false,
      error: "referenceInvalid",
    });
    expect(scaleFromReferenceLine([0, 0], [100, 0], 100000, size)).toEqual({
      ok: false,
      error: "scaleOutOfRange",
    });
  });
});

describe("frameFromWidth / frameFromScale (AC-2)", () => {
  it("derives mpp and a locked-aspect height", () => {
    const r = frameFromWidth(50, size);
    expect(r).toEqual({ ok: true, mpp: 0.05, widthM: 50, heightM: 40 });
  });
  it("validates real width 1..5000", () => {
    expect(frameFromWidth(0.99, size)).toMatchObject({ ok: false, error: "widthInvalid" });
    expect(frameFromWidth(5000.1, size)).toMatchObject({ ok: false, error: "widthInvalid" });
    expect(frameFromWidth(NaN, size)).toMatchObject({ ok: false, error: "widthInvalid" });
    expect(frameFromWidth(1, { widthPx: 1000, heightPx: 800 }).ok).toBe(true); // mpp .001
    expect(frameFromWidth(5000, { widthPx: 6000, heightPx: 64 }).ok).toBe(true);
  });
  it("validates mpp 0.001..20", () => {
    // 1 m over 6000 px -> mpp 1/6000 < 0.001
    expect(frameFromWidth(1, { widthPx: 6000, heightPx: 100 })).toMatchObject({
      ok: false,
      error: "scaleOutOfRange",
    });
    // 5000 m over 64 px -> mpp 78 > 20
    expect(frameFromWidth(5000, { widthPx: 64, heightPx: 64 })).toMatchObject({
      ok: false,
      error: "scaleOutOfRange",
    });
    expect(frameFromScale(0.0009, size)).toMatchObject({ ok: false, error: "scaleOutOfRange" });
    expect(frameFromScale(20.01, size)).toMatchObject({ ok: false, error: "scaleOutOfRange" });
    expect(frameFromScale(5, size)).toMatchObject({ ok: true, widthM: 5000, heightM: 4000 });
  });
  it("validates pixel sides 64..6000 (integers)", () => {
    for (const s of [
      { widthPx: 63, heightPx: 100 },
      { widthPx: 100, heightPx: 6001 },
      { widthPx: 100.5, heightPx: 100 },
      { widthPx: 0, heightPx: 0 },
    ]) {
      expect(frameFromWidth(50, s)).toEqual({ ok: false, error: "imageSizeInvalid" });
      expect(frameFromScale(0.05, s)).toEqual({ ok: false, error: "imageSizeInvalid" });
    }
    expect(frameFromWidth(50, { widthPx: 64, heightPx: 6000 }).ok).toBe(true);
  });
});

describe("pixel <-> local (AC-3)", () => {
  it("maps centre to origin, up to north, right to east", () => {
    expect(pixelToLocal([500, 400], size, 0.1)).toEqual([0, 0]);
    expect(pixelToLocal([1000, 400], size, 0.1)[0]).toBeCloseTo(50, 12);
    expect(pixelToLocal([500, 0], size, 0.1)[1]).toBeCloseTo(40, 12);
    expect(pixelToLocal([0, 800], size, 0.1)).toEqual([-50, -40]);
  });
  it("round-trips exactly within 1e-9", () => {
    for (const mpp of [0.001, 0.0371, 0.5, 3.3, 20]) {
      for (const p of [
        [0, 0],
        [1000, 800],
        [123.456, 789.012],
        [500, 400],
        [999.999, 0.001],
      ] as PixelPoint[]) {
        const back = localToPixel(pixelToLocal(p, size, mpp), size, mpp);
        expect(Math.abs(back[0] - p[0])).toBeLessThan(1e-9);
        expect(Math.abs(back[1] - p[1])).toBeLessThan(1e-9);
      }
    }
  });
});

describe("local <-> lng/lat at the fixed origin (AC-4)", () => {
  it("is the fixed 0/0 origin", () => {
    expect(IMAGE_GARDEN_ORIGIN).toEqual({ lat: 0, lng: 0 });
  });
  it("round-trips within 1 mm, up to 5 km", () => {
    for (const p of [
      [0, 0],
      [37.123, -81.456],
      [-2500, 2500],
      [4999.9, -4999.9],
    ] as [number, number][]) {
      const [x, y] = toLocal(toLngLat(p, IMAGE_GARDEN_ORIGIN), IMAGE_GARDEN_ORIGIN);
      expect(Math.abs(x - p[0])).toBeLessThan(1e-3);
      expect(Math.abs(y - p[1])).toBeLessThan(1e-3);
    }
  });
  it("pixel <-> lng/lat round-trips within 1 mm of ground", () => {
    const mpp = 0.05;
    const p: PixelPoint = [321.5, 654.25];
    const back = lngLatToPixel(pixelToLngLat(p, size, mpp), size, mpp);
    expect(Math.abs(back[0] - p[0]) * mpp).toBeLessThan(1e-3);
    expect(Math.abs(back[1] - p[1]) * mpp).toBeLessThan(1e-3);
  });
  it("geodesic area matches planar area within 0.5 % for a 100 m plot", () => {
    const local: [number, number][] = [
      [-50, -50],
      [50, -50],
      [50, 50],
      [-50, 50],
    ];
    const ring = local.map((p) => toLngLat(p, IMAGE_GARDEN_ORIGIN));
    const geodesic = ringAreaM2(ring);
    expect(Math.abs(geodesic - 10000) / 10000).toBeLessThan(0.005);
  });
  it("geodesic area of a pixel-drawn polygon matches the planar area", () => {
    const mpp = 0.1; // 1000x800 px = 100x80 m
    const px: PixelPoint[] = [
      [0, 0],
      [1000, 0],
      [1000, 800],
      [0, 800],
    ];
    const geodesic = ringAreaM2(px.map((p) => pixelToLngLat(p, size, mpp)));
    expect(Math.abs(geodesic - 8000) / 8000).toBeLessThan(0.005);
  });
});

describe("ringInsideImage (AC-5)", () => {
  const mpp = 0.1; // 100 x 80 m
  const ring = (pts: [number, number][]) => pts.map((p) => toLngLat(p, IMAGE_GARDEN_ORIGIN));
  it("accepts rings inside and on the edge (corner round-trip noise ok)", () => {
    expect(
      ringInsideImage(
        ring([
          [-10, -10],
          [10, -10],
          [0, 10],
        ]),
        size,
        mpp,
      ).ok,
    ).toBe(true);
    expect(
      ringInsideImage(
        ring([
          [-50, -40],
          [50, -40],
          [50, 40],
          [-50, 40],
        ]),
        size,
        mpp,
      ).ok,
    ).toBe(true);
  });
  it("rejects any vertex outside, on every side", () => {
    for (const bad of [
      [50.01, 0],
      [-50.01, 0],
      [0, 40.01],
      [0, -40.01],
    ] as [number, number][]) {
      expect(ringInsideImage(ring([[-10, -10], [10, -10], bad]), size, mpp)).toEqual({
        ok: false,
        error: "ringOutsideImage",
      });
    }
  });
  it("tolerates up to 1 mm but not 2 mm beyond the edge", () => {
    expect(
      ringInsideImage(
        ring([
          [50.0005, 0],
          [0, 0],
          [0, 1],
        ]),
        size,
        mpp,
      ).ok,
    ).toBe(true);
    expect(
      ringInsideImage(
        ring([
          [50.002, 0],
          [0, 0],
          [0, 1],
        ]),
        size,
        mpp,
      ).ok,
    ).toBe(false);
  });
  it("rejects non-finite vertices and bad frames", () => {
    expect(ringInsideImage([[NaN, 0]], size, mpp).ok).toBe(false);
    expect(ringInsideImage(ring([[0, 0]]), size, 0)).toEqual({
      ok: false,
      error: "scaleOutOfRange",
    });
  });
});

describe("isAllowedBackgroundUrl (AC-6)", () => {
  const prefix = "backgrounds/user1/";
  const good = "https://abc123.public.blob.vercel-storage.com/backgrounds/user1/map-x.png";
  it("accepts a conforming URL", () => {
    expect(isAllowedBackgroundUrl(good, prefix)).toBe(true);
    // A query/fragment is rejected: it would alias the same blob under another string.
    for (const suffix of ["?v=1", "?x=1#f", "#f", "?", "#"]) {
      expect(isAllowedBackgroundUrl(good + suffix, prefix), suffix).toBe(false);
    }
  });
  it("rejects non-https", () => {
    expect(isAllowedBackgroundUrl(good.replace("https", "http"), prefix)).toBe(false);
    expect(isAllowedBackgroundUrl("javascript:alert(1)", prefix)).toBe(false);
    expect(isAllowedBackgroundUrl("data:image/png;base64,AAAA", prefix)).toBe(false);
  });
  it("rejects wrong hosts, lookalikes and credentials/ports", () => {
    for (const u of [
      "https://evil.com/backgrounds/user1/a.png",
      "https://public.blob.vercel-storage.com/backgrounds/user1/a.png",
      "https://x.public.blob.vercel-storage.com.evil.com/backgrounds/user1/a.png",
      "https://xpublic.blob.vercel-storage.com/backgrounds/user1/a.png",
      "https://evil.com@abc.public.blob.vercel-storage.com/backgrounds/user1/a.png",
      "https://abc.public.blob.vercel-storage.com:8443/backgrounds/user1/a.png",
      "https://evil.com/?x=.public.blob.vercel-storage.com/backgrounds/user1/",
    ]) {
      expect(isAllowedBackgroundUrl(u, prefix)).toBe(false);
    }
  });
  it("rejects a single-label host that does not end in the Blob suffix, however long", () => {
    // Longer than the 31-char suffix: the label slice then never touches the real
    // suffix, so only the endsWith check can reject these.
    for (const h of [
      "a".repeat(40) + ".example.com",
      "a".repeat(40),
      "a".repeat(40) + ".public.blob.vercel-storage.org",
    ]) {
      expect(isAllowedBackgroundUrl(`https://${h}/backgrounds/user1/a.png`, prefix), h).toBe(false);
    }
  });
  it("accepts a 1-char store label and rejects an empty one", () => {
    const path = "/backgrounds/user1/a.png";
    expect(isAllowedBackgroundUrl(`https://a.public.blob.vercel-storage.com${path}`, prefix)).toBe(
      true,
    );
    expect(isAllowedBackgroundUrl(`https://.public.blob.vercel-storage.com${path}`, prefix)).toBe(
      false,
    );
  });
  it("rejects wrong or escaped path prefix", () => {
    const host = "https://abc.public.blob.vercel-storage.com";
    for (const p of [
      "/backgrounds/user2/a.png",
      "/backgrounds/user10/a.png",
      "/backgrounds/user1",
      "/photos/user1/a.png",
      "/backgrounds/user1/../user2/a.png",
      "/backgrounds/user1/%2e%2e/user2/a.png",
      "/backgrounds/user1/..%2fuser2/a.png",
      "/",
    ]) {
      expect(isAllowedBackgroundUrl(host + p, prefix)).toBe(false);
    }
  });
  it("rejects garbage input and unusable prefixes", () => {
    expect(isAllowedBackgroundUrl("not a url", prefix)).toBe(false);
    expect(isAllowedBackgroundUrl("", prefix)).toBe(false);
    expect(isAllowedBackgroundUrl(good, "")).toBe(false);
    expect(isAllowedBackgroundUrl(good, "/backgrounds/user1/")).toBe(false);
    expect(isAllowedBackgroundUrl(good, "backgrounds/user1")).toBe(false);
  });
});

describe("frame caps (D3)", () => {
  it("caps width and height at 5000 m in both constructors", () => {
    expect(frameFromScale(5.001, size)).toMatchObject({ ok: false, error: "scaleOutOfRange" }); // 5005 wide
    expect(frameFromScale(6.3, { widthPx: 100, heightPx: 800 })).toMatchObject({
      ok: false,
      error: "scaleOutOfRange", // 5040 tall
    });
    expect(frameFromScale(5, { widthPx: 100, heightPx: 1000 })).toMatchObject({
      ok: true,
      heightM: 5000,
    });
    // width 2000 m over 1000x6000 px -> mpp 2 -> 12000 m tall
    expect(frameFromWidth(2000, { widthPx: 1000, heightPx: 6000 })).toEqual({
      ok: false,
      error: "scaleOutOfRange",
    });
    expect(frameFromWidth(5000.1, size)).toMatchObject({ error: "widthInvalid" });
    expect(frameFromWidth(2500, { widthPx: 1000, heightPx: 2000 })).toMatchObject({
      ok: true,
      heightM: 5000,
    });
  });
  it("documents which frames survive boundaryLimitError", () => {
    expect(MAX_FRAME_SIDE_M).toBe(5000);
    const half = 2500;
    const sq = (h: number, cx = 0, cy = 0): [number, number][] =>
      [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h],
      ].map(([x, y]) => [x + cx, y + cy] as [number, number]);
    const check = (pts: [number, number][]) => {
      const ring = pts.map((p) => toLngLat(p, IMAGE_GARDEN_ORIGIN));
      return boundaryLimitError(ring, ringAreaM2(ring), IMAGE_GARDEN_ORIGIN);
    };
    // Distance limit: even a ring centred on the far corner of a full frame is within 5 km.
    expect(check(sq(10, half, half))).toBeNull();
    expect(check(sq(10, -half, half))).toBeNull();
    // Area limit: a 3 km square (9e6 m2) fits ...
    expect(check(sq(1500))).toBeNull();
    // ... but a ring around the whole 5 km frame (25e6 m2) is still too large.
    expect(check(sq(half))).toBe("boundaryTooLarge");
  });
});

describe("ringInsideImage input guards (D4)", () => {
  const mpp = 0.1;
  it("rejects fewer than 3 vertices", () => {
    expect(ringInsideImage([], size, mpp)).toEqual({ ok: false, error: "ringInvalid" });
    expect(
      ringInsideImage(
        [
          [0, 0],
          [0.0001, 0],
        ],
        size,
        mpp,
      ),
    ).toEqual({ ok: false, error: "ringInvalid" });
  });
  it("rejects lat/lng out of range (incl. lng that would wrap into the frame)", () => {
    for (const bad of [
      [360, 0],
      [180.1, 0],
      [-180.1, 0],
      [0, 90.1],
      [0, -90.1],
      [NaN, 0],
    ] as [number, number][]) {
      expect(ringInsideImage([[0, 0], [0.0001, 0], bad], size, mpp)).toEqual({
        ok: false,
        error: "ringInvalid",
      });
    }
  });
});

describe("normalizeBackgroundUrl strictness (D1)", () => {
  const prefix = "backgrounds/u1/";
  const host = "https://abc.public.blob.vercel-storage.com";
  const good = `${host}/backgrounds/u1/m.png`;
  it("returns the href to store", () => {
    expect(normalizeBackgroundUrl(good, prefix)).toBe(good);
  });
  it("rejects input that URL would silently repair", () => {
    for (const u of [
      ` ${good}`,
      `${good} `,
      `${good}\n`,
      `\t${good}`,
      good.replace("https://", "https:/"),
      good.replace("https://", "https:"),
      good.replace(".public.", "\u3002public\u3002"),
      good.replace(".com/", ".com:443/"),
      good.replace("abc", "ABC"),
      `${host}/backgrounds/u1/%252e%252e/x.png`,
      `${host}/backgrounds/u1/a%00.png`,
      `${host}/backgrounds/u1/x/../m.png`,
      "https://a.b.public.blob.vercel-storage.com/backgrounds/u1/m.png",
      "https://abc.public.blob.vercel-storage.com./backgrounds/u1/m.png",
    ]) {
      expect(normalizeBackgroundUrl(u, prefix), u).toBeNull();
    }
  });
  it("rejects encoded backslash and encoded prefix", () => {
    expect(isAllowedBackgroundUrl(`${host}/backgrounds/u1/%5c..%5c`, prefix)).toBe(false);
    expect(isAllowedBackgroundUrl(`${host}/%62ackgrounds/u1/m.png`, prefix)).toBe(false);
  });
  it("rejects prefixes with a leading slash or no trailing slash", () => {
    // "//" is preserved by URL, so a leading-slash prefix would match without the guard.
    expect(isAllowedBackgroundUrl(`${host}//backgrounds/u1/m.png`, "/backgrounds/u1/")).toBe(false);
    expect(isAllowedBackgroundUrl(good, "")).toBe(false);
    expect(isAllowedBackgroundUrl(good, "backgrounds/u1")).toBe(false);
  });
});
