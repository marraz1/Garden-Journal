/**
 * Camera for an uploaded-image plan background (IMG-03). No map provider, no DOM.
 *
 * The object layer derives its one affine transform from the camera's centre,
 * zoom and heading via `objectTransform`, which assumes Web Mercator
 * pixels-per-metre at the origin latitude. The image origin is lat/lng 0/0, so
 * this camera speaks exactly that language: its state is the view centre in
 * LOCAL METRES plus a Google-style zoom, and `getCenter()` converts the centre
 * to the synthetic lng/lat with `toLngLat`. Screen scale is therefore
 * `s = pixelsPerMetre(0, zoom)` px per metre, and the image (1 px = `mpp` m)
 * is drawn `s * mpp` screen px per image px, i.e. `widthPx * mpp * s` wide.
 *
 *   screen.x = vw/2 + s * (x - cx)
 *   screen.y = vh/2 - s * (y - cy)       (local is y-up, screen is y-down)
 *
 * which is `objectTransform` with heading 0 (`a = s, b = 0, ox = vw/2 - s*cx`).
 * The image never rotates: `getHeading()` is 0.
 */
import { toLocal, toLngLat, type LocalPoint } from "@/lib/geo";
import { IMAGE_GARDEN_ORIGIN, type ImageSize } from "@/lib/image-plan";
import { pixelsPerMetre, type ObjectCamera } from "@/lib/plan/object-layer";
import type { PlanCamera, PlanLatLng } from "@/lib/plan/plan-camera";

export interface ImageFrameSpec {
  size: ImageSize;
  /** Metres per image pixel. */
  mpp: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

/** View centre in local metres, and Google-style zoom. */
export interface ImageCameraState {
  cx: number;
  cy: number;
  zoom: number;
}

export interface ZoomLimits {
  min: number;
  max: number;
  /** Zoom at which the whole image fits the viewport. */
  fit: number;
}

/** The fitted image fills this share of the shorter-fitting viewport side. */
export const FIT_FILL = 0.94;
/** Zoom out this many levels past "fit" (so the image can be seen with a margin). */
export const MIN_ZOOM_BELOW_FIT = 1;
/** Zoom in until one image pixel is this many screen pixels. */
export const MAX_SCREEN_PX_PER_IMAGE_PX = 8;
/** Hard ceiling; beyond this CSS transforms lose float precision. */
export const ZOOM_CEILING = 32;
export const ANIMATION_MS = 200;

const BASE_SCALE = pixelsPerMetre(0, 0);

/** Screen px per metre at `zoom` on the equator (what `objectTransform` uses). */
export const scaleForZoom = (zoom: number) => pixelsPerMetre(0, zoom);
/** Inverse of {@link scaleForZoom}. */
export const zoomForScale = (scale: number) => Math.log2(scale / BASE_SCALE);

export function frameExtentM(spec: ImageFrameSpec): { widthM: number; heightM: number } {
  return { widthM: spec.size.widthPx * spec.mpp, heightM: spec.size.heightPx * spec.mpp };
}

export function fitZoom(spec: ImageFrameSpec, vp: ViewportSize): number {
  const { widthM, heightM } = frameExtentM(spec);
  return zoomForScale(Math.min(vp.width / widthM, vp.height / heightM) * FIT_FILL);
}

export function zoomLimits(spec: ImageFrameSpec, vp: ViewportSize): ZoomLimits {
  const fit = fitZoom(spec, vp);
  const min = Math.max(0, fit - MIN_ZOOM_BELOW_FIT);
  const rawMax = zoomForScale(MAX_SCREEN_PX_PER_IMAGE_PX / spec.mpp);
  // A tiny image on a big screen is already past 8x at "fit": still allow one level in.
  const max = Math.min(ZOOM_CEILING, Math.max(rawMax, fit + 1));
  return { min, max, fit };
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Picture px that must stay visible, outside the chrome, while a draft is open. */
export const DRAFT_KEEP_VISIBLE_PX = 64;

/**
 * The part of the viewport (px) the draw chrome leaves free: below `top`, above `bottom`, left of
 * `right`. A missing side means the viewport edge. {@link Span} of the draw reveal fits this.
 */
export interface FreeArea {
  top?: number;
  bottom?: number;
  right?: number;
}

/** The viewport and draft flag that decide how far the view centre may leave the picture. */
export interface ClampContext {
  vp: ViewportSize;
  draftOpen: boolean;
  free?: FreeArea | null;
}

export interface CentreBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Where the view centre may sit, for a picture `widthM` x `heightM` at `scale` px per metre.
 *
 * Browsing: inside the picture rectangle, so some of it is always under the middle of the screen.
 *
 * Draft open: the centre may leave the picture on each side as far as keeps
 * {@link DRAFT_KEEP_VISIBLE_PX} of the picture visible INSIDE THE FREE AREA, not just the viewport
 * (chrome covers part of it). With free area [0, right] x [top, bottom] in a viewport W x H:
 *   past the right edge  by at most (W/2 - 64) / scale          (picture edge stays 64 px from x=0)
 *   past the left edge   by at most (right - 64 - W/2) / scale  (edge stays 64 px left of the column)
 *   past the top edge    by at most (bottom - 64 - H/2) / scale (edge stays 64 px above the sheet)
 *   past the bottom edge by at most (H/2 - top - 64) / scale    (edge stays 64 px below the top bar)
 * Where the chrome covers the viewport centre, a figure is negative: the centre must then stay
 * INSIDE the picture by that much, so the picture edge keeps its 64 px in the free area instead of
 * the viewport centre sitting under the chrome edge (#249). Each side is floored at minus half the
 * picture, so the centre (0, 0), where Fit puts it, is always allowed and the camera can come
 * back. Without chrome the free area is the viewport and all four reduce to half the viewport
 * minus 64 px.
 */
export function centreBoundsAtScale(
  widthM: number,
  heightM: number,
  scale: number,
  ctx?: ClampContext,
): CentreBounds {
  let right = 0;
  let left = 0;
  let up = 0;
  let down = 0;
  if (ctx?.draftOpen && scale > 0) {
    const { vp } = ctx;
    const f = ctx.free ?? {};
    const keep = DRAFT_KEEP_VISIBLE_PX;
    right = (vp.width / 2 - keep) / scale;
    left = ((f.right ?? vp.width) - keep - vp.width / 2) / scale;
    up = ((f.bottom ?? vp.height) - keep - vp.height / 2) / scale;
    down = (vp.height / 2 - (f.top ?? 0) - keep) / scale;
  }
  return {
    minX: -widthM / 2 - Math.max(-widthM / 2, left),
    maxX: widthM / 2 + Math.max(-widthM / 2, right),
    minY: -heightM / 2 - Math.max(-heightM / 2, down),
    maxY: heightM / 2 + Math.max(-heightM / 2, up),
  };
}

export function centreBounds(spec: ImageFrameSpec, zoom: number, ctx?: ClampContext): CentreBounds {
  const { widthM, heightM } = frameExtentM(spec);
  return centreBoundsAtScale(widthM, heightM, scaleForZoom(zoom), ctx);
}

export function clampCenter(
  cx: number,
  cy: number,
  spec: ImageFrameSpec,
  zoom = 0,
  ctx?: ClampContext,
): LocalPoint {
  const b = centreBounds(spec, zoom, ctx);
  return [clamp(cx, b.minX, b.maxX), clamp(cy, b.minY, b.maxY)];
}

/** State with zoom clamped to the limits and the centre clamped to the image. */
export function normalise(
  state: ImageCameraState,
  spec: ImageFrameSpec,
  limits: ZoomLimits,
  ctx?: ClampContext,
): ImageCameraState {
  const zoom = clamp(state.zoom, limits.min, limits.max);
  const [cx, cy] = clampCenter(state.cx, state.cy, spec, zoom, ctx);
  return { cx, cy, zoom };
}

export function localToScreen(
  state: ImageCameraState,
  vp: ViewportSize,
  [x, y]: LocalPoint,
): { x: number; y: number } {
  const s = scaleForZoom(state.zoom);
  return { x: vp.width / 2 + s * (x - state.cx), y: vp.height / 2 - s * (y - state.cy) };
}

export function screenToLocal(
  state: ImageCameraState,
  vp: ViewportSize,
  px: number,
  py: number,
): LocalPoint {
  const s = scaleForZoom(state.zoom);
  return [state.cx + (px - vp.width / 2) / s, state.cy - (py - vp.height / 2) / s];
}

/**
 * State at `zoom` (clamped) in which local point `local` sits under screen
 * point `at`. One primitive for pan (zoom unchanged), wheel / double-tap zoom
 * (anchor stays put) and pinch.
 */
export function placeAt(
  spec: ImageFrameSpec,
  limits: ZoomLimits,
  vp: ViewportSize,
  zoom: number,
  local: LocalPoint,
  at: { x: number; y: number },
  free?: ClampContext["free"],
  draftOpen = false,
): ImageCameraState {
  const z = clamp(zoom, limits.min, limits.max);
  const s = scaleForZoom(z);
  return normalise(
    {
      cx: local[0] - (at.x - vp.width / 2) / s,
      cy: local[1] + (at.y - vp.height / 2) / s,
      zoom: z,
    },
    spec,
    limits,
    { vp, draftOpen, free },
  );
}

/** Shifts the view by `dx,dy` SCREEN px (content follows a finger: pass the finger delta). */
export function dragState(
  state: ImageCameraState,
  spec: ImageFrameSpec,
  limits: ZoomLimits,
  dx: number,
  dy: number,
  ctx?: ClampContext,
): ImageCameraState {
  const s = scaleForZoom(state.zoom);
  return normalise({ ...state, cx: state.cx - dx / s, cy: state.cy + dy / s }, spec, limits, ctx);
}

export interface Pt {
  x: number;
  y: number;
}

/**
 * Two-finger gesture: the local point that was under the previous midpoint is
 * moved to the new midpoint, and zoom changes by log2 of the finger spread
 * ratio (spread doubling = one zoom level, since scale is 2^zoom).
 */
export function pinchState(
  state: ImageCameraState,
  spec: ImageFrameSpec,
  limits: ZoomLimits,
  vp: ViewportSize,
  prev: readonly [Pt, Pt],
  next: readonly [Pt, Pt],
  free?: ClampContext["free"],
  draftOpen = false,
): ImageCameraState {
  const d0 = Math.hypot(prev[0].x - prev[1].x, prev[0].y - prev[1].y);
  const d1 = Math.hypot(next[0].x - next[1].x, next[0].y - next[1].y);
  const mid = (p: readonly [Pt, Pt]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
  const ratio = d0 > 0 && d1 > 0 ? d1 / d0 : 1;
  const m0 = mid(prev);
  const local = screenToLocal(state, vp, m0.x, m0.y);
  return placeAt(
    spec,
    limits,
    vp,
    state.zoom + Math.log2(ratio),
    local,
    mid(next),
    free,
    draftOpen,
  );
}

export interface ImageMatrix {
  /** Screen px per image px (`s * mpp`). */
  scale: number;
  /** Screen position of the image's top-left corner. */
  tx: number;
  ty: number;
}

/** Where the `<img>` (natural size, transform-origin 0 0) goes: pixel (u,v) -> `scale*u + tx`, `scale*v + ty`. */
export function imageMatrix(
  state: ImageCameraState,
  spec: ImageFrameSpec,
  vp: ViewportSize,
): ImageMatrix {
  const s = scaleForZoom(state.zoom);
  const { widthM, heightM } = frameExtentM(spec);
  return {
    scale: s * spec.mpp,
    tx: vp.width / 2 - s * (widthM / 2 + state.cx),
    ty: vp.height / 2 + s * (state.cy - heightM / 2),
  };
}

const num = (n: number) => String(Math.round(n * 1e6) / 1e6 + 0);
export const imageMatrixCss = (m: ImageMatrix) =>
  `matrix(${num(m.scale)}, 0, 0, ${num(m.scale)}, ${num(m.tx)}, ${num(m.ty)})`;

/* --------------------------------- camera --------------------------------- */

export interface ImageCamera extends PlanCamera {
  readonly minZoom: number;
  readonly maxZoom: number;
  /** Zoom a running animation is heading to (else the current zoom); +/- steps compound from it. */
  getTargetZoom(): number | undefined;
  readonly spec: ImageFrameSpec;
  /**
   * Counts every call that moves the view on purpose (drag, pinch, wheel, +/-, fit, pan, zoom).
   * A viewport resize is not counted. Lets a layer that moved the camera itself tell whether
   * the user has moved it since.
   */
  getInteractionCount(): number;
  /** A draw draft is open: the centre may leave the picture (see {@link centreBounds}). Closing re-clamps. */
  setDraftOpen(open: boolean, free?: FreeArea | null): void;
  /** False until the first {@link ImageCamera.setViewport}; there is nothing to draw before. */
  isReady(): boolean;
  getViewport(): ViewportSize;
  getState(): ImageCameraState;
  /** What to hand `objectTransform` (heading 0, the synthetic origin is its `origin`). */
  objectCamera(): ObjectCamera | undefined;
  getMatrix(): ImageMatrix | undefined;
  /** First call fits the image; later calls keep the view and re-clamp it. Bad sizes are ignored. */
  setViewport(width: number, height: number): void;
  fit(animate?: boolean): void;
  /** Direct manipulation (cancels any animation). */
  dragBy(dx: number, dy: number): void;
  pinch(prev: readonly [Pt, Pt], next: readonly [Pt, Pt]): void;
  /** Zooms by `delta` levels keeping the screen point `at` fixed. */
  zoomAround(delta: number, at: Pt, animate?: boolean): void;
  /** Moves the VIEW by screen px (keyboard: ArrowRight = positive dx). */
  nudgeView(dx: number, dy: number): void;
  /** A tap on the background at a screen point; notifies `onClick` listeners. */
  tap(at: Pt): void;
  dispose(): void;
}

export interface ImageCameraOptions {
  spec: ImageFrameSpec;
  /** True when the user asked for reduced motion; read at every animation. */
  reducedMotion?: () => boolean;
  /** rAF-like scheduler; defaults to `requestAnimationFrame` when present, else no animation. */
  schedule?: (cb: (now: number) => void) => number;
  cancel?: (id: number) => void;
}

const allFinite = (...n: number[]) => n.every(Number.isFinite);

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export function createImageCamera(opts: ImageCameraOptions): ImageCamera {
  const { spec } = opts;
  const moveSubs = new Set<() => void>();
  const clickSubs = new Set<(p: PlanLatLng) => void>();
  let vp: ViewportSize = { width: 0, height: 0 };
  let ready = false;
  let limits: ZoomLimits = { min: 0, max: 0, fit: 0 };
  let state: ImageCameraState = { cx: 0, cy: 0, zoom: 0 };
  let frame: number | null = null;
  let interactions = 0;
  let draftOpen = false;
  let free: FreeArea | null = null;
  /** Where a running animation is heading; null when idle. */
  let pending: ImageCameraState | null = null;

  const schedule =
    opts.schedule ??
    (typeof requestAnimationFrame === "function" ? (cb) => requestAnimationFrame(cb) : undefined);
  const cancel =
    opts.cancel ??
    (typeof cancelAnimationFrame === "function" ? (id) => cancelAnimationFrame(id) : undefined);

  const ctx = (): ClampContext => ({ vp, draftOpen, free });
  const emit = () => moveSubs.forEach((cb) => cb());
  const stop = () => {
    if (frame !== null) cancel?.(frame);
    frame = null;
    pending = null;
  };
  const set = (next: ImageCameraState) => {
    state = next;
    emit();
  };

  function goTo(target: ImageCameraState, animate: boolean) {
    stop();
    const to = normalise(target, spec, limits, ctx());
    if (
      !animate ||
      !schedule ||
      opts.reducedMotion?.() ||
      (to.zoom === state.zoom && to.cx === state.cx && to.cy === state.cy)
    ) {
      set(to);
      return;
    }
    const from = state;
    pending = to;
    let t0: number | null = null;
    const step = (now: number) => {
      t0 ??= now;
      const k = clamp((now - t0) / ANIMATION_MS, 0, 1);
      const e = easeOutCubic(k);
      if (k >= 1) {
        frame = null;
        pending = null;
        set(to);
        return;
      }
      state = {
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
      };
      emit();
      frame = schedule(step);
    };
    frame = schedule(step);
  }

  const camera: ImageCamera = {
    spec,
    get minZoom() {
      return limits.min;
    },
    get maxZoom() {
      return limits.max;
    },
    isReady: () => ready,
    getInteractionCount: () => interactions,
    setDraftOpen(open, area) {
      free = open ? (area ?? null) : null;
      if (open === draftOpen) return;
      draftOpen = open;
      // Closing: bring a view that sits outside the picture back, without counting it as the user's move.
      if (!open && ready) goTo(pending ?? state, true);
    },
    getViewport: () => vp,
    getState: () => state,
    getCenter() {
      if (!ready) return undefined;
      const [lng, lat] = toLngLat([state.cx, state.cy], IMAGE_GARDEN_ORIGIN);
      return { lat, lng };
    },
    getZoom: () => (ready ? state.zoom : undefined),
    getTargetZoom: () => (ready ? (pending ?? state).zoom : undefined),
    getHeading: () => (ready ? 0 : undefined),
    objectCamera: () => {
      const c = camera.getCenter();
      return c
        ? { center: c, zoom: state.zoom, heading: 0, width: vp.width, height: vp.height }
        : undefined;
    },
    getMatrix: () => (ready ? imageMatrix(state, spec, vp) : undefined),
    setViewport(width, height) {
      if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height))
        return;
      if (ready && width === vp.width && height === vp.height) return;
      vp = { width, height };
      limits = zoomLimits(spec, vp);
      if (!ready) {
        ready = true;
        set({ cx: 0, cy: 0, zoom: limits.fit });
        return;
      }
      stop();
      set(normalise(state, spec, limits, ctx()));
    },
    fit(animate = true) {
      if (!ready) return;
      interactions++;
      goTo({ cx: 0, cy: 0, zoom: limits.fit }, animate);
    },
    setZoom(zoom) {
      if (!ready || !Number.isFinite(zoom)) return;
      interactions++;
      goTo({ ...(pending ?? state), zoom }, true);
    },
    panTo(position) {
      if (!ready) return;
      const [x, y] = toLocal([position.lng, position.lat], IMAGE_GARDEN_ORIGIN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      interactions++;
      goTo({ ...(pending ?? state), cx: x, cy: y }, true);
    },
    dragBy(dx, dy) {
      if (!ready || !allFinite(dx, dy)) return;
      interactions++;
      stop();
      set(dragState(state, spec, limits, dx, dy, ctx()));
    },
    pinch(prev, next) {
      if (
        !ready ||
        !allFinite(
          prev[0].x,
          prev[0].y,
          prev[1].x,
          prev[1].y,
          next[0].x,
          next[0].y,
          next[1].x,
          next[1].y,
        )
      )
        return;
      interactions++;
      stop();
      set(pinchState(state, spec, limits, vp, prev, next, free, draftOpen));
    },
    zoomAround(delta, at, animate = false) {
      if (!ready || !allFinite(delta, at.x, at.y)) return;
      interactions++;
      const local = screenToLocal(state, vp, at.x, at.y);
      const target = placeAt(spec, limits, vp, state.zoom + delta, local, at, free, draftOpen);
      if (animate) goTo(target, true);
      else {
        stop();
        set(target);
      }
    },
    nudgeView(dx, dy) {
      if (!allFinite(dx, dy)) return;
      camera.dragBy(-dx, -dy);
    },
    tap(at) {
      if (!ready || !allFinite(at.x, at.y)) return;
      const [x, y] = screenToLocal(state, vp, at.x, at.y);
      const [lng, lat] = toLngLat([x, y], IMAGE_GARDEN_ORIGIN);
      clickSubs.forEach((cb) => cb({ lat, lng }));
    },
    onMove(cb) {
      moveSubs.add(cb);
      return () => moveSubs.delete(cb);
    },
    onClick(cb) {
      clickSubs.add(cb);
      return () => clickSubs.delete(cb);
    },
    dispose() {
      stop();
      moveSubs.clear();
      clickSubs.clear();
    },
  };
  return camera;
}
