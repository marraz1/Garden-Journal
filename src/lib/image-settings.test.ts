import { describe, expect, it } from "vitest";
import { pixelToLngLat } from "@/lib/image-plan";
import {
  backgroundPathnameOf,
  backgroundPayload,
  currentWidthText,
  outlineFitsNewFrame,
  sameRingPx,
  scaleChanged,
  storedRingPx,
} from "./image-settings";

const SIZE = { widthPx: 1000, heightPx: 800 };

describe("backgroundPathnameOf", () => {
  const url = "https://abc.public.blob.vercel-storage.com/backgrounds/u1/a%20b.webp";
  it("prefers the stored value", () => {
    expect(backgroundPathnameOf(url, "backgrounds/u1/x.webp")).toBe("backgrounds/u1/x.webp");
  });
  it("derives the decoded blob key from the URL when the row has none", () => {
    expect(backgroundPathnameOf(url, null)).toBe("backgrounds/u1/a b.webp");
  });
  it("is null without either, or for a malformed URL", () => {
    expect(backgroundPathnameOf(null, null)).toBeNull();
    expect(backgroundPathnameOf("not a url", undefined)).toBeNull();
    expect(backgroundPathnameOf("https://abc.public.blob.vercel-storage.com/", "")).toBeNull();
  });
});

describe("scale prefill and change detection", () => {
  it("prefills the current width in metres without float noise", () => {
    expect(currentWidthText(SIZE, 0.05)).toBe("50");
    expect(currentWidthText({ widthPx: 1234, heightPx: 800 }, 0.0731)).toBe("90.2054");
  });
  it("treats the prefilled value as unchanged and a real edit as changed", () => {
    const mpp = 0.0731;
    const retyped = Number(currentWidthText({ widthPx: 1234, heightPx: 800 }, mpp)) / 1234;
    expect(scaleChanged(mpp, retyped)).toBe(false);
    expect(scaleChanged(0.05, 0.06)).toBe(true);
    expect(scaleChanged(0.05, 0.0499)).toBe(true);
  });
});

describe("rings", () => {
  const px = [
    [300, 200],
    [700, 200],
    [700, 600],
  ] as const;
  it("storedRingPx inverts pixelToLngLat", () => {
    const ring = px.map((p) => pixelToLngLat(p, SIZE, 0.05));
    storedRingPx(ring, SIZE, 0.05).forEach((p, i) => {
      expect(p[0]).toBeCloseTo(px[i][0], 6);
      expect(p[1]).toBeCloseTo(px[i][1], 6);
    });
  });
  it("sameRingPx is order and length sensitive", () => {
    expect(sameRingPx(px, [...px])).toBe(true);
    expect(sameRingPx(px, [px[1], px[0], px[2]])).toBe(false);
    expect(sameRingPx(px, px.slice(0, 2))).toBe(false);
    expect(sameRingPx(null, px)).toBe(false);
  });
  it("outlineFitsNewFrame keeps metres: a smaller frame can push the outline off", () => {
    const ring = [
      [100, 100],
      [900, 100],
      [900, 700],
      [100, 700],
    ].map((p) => pixelToLngLat([p[0], p[1]], SIZE, 0.05)); // 40 x 30 m
    expect(outlineFitsNewFrame(ring, SIZE, 0.05)).toBe(true);
    expect(outlineFitsNewFrame(ring, SIZE, 0.03)).toBe(false); // frame 30 x 24 m
    expect(outlineFitsNewFrame(ring, SIZE, 0.06)).toBe(true);
  });
});

it("backgroundPayload matches updateGardenBackground's wire format", () => {
  expect(backgroundPayload({ url: "u", pathname: "p" }, SIZE, 0.05)).toEqual({
    background: { url: "u", pathname: "p", widthPx: 1000, heightPx: 800, mPerPx: 0.05 },
  });
});
