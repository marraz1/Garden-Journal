import { describe, expect, it } from "vitest";
import {
  REVEAL_TOP_PX,
  freeSpansForCard,
  geometryRect,
  revealSelection,
  revealSelectionWithSpan,
  type Box,
} from "./select-reveal";

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

describe("geometryRect", () => {
  it("boxes a rotated rect by its corners", () => {
    const r = geometryRect("bed", { type: "rect", x: 1, y: 2, w: 4, h: 2, rot: 90 });
    expect(r?.x).toBeCloseTo(1);
    expect(r?.y).toBeCloseTo(2);
    expect(r?.w).toBeCloseTo(2);
    expect(r?.h).toBeCloseTo(4);
  });

  it("boxes a point by its radius and a polygon by its vertices", () => {
    expect(geometryRect("tree", { type: "point", x: 0, y: 0, r: 1 })).toMatchObject({ w: 2, h: 2 });
    expect(
      geometryRect("patch", {
        type: "polygon",
        points: [
          [0, 0],
          [4, 0],
          [4, 2],
        ],
      }),
    ).toEqual({ x: 2, y: 1, w: 4, h: 2 });
  });

  it("has nothing to reveal for the derived lawn", () => {
    expect(geometryRect("lawn", { type: "multipolygon", polygons: [] })).toBeNull();
  });
});

const NO_CHROME = { header: null, toolbar: null };

describe("freeSpansForCard", () => {
  const layer = box(0, 0, 320, 568);

  it("ends above a bottom-sheet card and under the fallback header", () => {
    expect(freeSpansForCard(layer, box(8, 253, 312, 524), null, NO_CHROME)).toEqual([
      { top: REVEAL_TOP_PX, bottom: 245 },
    ]);
    expect(REVEAL_TOP_PX).toBe(72);
  });

  it("uses the measured header and toolbar bottoms, relative to the layer", () => {
    const l = box(0, 10, 320, 578);
    const spans = freeSpansForCard(l, box(8, 310, 312, 560), null, { header: 110, toolbar: 180 });
    expect(spans).toEqual([{ top: 170, bottom: 292 }]);
  });

  it("keeps a sheet's selection clear of the portrait buttons row at 320x568", () => {
    // buttons x 160..308, y 168..212; toolbar ends 170; card top 253: only the left strip fits
    const spans = freeSpansForCard(layer, box(8, 253, 312, 524), box(160, 168, 308, 212), {
      header: 64,
      toolbar: 170,
    });
    expect(spans).toEqual([{ top: 64, bottom: 245, right: 152 }]);
  });

  it("goes below the buttons row when there is room for it (375x667)", () => {
    const tall = box(0, 0, 375, 667);
    const spans = freeSpansForCard(tall, box(8, 400, 367, 627), box(215, 168, 363, 212), {
      header: 64,
      toolbar: 170,
    });
    expect(spans?.[0]).toEqual({ top: 220, bottom: 392 });
  });

  it("stops left of a side card, and of the buttons when they sit left of it", () => {
    const wide = box(0, 0, 667, 375);
    const card = box(320, 60, 659, 335);
    expect(freeSpansForCard(wide, card, null, NO_CHROME)?.[0]).toMatchObject({ right: 312 });
    expect(freeSpansForCard(wide, card, box(264, 120, 308, 270), NO_CHROME)?.[0]).toMatchObject({
      right: 256,
    });
    // buttons right of the card (md+) do not narrow it
    expect(freeSpansForCard(wide, card, box(660, 120, 704, 270), NO_CHROME)?.[0]).toMatchObject({
      right: 312,
    });
  });

  it("never lets the side span shrink below the dock gutter", () => {
    const narrow = box(0, 0, 200, 400);
    expect(freeSpansForCard(narrow, box(60, 80, 190, 380), null, NO_CHROME)?.[0]).toMatchObject({
      right: 56,
    });
  });

  it("gives up on an unusable layer or card", () => {
    expect(freeSpansForCard(box(0, 0, 0, 0), box(0, 0, 1, 1), null, NO_CHROME)).toBeNull();
    expect(freeSpansForCard(layer, box(NaN, 0, 1, 1), null, NO_CHROME)).toBeNull();
  });
});

describe("revealSelection (320x568, bed in the lower half)", () => {
  // 10 px per metre, camera centred at the origin; layer 320 x 500.
  const base = {
    viewport: { width: 320, height: 500 },
    centre: [0, 0] as [number, number],
    scale: 10,
    zoom: 5,
    zoomRange: { min: 0, max: 10 },
    kind: "bed" as const,
    layer: box(0, 0, 320, 500),
    card: box(8, 189, 312, 460),
    controls: null,
    chrome: NO_CHROME,
  };

  it("moves the camera so the bed's handles clear the card", () => {
    // bed centre 12 m south of the camera: screen y = 250 + 120 = 370, handles to ~392: under card (189)
    const geometry = { type: "rect" as const, x: 0, y: -12, w: 4, h: 2, rot: 0 };
    const t = revealSelection({ ...base, geometry });
    expect(t).not.toBeNull();
    // After the move the bottom handle reach sits above the free bottom (189 - 8).
    const screenY = 250 - 10 * (geometry.y - t!.cy);
    expect(screenY + 10 + 22).toBeLessThanOrEqual(181 + 0.6);
  });

  it("leaves the camera alone when the bed is already clear", () => {
    const geometry = { type: "rect" as const, x: 0, y: 14, w: 4, h: 2, rot: 0 };
    expect(revealSelection({ ...base, geometry })).toBeNull();
  });

  it("does nothing without a card on the layer", () => {
    const geometry = { type: "rect" as const, x: 0, y: -12, w: 4, h: 2, rot: 0 };
    expect(revealSelection({ ...base, geometry, card: box(0, 0, NaN, 0) })).toBeNull();
  });

  it("moves a bed that sits under the buttons row in portrait", () => {
    // 320x568-like: buttons x 160..308, y 168..212 (layer 0..568). Bed at x 145..175, y 170..185.
    const t = revealSelection({
      ...base,
      viewport: { width: 320, height: 568 },
      layer: box(0, 0, 320, 568),
      card: box(8, 253, 312, 524),
      controls: box(160, 168, 308, 212),
      chrome: { header: 64, toolbar: 170 },
      // centre (160, 284) is screen centre; bed centre screen (160, 177) = 10.7 m north
      geometry: { type: "rect", x: 0, y: 10.7, w: 3, h: 1.5, rot: 0 },
    });
    expect(t).not.toBeNull();
    // handles left of the buttons (x <= 152 minus reach) after the move
    const sx = 160 + 10 * (0 - t!.cx);
    expect(sx + 15 + 22).toBeLessThanOrEqual(152 + 0.6);
    expect(t!.zoom).toBeLessThanOrEqual(5);
  });

  it("keeps a zoomed-out bed's handles below the measured toolbar", () => {
    const t = revealSelection({
      ...base,
      viewport: { width: 320, height: 700 },
      layer: box(0, 0, 320, 700),
      card: box(8, 420, 312, 660),
      chrome: { header: 100, toolbar: 170 },
      geometry: { type: "rect", x: 0, y: 25, w: 20, h: 6, rot: 0 },
    });
    expect(t).not.toBeNull();
    const k = 2 ** (t!.zoom - 5);
    const top = 350 - 10 * k * (28 - t!.cy);
    expect(top - 22).toBeGreaterThanOrEqual(170 - 0.6);
  });

  it("falls back to the header when the toolbar leaves no room above the card", () => {
    // 320x568 with chips: 170..245 is too thin, so the header (64) is the limit.
    const t = revealSelection({
      ...base,
      viewport: { width: 320, height: 568 },
      layer: box(0, 0, 320, 568),
      card: box(8, 253, 312, 524),
      chrome: { header: 64, toolbar: 170 },
      geometry: { type: "rect", x: 0, y: -10, w: 4, h: 2, rot: 0 },
    });
    expect(t).not.toBeNull();
  });
});

describe("revealSelection at the picture's edge (#249)", () => {
  // Landscape 568x320, 10 px per metre, 20 m wide picture (centre +-10 m). The card is a column on
  // the right from x=300. A bed on the picture's right edge cannot clear it with the strict clamp.
  const input = {
    viewport: { width: 568, height: 320 },
    centre: [0, 0] as [number, number],
    scale: 10,
    zoom: 5,
    zoomRange: { min: 0, max: 10 },
    picture: { halfW: 10, halfH: 10 },
    kind: "bed" as const,
    geometry: { type: "rect" as const, x: 9, y: 0, w: 2, h: 2, rot: 0 },
    layer: box(0, 0, 568, 320),
    card: box(300, 8, 560, 312),
    controls: null,
    chrome: NO_CHROME,
  };

  it("moves the centre past the picture edge so the handles leave the card's shadow", () => {
    const t = revealSelectionWithSpan(input);
    expect(t).not.toBeNull();
    expect(t!.target.cx).toBeGreaterThan(10); // beyond the strict bound
    const rightHandleX = 284 + 10 * (9 - t!.target.cx) + 10 + 22;
    expect(rightHandleX).toBeLessThanOrEqual(t!.span.right! + 0.6);
  });

  it("still leaves the picture 64 px in the free area", () => {
    const t = revealSelectionWithSpan(input)!;
    const leftEdgeX = 284 + 10 * (-10 - t.target.cx);
    expect(leftEdgeX).toBeGreaterThanOrEqual(0); // the whole picture is not pushed off screen
    expect(t.target.cx).toBeLessThanOrEqual(10 + (284 - 64) / 10 + 1e-9);
  });

  it("revealSelection returns the same target", () => {
    expect(revealSelection(input)).toEqual(revealSelectionWithSpan(input)!.target);
  });
});

describe("a thin toolbar-bottom span and a small object (#249, 320x568)", () => {
  const layer = box(0, 0, 320, 568);
  const card = box(8, 253, 312, 524);
  const chrome = { header: 64, toolbar: 170 };

  it("rejects the toolbar tier for a big object but takes it for a tiny one", () => {
    // Span under the toolbar is 170..245 = 75 px: below the 88 px a full-size shape needs.
    const big = freeSpansForCard(layer, card, null, chrome, { w: 10, h: 10 }, 10);
    expect(big).toEqual([{ top: 64, bottom: 245 }]);
    // A 0.9 m bed at 10 px/m is 9 px: 9 + 44 = 53 px fits 75.
    const tiny = freeSpansForCard(layer, card, null, chrome, { w: 0.9, h: 0.9 }, 10);
    expect(tiny).toEqual([{ top: 170, bottom: 245 }]);
  });

  it("keeps the old minimum when the object is not given", () => {
    expect(freeSpansForCard(layer, card, null, chrome)).toEqual([{ top: 64, bottom: 245 }]);
  });

  it("reveals a tiny bed on the picture's top edge below the toolbar", () => {
    const t = revealSelectionWithSpan({
      viewport: { width: 320, height: 568 },
      centre: [0, 0],
      scale: 10,
      zoom: 5,
      zoomRange: { min: 0, max: 10 },
      picture: { halfW: 16, halfH: 28 },
      kind: "bed",
      geometry: { type: "rect", x: 0, y: 27, w: 0.9, h: 0.9, rot: 0 },
      layer,
      card,
      controls: null,
      chrome,
    });
    expect(t).not.toBeNull();
    expect(t!.span.top).toBe(170);
  });
});
