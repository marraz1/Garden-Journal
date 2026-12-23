import { describe, expect, it } from "vitest";
import {
  chromeSpan,
  HANDLE_REACH_PX,
  MIN_SIDE_PX,
  revealRect,
  type RevealInput,
  type RevealTarget,
} from "./draw-reveal";

const base: RevealInput = {
  viewport: { width: 375, height: 667 },
  centre: [0, 0],
  scale: 3,
  zoom: 10,
  zoomRange: { min: 8, max: 14 },
  rect: { x: 0, y: 0, w: 40, h: 14 },
  span: { top: 170, bottom: 400 },
};

/** Screen box (rectangle plus handle reach) after the camera has gone to `t`. */
function boxAfter(i: RevealInput, t: RevealTarget | null) {
  const cx = t?.cx ?? i.centre[0];
  const cy = t?.cy ?? i.centre[1];
  const s = i.scale * 2 ** ((t?.zoom ?? i.zoom) - i.zoom);
  const sx = i.viewport.width / 2 + s * (i.rect.x - cx);
  const sy = i.viewport.height / 2 - s * (i.rect.y - cy);
  const r = HANDLE_REACH_PX;
  return {
    left: sx - (i.rect.w * s) / 2 - r,
    right: sx + (i.rect.w * s) / 2 + r,
    top: sy - (i.rect.h * s) / 2 - r,
    bottom: sy + (i.rect.h * s) / 2 + r,
    s,
  };
}

describe("revealRect", () => {
  it("does nothing when the rectangle and its handles are already in the free area", () => {
    // 40 x 14 m at 3 px/m = 120 x 42 px, centred at y = 333.5: inside 170..400 with 22 px reach? 312..355 -> yes.
    expect(revealRect(base)).toBeNull();
  });

  it("pans a rectangle that sits under the bottom sheet up into the free area (wide picture)", () => {
    // A wide picture: the rectangle is at the picture centre, which is mid-screen, behind the sheet.
    const i: RevealInput = {
      ...base,
      span: { top: 170, bottom: 300 },
      picture: { halfW: 500, halfH: 150 },
    };
    const t = revealRect(i)!;
    expect(t).not.toBeNull();
    expect(t.zoom).toBe(i.zoom);
    const b = boxAfter(i, t);
    expect(b.top).toBeGreaterThanOrEqual(170 - 1e-6);
    expect(b.bottom).toBeLessThanOrEqual(300 + 1e-6);
    // Content moves up on screen when the camera looks lower (local y shrinks).
    expect(t.cy).toBeLessThan(0);
    expect(t.cx).toBe(0);
  });

  it("pans a rectangle that sits under the top bar down (tall picture)", () => {
    const i: RevealInput = {
      ...base,
      rect: { x: 0, y: 100, w: 40, h: 14 },
      picture: { halfW: 500, halfH: 500 },
    };
    // y = 100 m is 300 px above the centre: screen y 33, under the bar.
    const t = revealRect(i)!;
    const b = boxAfter(i, t);
    expect(b.top).toBeGreaterThanOrEqual(170 - 1e-6);
    expect(b.bottom).toBeLessThanOrEqual(400 + 1e-6);
    expect(t.cy).toBeGreaterThan(0 + 50);
  });

  it("pans sideways when the rectangle leaves the viewport", () => {
    const i: RevealInput = { ...base, rect: { x: 150, y: 0, w: 20, h: 14 } };
    const t = revealRect(i)!;
    const b = boxAfter(i, t);
    expect(b.left).toBeGreaterThanOrEqual(-1e-6);
    expect(b.right).toBeLessThanOrEqual(375 + 1e-6);
  });

  it("never moves the camera centre out of the picture: it gets as close as the picture allows", () => {
    const i: RevealInput = {
      ...base,
      span: { top: 170, bottom: 300 },
      picture: { halfW: 500, halfH: 5 },
    };
    const t = revealRect(i)!;
    expect(t.cy).toBe(-5);
  });

  it("zooms out, never in, when the handles do not fit the free area at this zoom (tiny picture)", () => {
    // Free area 90 px, rectangle 60 px + 44 px of reach: 104 px does not fit at this zoom.
    const i: RevealInput = {
      ...base,
      rect: { x: 0, y: 0, w: 40, h: 20 },
      span: { top: 300, bottom: 390 },
    };
    const t = revealRect(i)!;
    expect(t.zoom).toBeLessThan(i.zoom);
    expect(t.zoom).toBeGreaterThanOrEqual(i.zoomRange.min);
    const b = boxAfter(i, t);
    expect(b.top).toBeGreaterThanOrEqual(300 - 1e-6);
    expect(b.bottom).toBeLessThanOrEqual(390 + 1e-6);
  });

  it("does not zoom in when there is plenty of room", () => {
    const t = revealRect({ ...base, rect: { x: 0, y: 60, w: 6, h: 3 } })!;
    expect(t.zoom).toBe(base.zoom);
  });

  it("never zooms in, even when the one-handle-zone floor is above the current scale", () => {
    // 14 m high = 42 px at 3 px/m: under the floor (44 px). A narrow layer asks for a zoom-out.
    const t = revealRect({
      ...base,
      viewport: { width: 80, height: 667 },
      rect: { x: 5, y: 0, w: 40, h: 14 },
    })!;
    expect(t.zoom).toBe(base.zoom);
  });

  it("stops zooming out at the camera's minimum", () => {
    const i: RevealInput = {
      ...base,
      rect: { x: 0, y: 0, w: 40, h: 20 },
      span: { top: 300, bottom: 390 },
      zoomRange: { min: 9.9, max: 14 },
    };
    const t = revealRect(i)!;
    expect(t.zoom).toBeCloseTo(9.9, 9);
  });

  it("stops zooming out when the shorter side would drop under one handle zone", () => {
    // A narrow layer wants a much smaller scale than the floor allows.
    const i: RevealInput = {
      ...base,
      viewport: { width: 100, height: 667 },
      rect: { x: 0, y: 0, w: 40, h: 20 },
      zoomRange: { min: 0, max: 21 },
    };
    const t = revealRect(i)!;
    const b = boxAfter(i, t);
    expect(20 * b.s).toBeCloseTo(MIN_SIDE_PX, 6);
    expect(t.zoom).toBeLessThan(i.zoom);
  });

  it("leaves the camera alone when the free area is inverted (landscape 667 x 375: hint ends 178, sheet starts 122)", () => {
    const i: RevealInput = {
      ...base,
      viewport: { width: 667, height: 375 },
      rect: { x: 0, y: 0, w: 40, h: 20 },
      span: { top: 178, bottom: 122 },
      zoomRange: { min: 0, max: 21 },
    };
    expect(revealRect(i)).toBeNull();
  });

  it("leaves the camera alone when the free area is under one handle zone plus a minimum side", () => {
    expect(
      revealRect({
        ...base,
        span: { top: 300, bottom: 300 + MIN_SIDE_PX + 2 * HANDLE_REACH_PX - 1 },
      }),
    ).toBeNull();
    expect(
      revealRect({ ...base, span: { top: 300, bottom: 300 + MIN_SIDE_PX + 2 * HANDLE_REACH_PX } }),
    ).not.toBeNull();
  });

  it("never ends with more of the rectangle covered than it started with", () => {
    // Already inside the free area, but the camera centre sits outside the picture: following the
    // clamp would drag the rectangle out of the free area, so nothing happens.
    const i: RevealInput = {
      ...base,
      centre: [0, 100],
      rect: { x: 0, y: 100, w: 40, h: 14 },
      picture: { halfW: 500, halfH: 5 },
      span: { top: 170, bottom: 600 },
    };
    expect(revealRect(i)).toBeNull();
  });

  it("stays put when the picture clamp and zoom limit leave nothing to gain", () => {
    // The camera is at its minimum zoom and the picture clamp keeps the centre where it is.
    const i: RevealInput = {
      ...base,
      rect: { x: 0, y: 0, w: 40, h: 20 },
      span: { top: 300, bottom: 392 },
      zoomRange: { min: 10, max: 14 },
      picture: { halfW: 500, halfH: 0 },
    };
    expect(revealRect(i)).toBeNull();
  });

  it("uses the 20-50 % estimate when no chrome was measured (landscape 667 x 375)", () => {
    const i: RevealInput = {
      ...base,
      viewport: { width: 667, height: 375 },
      rect: { x: 0, y: 0, w: 30, h: 12 }, // 90 x 36 px
      span: null,
    };
    // Centre of the rectangle at y = 187.5 with reach: 147..228; the estimate is 75..187.5.
    const t = revealRect(i)!;
    const b = boxAfter(i, t);
    expect(b.top).toBeGreaterThanOrEqual(75 - 1e-6);
    expect(b.bottom).toBeLessThanOrEqual(187.5 + 1e-6);
  });

  it("is unusable on bad input", () => {
    expect(revealRect({ ...base, scale: 0 })).toBeNull();
    expect(revealRect({ ...base, viewport: { width: 0, height: 667 } })).toBeNull();
    expect(revealRect({ ...base, rect: { x: NaN, y: 0, w: 1, h: 1 } })).toBeNull();
    expect(revealRect({ ...base, rect: { x: 0, y: 0, w: 0, h: 1 } })).toBeNull();
  });
});

describe("chromeSpan", () => {
  it("is the rows between the lowest top chrome and the sheet, without margin", () => {
    expect(chromeSpan(667, [120, 170], 290)).toEqual({ top: 170, bottom: 290 });
  });

  it("keeps a thin or inverted span (the band check would have thrown it away)", () => {
    expect(chromeSpan(375, [150], 170)).toEqual({ top: 150, bottom: 170 });
    expect(chromeSpan(375, [250], 200)).toEqual({ top: 250, bottom: 200 });
  });

  it("is null for missing, non-finite or out-of-layer measurements", () => {
    expect(chromeSpan(0, [10], 100)).toBeNull();
    expect(chromeSpan(667, [], 100)).toBeNull();
    expect(chromeSpan(667, [10], null)).toBeNull();
    expect(chromeSpan(667, [NaN], 100)).toBeNull();
    expect(chromeSpan(667, [-5], 100)).toBeNull();
    expect(chromeSpan(667, [10], 900)).toBeNull();
  });
});
