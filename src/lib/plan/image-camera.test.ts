import { describe, expect, it, vi } from "vitest";
import { pixelToLocal, IMAGE_GARDEN_ORIGIN } from "@/lib/image-plan";
import { zoomBy } from "@/lib/maps/controls";
import {
  ANIMATION_MS,
  FIT_FILL,
  MAX_SCREEN_PX_PER_IMAGE_PX,
  DRAFT_KEEP_VISIBLE_PX,
  centreBounds,
  centreBoundsAtScale,
  createImageCamera,
  imageMatrixCss,
  scaleForZoom,
  zoomForScale,
  zoomLimits,
  placeAt,
  localToScreen as imageLocalToScreen,
  screenToLocal,
  type ImageCamera,
  type ImageFrameSpec,
} from "./image-camera";
import { localToScreen, objectTransform } from "./object-layer";

const VP = { width: 800, height: 600 };
const SPECS: ImageFrameSpec[] = [
  { size: { widthPx: 2000, heightPx: 1500 }, mpp: 0.05 }, // 100 m x 75 m
  { size: { widthPx: 640, heightPx: 480 }, mpp: 0.4 },
  { size: { widthPx: 4000, heightPx: 3000 }, mpp: 1.2 }, // 4.8 km
  { size: { widthPx: 100, heightPx: 80 }, mpp: 0.01 }, // 1 m
];

function ready(spec: ImageFrameSpec, opts: Partial<Parameters<typeof createImageCamera>[0]> = {}) {
  const cam = createImageCamera({ spec, reducedMotion: () => false, ...opts });
  cam.setViewport(VP.width, VP.height);
  return cam;
}

/** Screen position of image pixel (u, v) as the OBJECT layer would place the local point it covers. */
function objectScreenOfPixel(cam: ImageCamera, u: number, v: number) {
  const oc = cam.objectCamera()!;
  const t = objectTransform(oc, IMAGE_GARDEN_ORIGIN);
  const [x, y] = pixelToLocal([u, v], cam.spec.size, cam.spec.mpp);
  return localToScreen(t, x, y);
}

/** Screen position of the same pixel as the IMAGE is drawn: matrix * (u, v). */
function imageScreenOfPixel(cam: ImageCamera, u: number, v: number) {
  const m = cam.getMatrix()!;
  return { x: m.scale * u + m.tx, y: m.scale * v + m.ty };
}

function expectAligned(cam: ImageCamera) {
  const { widthPx, heightPx } = cam.spec.size;
  for (const [u, v] of [
    [0, 0],
    [widthPx, 0],
    [widthPx / 2, heightPx / 2],
    [widthPx * 0.3, heightPx * 0.8],
    [widthPx, heightPx],
  ]) {
    const a = objectScreenOfPixel(cam, u, v);
    const b = imageScreenOfPixel(cam, u, v);
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.01);
    expect(Math.abs(a.y - b.y)).toBeLessThan(0.01);
  }
}

describe("scale relation", () => {
  it("zoomForScale inverts scaleForZoom", () => {
    for (const z of [0, 5.5, 13, 21, 27.25])
      expect(zoomForScale(scaleForZoom(z))).toBeCloseTo(z, 9);
  });

  it.each(SPECS)("AC1: image draws at widthPx*mpp*scale, centred on the origin (%j)", (spec) => {
    const cam = ready(spec);
    for (const zoom of [cam.minZoom, (cam.minZoom + cam.maxZoom) / 2, cam.maxZoom]) {
      cam.setZoom(zoom);
      // setZoom animates; with a missing rAF it applies at once. Make sure it did.
      expect(cam.getZoom()).toBeCloseTo(zoom, 9);
      const s = scaleForZoom(zoom);
      const m = cam.getMatrix()!;
      expect(spec.size.widthPx * m.scale).toBeCloseTo(spec.size.widthPx * spec.mpp * s, 6);
      // Centre of the image sits under the viewport centre (view is centred on the origin).
      const c = imageScreenOfPixel(cam, spec.size.widthPx / 2, spec.size.heightPx / 2);
      expect(c.x).toBeCloseTo(VP.width / 2, 6);
      expect(c.y).toBeCloseTo(VP.height / 2, 6);
      expectAligned(cam);
    }
  });

  it("the object transform and the image agree at several zooms and off-centre views", () => {
    const cam = ready(SPECS[0]);
    for (const zoom of [cam.minZoom + 0.3, cam.getState().zoom, cam.maxZoom - 0.7]) {
      cam.setZoom(zoom);
      cam.dragBy(120, -75);
      expectAligned(cam);
    }
  });

  it("reports the synthetic origin as centre, heading 0", () => {
    const cam = ready(SPECS[0]);
    const c = cam.getCenter()!;
    expect(c.lat).toBeCloseTo(0, 12);
    expect(c.lng).toBeCloseTo(0, 12);
    expect(cam.getHeading()).toBe(0);
  });

  it("has no position until a viewport is known", () => {
    const cam = createImageCamera({ spec: SPECS[0] });
    expect(cam.isReady()).toBe(false);
    expect(cam.getCenter()).toBeUndefined();
    expect(cam.getZoom()).toBeUndefined();
    expect(cam.getMatrix()).toBeUndefined();
    cam.setViewport(0, 600);
    cam.setViewport(NaN, 600);
    expect(cam.isReady()).toBe(false);
  });
});

describe("fit and limits", () => {
  it("fits the whole image inside the viewport on load", () => {
    const cam = ready(SPECS[0]);
    const m = cam.getMatrix()!;
    const w = SPECS[0].size.widthPx * m.scale;
    const h = SPECS[0].size.heightPx * m.scale;
    expect(w).toBeLessThanOrEqual(VP.width + 1e-6);
    expect(h).toBeLessThanOrEqual(VP.height + 1e-6);
    expect(Math.max(w / VP.width, h / VP.height)).toBeCloseTo(FIT_FILL, 6);
  });

  it("AC3: zoom is clamped on both ends (setZoom, wheel, repeated +/-)", () => {
    const cam = ready(SPECS[0]);
    cam.setZoom(-5);
    expect(cam.getZoom()).toBeCloseTo(cam.minZoom, 9);
    cam.setZoom(99);
    expect(cam.getZoom()).toBeCloseTo(cam.maxZoom, 9);
    for (let i = 0; i < 80; i++) cam.zoomAround(0.75, { x: 10, y: 10 });
    expect(cam.getZoom()!).toBeLessThanOrEqual(cam.maxZoom + 1e-9);
    for (let i = 0; i < 120; i++) cam.zoomAround(-0.75, { x: 700, y: 500 });
    expect(cam.getZoom()!).toBeGreaterThanOrEqual(cam.minZoom - 1e-9);
  });

  it("max zoom is 8 screen px per image px; min is one level below fit", () => {
    const spec = SPECS[0];
    const lim = zoomLimits(spec, VP);
    expect(lim.max).toBeCloseTo(zoomForScale(MAX_SCREEN_PX_PER_IMAGE_PX / spec.mpp), 9);
    expect(lim.min).toBeCloseTo(lim.fit - 1, 9);
  });

  it("a tiny image still has room to zoom in past fit, and limits stay finite and ordered", () => {
    for (const spec of SPECS) {
      const lim = zoomLimits(spec, VP);
      expect(Number.isFinite(lim.min) && Number.isFinite(lim.max)).toBe(true);
      expect(lim.max).toBeGreaterThan(lim.fit);
      expect(lim.min).toBeLessThan(lim.fit);
      expect(lim.min).toBeGreaterThanOrEqual(0);
    }
  });

  it("zoomBy (the +/- buttons) honours the camera's range instead of 1..21", () => {
    const cam = ready(SPECS[3]); // 1 m image: fit zoom is far above Google's 21
    expect(cam.getZoom()!).toBeGreaterThan(21);
    zoomBy(cam, -1);
    expect(cam.getZoom()!).toBeLessThan(cam.maxZoom);
    expect(cam.getZoom()!).toBeGreaterThan(21);
    for (let i = 0; i < 100; i++) zoomBy(cam, 1);
    expect(cam.getZoom()).toBeCloseTo(cam.maxZoom, 9);
    for (let i = 0; i < 100; i++) zoomBy(cam, -1);
    expect(cam.getZoom()).toBeCloseTo(cam.minZoom, 9);
  });

  it("fit() returns to the fitted, centred view", () => {
    const cam = ready(SPECS[0]);
    const fit = cam.getState();
    cam.zoomAround(2, { x: 100, y: 100 });
    cam.dragBy(200, 100);
    cam.fit();
    expect(cam.getState()).toEqual(fit);
  });

  it("a resize keeps the view and re-clamps instead of refitting", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1.5, { x: 400, y: 300 });
    const before = cam.getState().zoom;
    cam.setViewport(400, 300);
    expect(cam.getState().zoom).toBeCloseTo(Math.max(before, cam.minZoom), 9);
  });
});

describe("AC2/AC3: drag, pinch, pan clamp", () => {
  it("drag moves image and objects by the same finger delta", () => {
    const cam = ready(SPECS[0]);
    const before = objectScreenOfPixel(cam, 1000, 750);
    const imgBefore = imageScreenOfPixel(cam, 1000, 750);
    cam.dragBy(30, -20);
    const after = objectScreenOfPixel(cam, 1000, 750);
    const imgAfter = imageScreenOfPixel(cam, 1000, 750);
    expect(after.x - before.x).toBeCloseTo(30, 4);
    expect(after.y - before.y).toBeCloseTo(-20, 4);
    expect(imgAfter.x - imgBefore.x).toBeCloseTo(30, 4);
    expect(imgAfter.y - imgBefore.y).toBeCloseTo(-20, 4);
    expectAligned(cam);
  });

  it("pinch: spreading fingers zooms about the midpoint, and image and objects stay aligned", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1, { x: 400, y: 300 }); // leave room to pan
    const z0 = cam.getZoom()!;
    const a = { x: 300, y: 300 };
    const b = { x: 500, y: 300 };
    cam.pinch(
      [a, b],
      [
        { x: 200, y: 300 },
        { x: 600, y: 300 },
      ],
    ); // spread 200 -> 400: +1 level
    expect(cam.getZoom()! - z0).toBeCloseTo(1, 6);
    expectAligned(cam);
  });

  it("pinch keeps the content under the midpoint under the midpoint (two-finger pan too)", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1.2, { x: 400, y: 300 });
    const s = cam.getState();
    const mid0 = { x: 400, y: 300 };
    // The pixel under the first midpoint
    const m = cam.getMatrix()!;
    const u = (mid0.x - m.tx) / m.scale;
    const v = (mid0.y - m.ty) / m.scale;
    cam.pinch(
      [
        { x: 350, y: 300 },
        { x: 450, y: 300 },
      ],
      [
        { x: 380, y: 340 },
        { x: 520, y: 340 },
      ], // spread 100 -> 140, midpoint -> (450, 340)
    );
    const p = imageScreenOfPixel(cam, u, v);
    expect(p.x).toBeCloseTo(450, 3);
    expect(p.y).toBeCloseTo(340, 3);
    expect(cam.getState().zoom).toBeCloseTo(s.zoom + Math.log2(1.4), 6);
    expectAligned(cam);
  });

  it("zoomAround keeps the anchor point still", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(0.5, { x: 400, y: 300 });
    const at = { x: 250, y: 420 };
    const m = cam.getMatrix()!;
    const u = (at.x - m.tx) / m.scale;
    const v = (at.y - m.ty) / m.scale;
    cam.zoomAround(1, at);
    const p = imageScreenOfPixel(cam, u, v);
    expect(p.x).toBeCloseTo(at.x, 4);
    expect(p.y).toBeCloseTo(at.y, 4);
  });

  it("the image cannot be panned out of view: the view centre stays inside it", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1.5, { x: 400, y: 300 });
    for (const [dx, dy] of [
      [1e6, 0],
      [-1e6, 0],
      [0, 1e6],
      [0, -1e6],
      [-1e6, -1e6],
    ]) {
      cam.dragBy(dx, dy);
      const { cx, cy } = cam.getState();
      expect(Math.abs(cx)).toBeLessThanOrEqual(50 + 1e-9); // half of 100 m
      expect(Math.abs(cy)).toBeLessThanOrEqual(37.5 + 1e-9);
      // ...which means the image still covers the middle of the screen.
      const m = cam.getMatrix()!;
      const left = m.tx;
      const right = m.tx + SPECS[0].size.widthPx * m.scale;
      const top = m.ty;
      const bottom = m.ty + SPECS[0].size.heightPx * m.scale;
      expect(left).toBeLessThanOrEqual(VP.width / 2 + 1e-6);
      expect(right).toBeGreaterThanOrEqual(VP.width / 2 - 1e-6);
      expect(top).toBeLessThanOrEqual(VP.height / 2 + 1e-6);
      expect(bottom).toBeGreaterThanOrEqual(VP.height / 2 - 1e-6);
    }
  });

  it("panTo clamps a far-away position back onto the image", () => {
    const cam = ready(SPECS[0]);
    cam.panTo({ lat: 1, lng: 1 });
    const { cx, cy } = cam.getState();
    expect(cx).toBeCloseTo(50, 6);
    expect(cy).toBeCloseTo(37.5, 6);
  });

  it("nudgeView moves the view: ArrowRight shows content further east", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1.5, { x: 400, y: 300 });
    const x0 = cam.getState().cx;
    cam.nudgeView(64, 0);
    expect(cam.getState().cx).toBeGreaterThan(x0);
    const y0 = cam.getState().cy;
    cam.nudgeView(0, -64); // up
    expect(cam.getState().cy).toBeGreaterThan(y0); // north
  });

  it("ignores NaN input rather than corrupting the state", () => {
    const cam = ready(SPECS[0]);
    const before = cam.getState();
    cam.setZoom(NaN);
    cam.panTo({ lat: NaN, lng: 0 });
    expect(cam.getState()).toEqual(before);
  });

  it("tap reports the pseudo lat/lng under the finger", () => {
    const cam = ready(SPECS[0]);
    const cb = vi.fn();
    const off = cam.onClick(cb);
    cam.tap({ x: 400, y: 300 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0].lat).toBeCloseTo(0, 10);
    expect(cb.mock.calls[0][0].lng).toBeCloseTo(0, 10);
    off();
    cam.tap({ x: 10, y: 10 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("onMove fires on every change and unsubscribes", () => {
    const cam = ready(SPECS[0]);
    const cb = vi.fn();
    const off = cam.onMove(cb);
    cam.dragBy(5, 5);
    cam.zoomAround(0.1, { x: 1, y: 1 });
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    cam.dragBy(5, 5);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});

describe("AC4: reduced motion", () => {
  function manual() {
    let cb: ((now: number) => void) | null = null;
    return {
      schedule: (f: (now: number) => void) => {
        cb = f;
        return 1;
      },
      cancel: () => {
        cb = null;
      },
      run: (now: number) => {
        const f = cb;
        cb = null;
        f?.(now);
      },
      pending: () => cb !== null,
    };
  }

  it("animates a +/- step over ANIMATION_MS when motion is allowed", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    const z0 = cam.getZoom()!;
    cam.setZoom(z0 + 1);
    expect(cam.getZoom()).toBe(z0); // nothing applied yet
    clock.run(1000);
    const mid = cam.getZoom()!;
    clock.run(1000 + ANIMATION_MS / 2);
    expect(cam.getZoom()!).toBeGreaterThan(mid);
    expect(cam.getZoom()!).toBeLessThan(z0 + 1);
    clock.run(1000 + ANIMATION_MS + 1);
    expect(cam.getZoom()).toBeCloseTo(z0 + 1, 9);
    expect(clock.pending()).toBe(false);
  });

  it("jumps straight to the target with reduced motion, scheduling nothing", () => {
    const clock = manual();
    const cam = ready(SPECS[0], {
      schedule: clock.schedule,
      cancel: clock.cancel,
      reducedMotion: () => true,
    });
    const z0 = cam.getZoom()!;
    cam.setZoom(z0 + 1);
    expect(cam.getZoom()).toBeCloseTo(z0 + 1, 9);
    cam.fit();
    expect(cam.getZoom()).toBeCloseTo(z0, 9);
    cam.zoomAround(1, { x: 100, y: 100 }, true);
    expect(clock.pending()).toBe(false);
  });

  it("direct manipulation cancels a running animation", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    cam.setZoom(cam.getZoom()! + 1);
    expect(clock.pending()).toBe(true);
    cam.dragBy(1, 1);
    expect(clock.pending()).toBe(false);
  });
});

describe("imageMatrixCss", () => {
  it("formats a CSS matrix with no exponent noise", () => {
    expect(imageMatrixCss({ scale: 0.5, tx: -12.3456789123, ty: 0 })).toBe(
      "matrix(0.5, 0, 0, 0.5, -12.345679, 0)",
    );
  });
});

describe("D1: non-finite input never corrupts the camera", () => {
  const bad = [NaN, Infinity, -Infinity];
  const sane = (cam: ImageCamera) => {
    const s = cam.getState();
    expect(Number.isFinite(s.cx) && Number.isFinite(s.cy) && Number.isFinite(s.zoom)).toBe(true);
  };

  it.each(bad)("dragBy / nudgeView ignore %s", (v) => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1, { x: 400, y: 300 });
    const before = cam.getState();
    cam.dragBy(v, 5);
    cam.dragBy(5, v);
    cam.nudgeView(v, 0);
    cam.nudgeView(0, v);
    expect(cam.getState()).toEqual(before);
    sane(cam);
  });

  it.each(bad)("zoomAround ignores %s (delta and anchor, animated or not)", (v) => {
    const cam = ready(SPECS[0]);
    const before = cam.getState();
    cam.zoomAround(v, { x: 1, y: 1 });
    cam.zoomAround(1, { x: v, y: 1 });
    cam.zoomAround(1, { x: 1, y: v }, true);
    expect(cam.getState()).toEqual(before);
  });

  it.each(bad)("pinch ignores %s in any of the eight coordinates", (v) => {
    const cam = ready(SPECS[0]);
    const before = cam.getState();
    const ok = [
      { x: 300, y: 300 },
      { x: 500, y: 300 },
    ] as const;
    for (const k of ["x", "y"] as const) {
      for (let i = 0; i < 2; i++) {
        const broken = ok.map((p, j) => (j === i ? { ...p, [k]: v } : p)) as [
          (typeof ok)[0],
          (typeof ok)[1],
        ];
        cam.pinch(broken, ok);
        cam.pinch(ok, broken);
      }
    }
    expect(cam.getState()).toEqual(before);
  });

  it.each(bad)("tap ignores %s and emits nothing", (v) => {
    const cam = ready(SPECS[0]);
    const cb = vi.fn();
    cam.onClick(cb);
    cam.tap({ x: v, y: 1 });
    cam.tap({ x: 1, y: v });
    expect(cb).not.toHaveBeenCalled();
  });

  it.each(bad)("setZoom, panTo ignore %s", (v) => {
    const cam = ready(SPECS[0]);
    const before = cam.getState();
    cam.setZoom(v);
    cam.panTo({ lat: v, lng: 0 });
    cam.panTo({ lat: 0, lng: v });
    expect(cam.getState()).toEqual(before);
  });
});

describe("D2: rapid +/- presses compound", () => {
  function manual() {
    let cb: ((now: number) => void) | null = null;
    return {
      schedule: (f: (now: number) => void) => {
        cb = f;
        return 1;
      },
      cancel: vi.fn(() => {
        cb = null;
      }),
      run: (now: number) => {
        const f = cb;
        cb = null;
        f?.(now);
      },
    };
  }

  it("two presses before the animation moves are two levels, not one", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    const z0 = cam.getZoom()!; // fractional fit zoom
    zoomBy(cam, 1);
    clock.run(0);
    clock.run(20); // mid-flight
    zoomBy(cam, 1);
    expect(cam.getTargetZoom()).toBeCloseTo(Math.round(z0) + 2, 9);
    clock.run(40);
    clock.run(40 + ANIMATION_MS + 1);
    expect(cam.getZoom()).toBeCloseTo(Math.round(z0) + 2, 9);
  });

  it("a press after the animation ends steps from the settled zoom", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    const z0 = cam.getZoom()!;
    zoomBy(cam, 1);
    clock.run(0);
    clock.run(ANIMATION_MS + 1);
    expect(cam.getTargetZoom()).toBeCloseTo(cam.getZoom()!, 9);
    zoomBy(cam, 1);
    expect(cam.getTargetZoom()).toBeCloseTo(Math.round(z0) + 2, 9);
    zoomBy(cam, -1);
    expect(cam.getTargetZoom()).toBeCloseTo(Math.round(z0) + 1, 9);
  });

  it("rapid presses still stop at the limits", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    for (let i = 0; i < 80; i++) zoomBy(cam, 1);
    expect(cam.getTargetZoom()).toBeCloseTo(cam.maxZoom, 9);
    for (let i = 0; i < 80; i++) zoomBy(cam, -1);
    expect(cam.getTargetZoom()).toBeCloseTo(cam.minZoom, 9);
  });

  it("getZoom stays the CURRENT zoom mid-animation (objects follow it); setZoom keeps a pending pan", () => {
    const clock = manual();
    const cam = ready(SPECS[0], { schedule: clock.schedule, cancel: clock.cancel });
    cam.zoomAround(1.5, { x: 400, y: 300 });
    const z0 = cam.getZoom()!;
    cam.panTo({ lat: 0, lng: 0.0001 });
    cam.setZoom(z0 + 1);
    clock.run(0);
    expect(cam.getZoom()).toBeCloseTo(z0, 6);
    clock.run(ANIMATION_MS + 1);
    expect(cam.getZoom()).toBeCloseTo(z0 + 1, 9);
    expect(cam.getState().cx).toBeGreaterThan(5); // 0.0001 deg of lng ~ 11 m, not lost
  });

  it("zoomBy on a map without getTargetZoom is unchanged", () => {
    const set = vi.fn();
    zoomBy({ getZoom: () => 10.4, setZoom: set, panTo: () => {} }, 1);
    expect(set).toHaveBeenCalledWith(11);
  });
});

describe("limits, clamps and cleanup (mutants)", () => {
  it("placeAt clamps the zoom at the limit and still honours the anchor", () => {
    const spec = SPECS[0];
    const lim = zoomLimits(spec, VP);
    const at = { x: 250, y: 200 };
    const base = { cx: 0, cy: 0, zoom: lim.fit };
    const local = screenToLocal(base, VP, at.x, at.y);
    const hi = placeAt(spec, lim, VP, lim.max + 10, local, at);
    expect(hi.zoom).toBe(lim.max);
    const lo = placeAt(spec, lim, VP, lim.min - 10, local, at);
    expect(lo.zoom).toBe(lim.min);
    const back = screenToLocal(hi, VP, at.x, at.y);
    expect(back[0]).toBeCloseTo(local[0], 6);
    expect(back[1]).toBeCloseTo(local[1], 6);
  });

  it("pinch with coincident fingers (zero spread) changes no zoom and stays finite", () => {
    const cam = ready(SPECS[0]);
    cam.zoomAround(1, { x: 400, y: 300 });
    const z0 = cam.getZoom()!;
    const p = { x: 300, y: 300 };
    cam.pinch(
      [p, p],
      [
        { x: 320, y: 300 },
        { x: 420, y: 300 },
      ],
    );
    cam.pinch(
      [
        { x: 320, y: 300 },
        { x: 420, y: 300 },
      ],
      [p, p],
    );
    expect(cam.getZoom()).toBeCloseTo(z0, 9);
    expect(Number.isFinite(cam.getState().cx)).toBe(true);
  });

  it("a tiny image on a huge viewport keeps max = fit + 1 (rawMax is below fit)", () => {
    const tiny = SPECS[3];
    const huge = { width: 4000, height: 3000 };
    const lim = zoomLimits(tiny, huge);
    expect(zoomForScale(MAX_SCREEN_PX_PER_IMAGE_PX / tiny.mpp)).toBeLessThan(lim.fit);
    expect(lim.max).toBeCloseTo(lim.fit + 1, 9);
  });

  it("enlarging the viewport re-clamps a zoom that fell below the new minimum", () => {
    const cam = ready(SPECS[0]);
    cam.setZoom(-10);
    const oldMin = cam.minZoom;
    cam.setViewport(1600, 1200);
    expect(cam.minZoom).toBeGreaterThan(oldMin);
    expect(cam.getZoom()).toBeCloseTo(cam.minZoom, 9);
  });

  it("dispose() cancels a pending frame and drops listeners", () => {
    const cancel = vi.fn();
    const cam = ready(SPECS[0], { schedule: () => 42, cancel });
    const move = vi.fn();
    const click = vi.fn();
    cam.onMove(move);
    cam.onClick(click);
    cam.setZoom(cam.getZoom()! + 1); // schedules frame 42
    cam.dispose();
    expect(cancel).toHaveBeenCalledWith(42);
    cam.dragBy(5, 5);
    cam.tap({ x: 1, y: 1 });
    expect(move).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});

describe("getInteractionCount", () => {
  it("counts every call that moves the view on purpose", () => {
    const cam = ready(SPECS[0]);
    const n = () => cam.getInteractionCount();
    expect(n()).toBe(0);
    cam.dragBy(5, 5);
    expect(n()).toBe(1);
    cam.nudgeView(5, 0);
    expect(n()).toBe(2);
    cam.zoomAround(0.5, { x: 100, y: 100 });
    expect(n()).toBe(3);
    cam.pinch(
      [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 90, y: 100 },
        { x: 210, y: 100 },
      ],
    );
    expect(n()).toBe(4);
    cam.setZoom(cam.getZoom()! + 1);
    expect(n()).toBe(5);
    cam.panTo({ lat: 0, lng: 0.0001 });
    expect(n()).toBe(6);
    cam.fit(false);
    expect(n()).toBe(7);
  });

  it("does not count a resize, a tap or a read", () => {
    const cam = ready(SPECS[0]);
    cam.setViewport(500, 700);
    cam.tap({ x: 10, y: 10 });
    cam.getCenter();
    cam.getZoom();
    expect(cam.getInteractionCount()).toBe(0);
  });

  it("does not count calls made before the camera has a viewport", () => {
    const cam = createImageCamera({ spec: SPECS[0] });
    cam.dragBy(5, 5);
    cam.setZoom(3);
    expect(cam.getInteractionCount()).toBe(0);
  });
});

describe("centre clamp while a draw draft is open (#223)", () => {
  // Tall picture: 2.5 m x 20 m on an 800x600 viewport.
  const TALL: ImageFrameSpec = { size: { widthPx: 250, heightPx: 2000 }, mpp: 0.01 };

  it("keeps the strict clamp when no draft is open", () => {
    const cam = ready(TALL);
    cam.dragBy(-100000, 100000);
    const { cx, cy } = cam.getState();
    expect(cx).toBeCloseTo(1.25, 9);
    expect(cy).toBeCloseTo(10, 9);
    expect(centreBounds(TALL, 5, { vp: VP, draftOpen: false })).toEqual(centreBounds(TALL, 5));
  });

  it("lets the centre leave the picture while a draft is open, by half a viewport minus 64 px", () => {
    const cam = ready(TALL);
    cam.setDraftOpen(true);
    cam.dragBy(-100000, 0);
    const st = cam.getState();
    const s = scaleForZoom(st.zoom);
    expect(st.cx).toBeGreaterThan(1.25);
    expect(st.cx).toBeCloseTo(1.25 + (VP.width / 2 - DRAFT_KEEP_VISIBLE_PX) / s, 9);
  });

  it("never loses the picture: at the limit its edge is still 64 px inside the viewport", () => {
    const cam = ready(TALL);
    cam.setDraftOpen(true);
    cam.dragBy(-1e6, 1e6); // pulls the centre to the far bottom-right
    const st = cam.getState();
    // Right edge of the picture sits 64 px from the left screen edge; its top edge 64 px from the bottom.
    expect(imageLocalToScreen(st, VP, [1.25, 0]).x).toBeCloseTo(DRAFT_KEEP_VISIBLE_PX, 6);
    expect(imageLocalToScreen(st, VP, [0, 10]).y).toBeCloseTo(VP.height - DRAFT_KEEP_VISIBLE_PX, 6);
  });

  it("snaps back inside the picture once the draft closes", () => {
    const cam = ready(TALL);
    cam.setDraftOpen(true);
    cam.dragBy(-100000, 0);
    cam.setDraftOpen(false);
    expect(cam.getState().cx).toBeCloseTo(1.25, 9);
  });

  it("pinch and wheel zoom respect the same rule", () => {
    const strict = ready(TALL);
    strict.dragBy(-1e6, 0);
    strict.zoomAround(0.5, { x: 700, y: 300 });
    const relaxed = ready(TALL);
    relaxed.setDraftOpen(true);
    relaxed.dragBy(-1e6, 0);
    relaxed.zoomAround(0.5, { x: 700, y: 300 });
    expect(strict.getState().cx).toBeLessThanOrEqual(1.25 + 1e-9);
    expect(relaxed.getState().cx).toBeGreaterThan(1.25);
  });
});

describe("the keep-visible margin counts the chrome (#223)", () => {
  const VP2 = { width: 568, height: 320 };
  // Top bar to y=64, sheet from y=256, column from x=380.
  const free = { top: 64, bottom: 256, right: 380 };
  const S = 10; // px per metre
  const b = (f?: typeof free) =>
    centreBoundsAtScale(100, 100, S, { vp: VP2, draftOpen: true, free: f });

  it("each extreme leaves 64 px of picture inside the free area, not just the viewport", () => {
    const r = b(free);
    // Picture edges on screen at each extreme centre (screen = vp/2 - S * (edge - centre)).
    const rightEdgeX = VP2.width / 2 + S * (50 - r.maxX);
    const leftEdgeX = VP2.width / 2 + S * (-50 - r.minX);
    const topEdgeY = VP2.height / 2 - S * (50 - r.maxY);
    const bottomEdgeY = VP2.height / 2 - S * (-50 - r.minY);
    expect(rightEdgeX).toBeCloseTo(0 + DRAFT_KEEP_VISIBLE_PX, 6);
    expect(leftEdgeX).toBeCloseTo(free.right - DRAFT_KEEP_VISIBLE_PX, 6);
    expect(topEdgeY).toBeCloseTo(free.bottom - DRAFT_KEEP_VISIBLE_PX, 6);
    expect(bottomEdgeY).toBeCloseTo(free.top + DRAFT_KEEP_VISIBLE_PX, 6);
  });

  it("is tighter than the viewport-only rule wherever chrome covers the viewport", () => {
    const withChrome = b(free);
    const bare = b();
    expect(withChrome.maxX).toBe(bare.maxX); // nothing covers the left
    expect(withChrome.minX).toBeGreaterThan(bare.minX);
    expect(withChrome.maxY).toBeLessThan(bare.maxY);
    expect(withChrome.minY).toBeGreaterThan(bare.minY);
  });

  it("tightens below the strict clamp where the chrome covers the centre, never past Fit's centre (#249)", () => {
    // Free area only 10 px wide on the left, none vertically: every side is tightened, and the
    // floor of minus half the picture keeps (0, 0) allowed so Fit can always come back.
    const r = b({ top: 300, bottom: 20, right: 10 });
    expect(r.minX).toBeCloseTo(-50 + (284 + 64 - 10) / S, 9);
    expect(r.minY).toBeCloseTo(-50 + (300 + 64 - 160) / S, 9);
    expect(r.maxY).toBeCloseTo(50 - (160 + 64 - 20) / S, 9);
    expect(r.maxX).toBeCloseTo(50 + (284 - 64) / S, 9);
    const extreme = b({ top: 4000, bottom: -4000, right: -4000 });
    expect(extreme.minX).toBe(0);
    expect(extreme.maxY).toBe(0);
    expect(extreme.minY).toBe(0);
  });

  it("landscape 568x320 with the column at x=300: the picture's left edge keeps 64 px free (#249)", () => {
    const r = b({ top: 64, bottom: 256, right: 300 });
    // 300 - 64 = 236 < 284: the centre sits under the column, so it must stay inside the picture.
    expect(r.minX).toBeGreaterThan(-50);
    const leftEdgeX = VP2.width / 2 + S * (-50 - r.minX);
    expect(leftEdgeX).toBeCloseTo(300 - DRAFT_KEEP_VISIBLE_PX, 6);
  });

  it("portrait 320x568 with the top bar at y=300: the picture's top edge keeps 64 px free (#249)", () => {
    const P = { width: 320, height: 568 };
    const r = centreBoundsAtScale(100, 100, S, {
      vp: P,
      draftOpen: true,
      free: { top: 300, bottom: 560 },
    });
    const bottomEdgeY = P.height / 2 - S * (-50 - r.minY);
    expect(bottomEdgeY).toBeCloseTo(300 + DRAFT_KEEP_VISIBLE_PX, 6);
  });

  it("the camera applies the free area it was given", () => {
    const cam = createImageCamera({ spec: SPECS[0], reducedMotion: () => false });
    cam.setViewport(VP2.width, VP2.height);
    cam.setDraftOpen(true, free);
    cam.dragBy(1e6, 0); // centre far to the left
    const st = cam.getState();
    const scale = scaleForZoom(st.zoom);
    const { widthM } = { widthM: SPECS[0].size.widthPx * SPECS[0].mpp };
    expect(imageLocalToScreen(st, VP2, [-widthM / 2, 0]).x).toBeCloseTo(
      free.right - DRAFT_KEEP_VISIBLE_PX,
      6,
    );
    expect(scale).toBeGreaterThan(0);
  });

  it("closing while a move is animating snaps the heading target back inside the picture", () => {
    const queue: Array<(now: number) => void> = [];
    const cam = createImageCamera({
      spec: TALL_FOR_SNAP,
      reducedMotion: () => false,
      schedule: (f) => queue.push(f),
      cancel: () => {},
    });
    cam.setViewport(VP.width, VP.height);
    cam.setDraftOpen(true);
    cam.panTo({ lat: 0, lng: 0.0003 }); // starts an animation to a centre outside the picture
    cam.setDraftOpen(false);
    queue.splice(0).forEach((f) => f(1e9)); // run whatever is left to completion
    queue.splice(0).forEach((f) => f(2e9));
    expect(cam.getState().cx).toBeLessThanOrEqual(1.25 + 1e-9);
  });
});

const TALL_FOR_SNAP: ImageFrameSpec = { size: { widthPx: 250, heightPx: 2000 }, mpp: 0.01 };
