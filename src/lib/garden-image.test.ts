import { describe, expect, it } from "vitest";
import {
  expectedBlobHost,
  geometriesFitFrame,
  geometryExtent,
  isOwnBackgroundFile,
  validateBackground,
} from "@/lib/garden-image";
import { frameFromScale } from "@/lib/image-plan";

const HOST = "abc123.public.blob.vercel-storage.com";
const good = {
  url: `https://${HOST}/backgrounds/u1/f.webp`,
  pathname: "backgrounds/u1/f.webp",
  widthPx: 1000,
  heightPx: 500,
  mPerPx: 0.1,
};

describe("expectedBlobHost", () => {
  it("derives the store host from the token and is null when unusable", () => {
    expect(expectedBlobHost("vercel_blob_rw_AbC123_secretpart")).toBe(HOST);
    expect(expectedBlobHost(undefined)).toBeNull();
    expect(expectedBlobHost("garbage")).toBeNull();
    // Mixed case, and further underscores belong to the secret, not the store id.
    expect(expectedBlobHost("vercel_blob_rw_XyZ9aB_sec_ret_more")).toBe(
      "xyz9ab.public.blob.vercel-storage.com",
    );
    expect(expectedBlobHost("vercel_blob_ro_abc_secret")).toBeNull();
  });
});

describe("validateBackground", () => {
  it("accepts a valid background and recomputes the frame", () => {
    const r = validateBackground(good, "u1", null);
    expect(r.ok && r.background.frame).toMatchObject({ widthM: 100, heightM: 50 });
  });
  it("rejects another user's path, a foreign host and a mismatched pathname", () => {
    expect(validateBackground(good, "u2", null)).toEqual({
      ok: false,
      error: "backgroundUrlInvalid",
    });
    expect(
      validateBackground(
        { ...good, url: "https://evil.example.com/backgrounds/u1/f.webp" },
        "u1",
        null,
      ),
    ).toMatchObject({ ok: false, error: "backgroundUrlInvalid" });
    expect(
      validateBackground({ ...good, pathname: "backgrounds/u1/other.webp" }, "u1", null),
    ).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
  });
  it("rejects another Vercel store only when the store host is known", () => {
    expect(validateBackground(good, "u1", "zzz999.public.blob.vercel-storage.com")).toMatchObject({
      ok: false,
      error: "backgroundUrlInvalid",
    });
    expect(validateBackground(good, "u1", HOST).ok).toBe(true);
  });
  it("rejects bad scale and bad pixel size", () => {
    for (const bad of [
      { mPerPx: 0 },
      { mPerPx: -1 },
      { mPerPx: NaN },
      { mPerPx: 50 },
      { widthPx: 10 },
      { heightPx: 7000.5 },
    ]) {
      expect(validateBackground({ ...good, ...bad }, "u1", null)).toEqual({
        ok: false,
        error: "backgroundScaleInvalid",
      });
    }
  });
});

describe("geometriesFitFrame", () => {
  const frame = frameFromScale(0.1, { widthPx: 1000, heightPx: 500 });
  if (!frame.ok) throw new Error("frame");
  it("measures every geometry kind", () => {
    expect(geometryExtent({ type: "point", x: 1, y: 2, r: 0.5 })).toEqual({
      minX: 0.5,
      maxX: 1.5,
      minY: 1.5,
      maxY: 2.5,
    });
    expect(geometryExtent({ type: "rect", x: 0, y: 0, w: 4, h: 2, rot: 90 })).toMatchObject({
      maxX: 1,
      maxY: 2,
    });
  });
  it("accepts objects inside and rejects ones outside the frame (50 x 25 m half-extent)", () => {
    expect(geometriesFitFrame([{ type: "point", x: 49, y: 24 }], frame)).toBe(true);
    expect(geometriesFitFrame([{ type: "point", x: 49, y: 26 }], frame)).toBe(false);
    expect(geometriesFitFrame([{ type: "rect", x: 49, y: 0, w: 4, h: 2, rot: 0 }], frame)).toBe(
      false,
    );
    expect(geometriesFitFrame([{ nonsense: true }], frame)).toBe(false);
    expect(geometriesFitFrame([], frame)).toBe(true);
  });
  it("is exact at every edge: on the edge fits, beyond the 1 mm tolerance does not", () => {
    // Half-extents are 50 m (x) and 25 m (y); tolerance is 1 mm.
    const pt = (x: number, y: number) => [{ type: "point", x, y }];
    expect(geometriesFitFrame(pt(-50, 0), frame)).toBe(true); // minX edge
    expect(geometriesFitFrame(pt(50, 0), frame)).toBe(true);
    expect(geometriesFitFrame(pt(0, -25), frame)).toBe(true); // minY edge
    expect(geometriesFitFrame(pt(0, 25), frame)).toBe(true); // maxY edge
    expect(geometriesFitFrame(pt(0, 25.0005), frame)).toBe(true); // within tolerance
    expect(geometriesFitFrame(pt(0, 25.0011), frame)).toBe(false);
    expect(geometriesFitFrame(pt(0, -25.0011), frame)).toBe(false);
    expect(geometriesFitFrame(pt(-50.0011, 0), frame)).toBe(false);
  });
  it("counts line width and point radius", () => {
    const line = (y: number, width: number) => [
      {
        type: "line",
        points: [
          [0, y],
          [10, y],
        ],
        width,
      },
    ];
    expect(geometriesFitFrame(line(24, 2), frame)).toBe(true); // 24 + 1 = 25
    expect(geometriesFitFrame(line(24, 2.5), frame)).toBe(false); // 24 + 1.25
    expect(geometriesFitFrame([{ type: "point", x: 0, y: 24, r: 1.5 }], frame)).toBe(false);
  });
  it("fails closed for null, non-object or non-finite geometry", () => {
    expect(geometryExtent(null as never)).toBeNull();
    expect(geometryExtent("x" as never)).toBeNull();
    expect(geometryExtent({ type: "point", x: NaN, y: 0 })).toBeNull();
    expect(geometriesFitFrame([null], frame)).toBe(false);
    expect(geometriesFitFrame(["junk", 5], frame)).toBe(false);
  });
});

describe("isOwnBackgroundFile", () => {
  const file = { url: good.url, pathname: good.pathname };
  it("accepts the user's own file", () => {
    expect(isOwnBackgroundFile(file, "u1", HOST)).toBe(true);
    expect(isOwnBackgroundFile(file, "u1", null)).toBe(true);
  });
  it("rejects another user's file, another store and a mismatched pathname", () => {
    expect(isOwnBackgroundFile(file, "u2", HOST)).toBe(false);
    expect(isOwnBackgroundFile(file, "u1", "other.public.blob.vercel-storage.com")).toBe(false);
    expect(isOwnBackgroundFile({ ...file, pathname: "backgrounds/u1/g.webp" }, "u1", HOST)).toBe(
      false,
    );
    expect(isOwnBackgroundFile({ url: "https://evil.example/x", pathname: "x" }, "u1", null)).toBe(
      false,
    );
  });
});

describe("isOwnBackgroundFile table (#169)", () => {
  const ok = { url: good.url, pathname: good.pathname };
  const cases: [string, { url: string; pathname: string }, string, string | null, boolean][] = [
    ["own file", ok, "u1", HOST, true],
    ["another user's file", ok, "u2", HOST, false],
    ["another user's file, store host unknown", ok, "u2", null, false],
    [
      "pathname does not match the URL",
      { ...ok, pathname: "backgrounds/u1/g.webp" },
      "u1",
      HOST,
      false,
    ],
    ["query string", { ...ok, url: `${good.url}?x=1` }, "u1", HOST, false],
    ["fragment", { ...ok, url: `${good.url}#x` }, "u1", HOST, false],
    [
      "dot-dot in the URL",
      { ...ok, url: `https://${HOST}/backgrounds/u1/../u2/f.webp` },
      "u1",
      HOST,
      false,
    ],
    [
      "dot-dot in the pathname",
      { ...ok, pathname: "backgrounds/u1/../u2/f.webp" },
      "u1",
      HOST,
      false,
    ],
    [
      "encoded dot-dot",
      { ...ok, url: `https://${HOST}/backgrounds/u1/%2e%2e/f.webp` },
      "u1",
      HOST,
      false,
    ],
    ["encoded slash", { ...ok, url: `https://${HOST}/backgrounds/u1%2Ff.webp` }, "u1", HOST, false],
    [
      "uppercase prefix",
      { url: `https://${HOST}/Backgrounds/u1/f.webp`, pathname: "Backgrounds/u1/f.webp" },
      "u1",
      HOST,
      false,
    ],
    [
      "uppercase host with a (rejected, fail-closed like validateBackground)",
      { ...ok, url: `https://${HOST.toUpperCase()}/backgrounds/u1/f.webp` },
      "u1",
      HOST,
      false,
    ],
    ["another store host", ok, "u1", "other.public.blob.vercel-storage.com", false],
    [
      "host with a suffix",
      { ...ok, url: `https://${HOST}.evil.com/backgrounds/u1/f.webp` },
      "u1",
      HOST,
      false,
    ],
    ["http", { ...ok, url: `http://${HOST}/backgrounds/u1/f.webp` }, "u1", HOST, false],
    [
      "trailing-dot host",
      { ...ok, url: `https://${HOST}./backgrounds/u1/f.webp` },
      "u1",
      HOST,
      false,
    ],
    [
      "directory only",
      { url: `https://${HOST}/backgrounds/u1/`, pathname: "backgrounds/u1/" },
      "u1",
      HOST,
      false,
    ],
    ["empty user id", ok, "", HOST, false],
  ];
  it.each(cases)("%s", (_name, input, userId, host, expected) => {
    expect(isOwnBackgroundFile(input, userId, host)).toBe(expected);
  });
});
