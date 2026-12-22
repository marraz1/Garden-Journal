"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { Maximize } from "lucide-react";
import { zoomBy } from "@/lib/maps/controls";
import {
  createImageCamera,
  localToScreen,
  screenToLocal,
  type ImageCamera,
  type Pt,
} from "@/lib/plan/image-camera";
import type { LocalPoint } from "@/lib/geo";
import {
  DOUBLE_TAP_MS,
  exceedsSlop,
  isDoubleTap,
  keyCommand,
  wheelZoomDelta,
  type TapRecord,
} from "@/lib/plan/image-gestures";
import { cn } from "@/lib/utils";
import { ImageBackground } from "./image-background";
import { mapControlButtonClass, PlanMapControls } from "./plan-map-controls";

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Capture can throw NotFoundError if the pointer already ended; a missed capture only loses edge-drag tracking. */
function capture(el: HTMLElement, id: number, on: boolean) {
  try {
    if (on) el.setPointerCapture?.(id);
    else el.releasePointerCapture?.(id);
  } catch {
    /* pointer is gone */
  }
}

export interface ImageViewportProps {
  /** The `normalizeBackgroundUrl` result; null (it did not normalise) shows the failure state. */
  src: string | null;
  widthPx: number;
  heightPx: number;
  /** Metres per image pixel. */
  mpp: number;
  /** Veil strength 0..100; undefined = theme default. */
  veil?: number;
  /** Hides the image and veil but keeps the camera, so pan, zoom and objects carry on. */
  backgroundHidden?: boolean;
  /**
   * Double-tap zoom, and with it the ~300 ms wait that tells a tap from a
   * double-tap. Turn it OFF while the plan is placing (quick mark, draw): taps
   * then arrive at once, and two quick taps are two taps, never a zoom.
   */
  doubleTapZoom?: boolean;
  /** Hands the camera to the plan layers (object layer, shell). Called with null on unmount. */
  onCamera?: (camera: ImageCamera | null) => void;
  /** Rendered above the veil, e.g. the object layer. May be a function of the camera. */
  children?: ReactNode | ((camera: ImageCamera) => ReactNode);
  /** Render the built-in +/-/fit buttons (default true). */
  showControls?: boolean;
  className?: string;
}

interface Active {
  pos: Pt;
  start: Pt;
}

/**
 * Pan/zoom surface for an uploaded image plan (IMG-03). Owns an
 * {@link ImageCamera}; it never imports Google Maps. Gestures: one-pointer
 * drag, two-pointer pinch, wheel, double-tap, keyboard (when the surface
 * itself has focus). `touch-action: none` hands every touch to us.
 */
export function ImageViewport({
  src,
  widthPx,
  heightPx,
  mpp,
  veil,
  backgroundHidden = false,
  doubleTapZoom = true,
  onCamera,
  children,
  showControls = true,
  className,
}: ImageViewportProps) {
  const t = useTranslations("planShell");
  const hintId = useId();
  const surface = useRef<HTMLDivElement>(null);
  const camera = useMemo(
    () =>
      createImageCamera({
        spec: { size: { widthPx, heightPx }, mpp },
        reducedMotion: prefersReducedMotion,
      }),
    [widthPx, heightPx, mpp],
  );

  useEffect(() => () => camera.dispose(), [camera]);

  useEffect(() => {
    onCamera?.(camera);
    return () => onCamera?.(null);
  }, [camera, onCamera]);

  // Fit on load: the first measured size fits the image; resizes keep the view.
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      camera.setViewport(r.width, r.height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [camera]);

  const lastTap = useRef<TapRecord | null>(null);
  /**
   * With double-tap zoom on, a tap is reported only after the double-tap window
   * passes without a second one, so double-tapping to zoom never also places,
   * selects or draws (Google Maps does the same on touch: ~300 ms). At most one
   * tap waits; it is remembered in LOCAL METRES, so it is reported at the spot
   * that was tapped even if the camera has moved since (wheel, +/-, fit).
   * Every tap that is not half of a double-tap is delivered, in order.
   */
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; at: LocalPoint } | null>(null);
  const deliverPending = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    lastTap.current = null;
    const at = localToScreen(camera.getState(), camera.getViewport(), p.at);
    camera.tap(at);
  }, [camera]);
  // Placing starts: nothing may still be waiting.
  useEffect(() => {
    if (!doubleTapZoom) deliverPending();
  }, [doubleTapZoom, deliverPending]);
  // Unmount DROPS a waiting tap: the layers that would receive it are going away too.
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      lastTap.current = null;
    },
    [camera],
  );

  // Wheel must be non-passive to stop the page scrolling under the plan.
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      deliverPending();
      const r = el.getBoundingClientRect();
      camera.zoomAround(wheelZoomDelta(e.deltaY, e.deltaMode, e.ctrlKey), {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [camera, deliverPending]);

  const pointers = useRef(new Map<number, Active>());
  const gesture = useRef({ moved: false, multi: false });
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = surface.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = local(e);
    if (pointers.current.size === 0) gesture.current = { moved: false, multi: false };
    pointers.current.set(e.pointerId, { pos: p, start: p });
    if (pointers.current.size > 1) gesture.current.multi = true;
    capture(e.currentTarget, e.pointerId, true);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const a = pointers.current.get(e.pointerId);
    if (!a) return;
    const next = local(e);
    if (pointers.current.size >= 2) {
      const [first, second] = [...pointers.current.entries()];
      const prev: [Pt, Pt] = [first[1].pos, second[1].pos];
      a.pos = next;
      camera.pinch(prev, [first[1].pos, second[1].pos]);
      gesture.current.moved = true;
      deliverPending();
      return;
    }
    if (!gesture.current.moved) {
      if (!exceedsSlop(next.x - a.start.x, next.y - a.start.y)) return;
      gesture.current.moved = true;
      deliverPending();
      a.pos = a.start; // include the slop distance so the first drag step does not jump
    }
    camera.dragBy(next.x - a.pos.x, next.y - a.pos.y);
    a.pos = next;
  }

  function endPointer(e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const a = pointers.current.get(e.pointerId);
    if (!a) return;
    pointers.current.delete(e.pointerId);
    capture(e.currentTarget, e.pointerId, false);
    // A finger left a pinch: the other one must not jump or count as a tap.
    pointers.current.forEach((o) => (o.pos = o.start = { ...o.pos }));
    const g = gesture.current;
    if (cancelled || g.moved || g.multi || pointers.current.size > 0) return;
    const at = local(e);
    if (!doubleTapZoom) {
      deliverPending();
      camera.tap(at);
      return;
    }
    const tap: TapRecord = { t: e.timeStamp, x: at.x, y: at.y };
    if (pending.current && isDoubleTap(lastTap.current, tap)) {
      // The one tap that is consumed: the pair is a zoom, not two taps.
      clearTimeout(pending.current.timer);
      pending.current = null;
      lastTap.current = null;
      camera.zoomAround(1, at, true);
      return;
    }
    deliverPending(); // an earlier tap that is not part of this one goes out first
    lastTap.current = tap;
    pending.current = {
      at: screenToLocal(camera.getState(), camera.getViewport(), at.x, at.y),
      timer: setTimeout(deliverPending, DOUBLE_TAP_MS),
    };
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // Focusable children (objects, handles) own their keys.
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const cmd = keyCommand(e.key, e.shiftKey);
    if (!cmd) return;
    e.preventDefault();
    deliverPending();
    if (cmd.type === "pan") camera.nudgeView(cmd.dx, cmd.dy);
    else if (cmd.type === "zoom") zoomBy(camera, cmd.delta);
    else camera.fit();
  }

  return (
    <div className={cn("relative isolate size-full overflow-hidden", className)}>
      <div
        ref={surface}
        role="group"
        tabIndex={0}
        aria-label={t("imageViewport")}
        aria-describedby={hintId}
        data-testid="image-viewport"
        className="absolute inset-0 touch-none overflow-hidden outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:ring-inset"
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, false)}
        onPointerCancel={(e) => endPointer(e, true)}
        onLostPointerCapture={(e) => {
          // lostpointercapture bubbles: a child losing its implicit touch capture
          // must not cancel the surface's own gesture.
          if (e.target === e.currentTarget) endPointer(e, true);
        }}
        onKeyDown={onKeyDown}
      >
        <ImageBackground camera={camera} src={src} veil={veil} hidden={backgroundHidden} />
        <div className="pointer-events-none absolute inset-0 z-[2]">
          {typeof children === "function" ? children(camera) : children}
        </div>
      </div>
      <span id={hintId} className="sr-only">
        {t("imageViewportHint")}
      </span>
      {showControls && (
        <PlanMapControls
          map={camera}
          showLocate={false}
          className="absolute right-3 bottom-3 z-[3]"
        >
          <button
            type="button"
            className={mapControlButtonClass}
            aria-label={t("imageFit")}
            onClick={() => camera.fit()}
          >
            <Maximize className="size-5" aria-hidden />
          </button>
        </PlanMapControls>
      )}
    </div>
  );
}
