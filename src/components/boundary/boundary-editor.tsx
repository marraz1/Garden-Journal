"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { LngLat } from "@/lib/geo";
import {
  clampToMap,
  defaultRectangle,
  edgeMidpoints,
  exceedsSlop,
  HANDLE_SIZE_PX,
  hitTest,
  insertCorner,
  KEY_STEP_BIG_PX,
  KEY_STEP_PX,
  LONG_PRESS_MS,
  LOUPE_SIZE_PX,
  loupePosition,
  loupeZoom,
  midpointVisible,
  moveCorner,
  nudgeCorner,
  project,
  projectRing,
  removeCorner,
  unproject,
  type Camera,
  type Pt,
  type Viewport,
} from "@/lib/boundary/screen";
import { cn } from "@/lib/utils";

export interface LoupeRenderProps {
  /** Point under the finger. */
  center: { lat: number; lng: number };
  /** Already magnified (a few levels above the map). */
  zoom: number;
  size: number;
}

export interface BoundaryEditorProps {
  /**
   * The boundary as an open ring (no repeated closing point), or `null` to
   * have the editor seed the default rectangle (R1.2) once it has a size.
   * Controlled: every edit calls `onChange` with a new array.
   */
  ring: LngLat[] | null;
  onChange: (ring: LngLat[]) => void;
  /** Centre and zoom of the north-up, untilted map underneath. The box size is measured here. */
  camera: { center: { lat: number; lng: number }; zoom: number };
  /** Magnified view drawn in the loupe while a corner is dragged (R1.3). Omit for no loupe. */
  renderLoupe?: (props: LoupeRenderProps) => ReactNode;
  /** Colours the outline as invalid (self-intersecting). */
  tone?: "default" | "invalid";
  /** Corner cap: at this many corners the "+" handles disappear and adding is refused. */
  maxCorners?: number;
  className?: string;
}

interface Drag {
  kind: "corner" | "mid";
  index: number;
  pointerId: number;
  /** Where the pointer went down, in box pixels. */
  down: Pt;
  /** Pointer minus handle centre at pointer down, so the handle does not jump under the finger. */
  grab: Pt;
  startRing: LngLat[];
  /** Element holding pointer capture, released when the gesture ends. */
  target: Element | null;
  moved: boolean;
  longPress: ReturnType<typeof setTimeout> | null;
}

/**
 * Overlay that edits a polygon on top of a map (R1.2, R1.3). It holds no Maps
 * code: the host passes the map's centre and zoom, places this over the map
 * box, and supplies the loupe content. Reusable for the new-garden wizard,
 * Settings "Edit boundary" and V1 migration.
 *
 * Input: pointer events with pointer capture (touch and mouse alike),
 * `touch-action: none` on the handles so the page never scrolls while a
 * corner is dragged, and cancel handling (a cancelled drag restores the
 * corner). Everything outside the handles stays click-through so the map
 * underneath keeps panning.
 */
export function BoundaryEditor({
  ring,
  onChange,
  camera,
  renderLoupe,
  tone = "default",
  maxCorners = Number.POSITIVE_INFINITY,
  className,
}: BoundaryEditorProps) {
  const t = useTranslations("boundaryEditor");
  const hintId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0 });
  const [dragging, setDragging] = useState<{ index: number; at: Pt } | null>(null);
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const [loupeMounted, setLoupeMounted] = useState(false);
  const [message, setMessage] = useState<{ text: string; alert: boolean } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const focusAfterRender = useRef<number | null>(null);
  const cornerRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const cam: Camera = useMemo(
    () => ({ center: camera.center, zoom: camera.zoom, width: size.width, height: size.height }),
    [camera.center, camera.zoom, size.width, size.height],
  );

  // Latest values for event handlers that outlive a render (timers, captures).
  const live = useRef({ ring, cam, onChange });
  useEffect(() => {
    live.current = { ring, cam, onChange };
  });

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((prev) =>
        prev.width === r.width && prev.height === r.height
          ? prev
          : { width: r.width, height: r.height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Seed the default rectangle once, at the screen centre.
  const seeded = ring !== null;
  useEffect(() => {
    if (seeded || size.width <= 0 || size.height <= 0) return;
    onChange(defaultRectangle(cam));
  }, [seeded, size.width, size.height, cam, onChange]);

  // Keyboard add/remove re-renders the handles; focus lands on the right one after.
  useEffect(() => {
    if (focusAfterRender.current === null) return;
    cornerRefs.current[focusAfterRender.current]?.focus();
    focusAfterRender.current = null;
  });

  // A pending long press must not fire (and call onChange) after unmount.
  useEffect(
    () => () => {
      const d = dragRef.current;
      if (d?.longPress) clearTimeout(d.longPress);
      dragRef.current = null;
    },
    [],
  );

  // Clear the status line after a while so it does not linger over the map.
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(id);
  }, [message]);

  const pts = useMemo(() => (ring ? projectRing(cam, ring) : []), [ring, cam]);
  const mids = useMemo(() => edgeMidpoints(pts), [pts]);

  const rel = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const r = rootRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  }, []);

  const refuseRemoval = useCallback(() => {
    setMessage({ text: t("minCorners"), alert: true });
  }, [t]);

  function endDrag(opts: { revert?: boolean } = {}) {
    const d = dragRef.current;
    if (!d) return;
    if (d.longPress) clearTimeout(d.longPress);
    dragRef.current = null;
    setDragging(null);
    try {
      d.target?.releasePointerCapture?.(d.pointerId);
    } catch {
      // Already released, or the element is gone.
    }
    if (opts.revert && d.kind === "corner" && d.moved) live.current.onChange(d.startRing);
  }

  function removeAt(index: number, viaKeyboard: boolean) {
    const { ring: cur, onChange: change } = live.current;
    if (!cur) return;
    const res = removeCorner(cur, index);
    if (!res.ok) {
      refuseRemoval();
      return;
    }
    change(res.ring);
    setMessage({ text: t("cornerRemoved", { count: res.ring.length }), alert: false });
    if (viaKeyboard) focusAfterRender.current = Math.min(index, res.ring.length - 1);
  }

  function addAfter(index: number, viaKeyboard: boolean) {
    const { ring: cur, cam: c, onChange: change } = live.current;
    if (!cur) return;
    if (cur.length >= maxCorners) {
      setMessage({ text: t("maxCorners", { max: maxCorners }), alert: true });
      return;
    }
    const a = project(c, cur[index]);
    const b = project(c, cur[(index + 1) % cur.length]);
    const point = unproject(c, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const next = insertCorner(cur, index, point);
    change(next);
    setMessage({ text: t("cornerAdded", { count: next.length }), alert: false });
    if (viaKeyboard) focusAfterRender.current = index + 1;
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!ring) return;
    // Only the corner and "+" handles start gestures (not the remove control).
    if (!(e.target as Element).closest?.("[data-handle]")) return;
    // Mouse: primary button only. Touch/pen: always primary contact.
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!e.isPrimary) return;
    // A new primary press means any earlier gesture is over (its pointerup may
    // never have reached us, e.g. when the capture target was removed).
    if (dragRef.current) endDrag();
    const down = rel(e);
    const hit = hitTest(pts, down);
    if (!hit) return;
    e.preventDefault();
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // Capture can fail if the pointer is already gone; the move/up still reach us via bubbling.
    }
    const handle = hit.kind === "corner" ? pts[hit.index] : mids[hit.index];
    const drag: Drag = {
      kind: hit.kind,
      index: hit.index,
      pointerId: e.pointerId,
      down,
      grab: { x: down.x - handle.x, y: down.y - handle.y },
      startRing: ring,
      target: e.target as Element,
      moved: false,
      longPress: null,
    };
    if (hit.kind === "corner") {
      drag.longPress = setTimeout(() => {
        const d = dragRef.current;
        if (!d || d !== drag || d.moved) return;
        removeAt(d.index, false);
        // The gesture is finished; do not wait for a pointerup that may never arrive.
        endDrag();
      }, LONG_PRESS_MS);
    }
    dragRef.current = drag;
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = rel(e);
    if (!d.moved) {
      if (!exceedsSlop(d.down, p)) return;
      d.moved = true;
      if (d.longPress) {
        clearTimeout(d.longPress);
        d.longPress = null;
      }
    }
    if (d.kind !== "corner") return;
    e.preventDefault();
    const { cam: c, onChange: change } = live.current;
    const target = clampToMap(c, { x: p.x - d.grab.x, y: p.y - d.grab.y });
    change(moveCorner(d.startRing, d.index, unproject(c, target)));
    setLoupeMounted(true);
    setDragging({ index: d.index, at: target });
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const tap = d.kind === "mid" && !d.moved;
    const index = d.index;
    releaseCapture(e);
    endDrag();
    if (tap) addAfter(index, false);
  }

  function onPointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    releaseCapture(e);
    endDrag({ revert: true });
  }

  function onLostCapture(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (d && d.pointerId === e.pointerId) endDrag();
  }

  function releaseCapture(e: ReactPointerEvent<HTMLDivElement>) {
    try {
      (e.target as Element).releasePointerCapture?.(e.pointerId);
    } catch {
      // Already released.
    }
  }

  function onCornerKey(e: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    if (!ring) return;
    const step = e.shiftKey ? KEY_STEP_BIG_PX : KEY_STEP_PX;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = move[e.key];
    if (delta) {
      e.preventDefault();
      onChange(nudgeCorner(ring, index, delta[0], delta[1], cam));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removeAt(index, true);
    }
  }

  /**
   * Activation without a pointer gesture: keyboard Enter/Space, screen-reader
   * double-tap and voice control all arrive as a click with `detail === 0`.
   * Real pointer taps (detail >= 1) were already handled on pointer up.
   */
  function onMidClick(e: ReactMouseEvent<HTMLButtonElement>, index: number) {
    if (e.detail !== 0) return;
    addAfter(index, true);
  }

  function onGroupBlur(e: ReactFocusEvent<HTMLElement>, index: number) {
    const next = e.relatedTarget as Element | null;
    if (next?.closest?.(`[data-corner-group="${index}"]`)) return;
    setActiveCorner((cur) => (cur === index ? null : cur));
  }

  const loupeAt = dragging ? loupePosition(dragging.at, size) : null;
  const loupeCenter =
    dragging && size.width > 0
      ? (() => {
          const [lng, lat] = unproject(cam, dragging.at);
          return { lat, lng };
        })()
      : null;
  const polygon = pts.map((p) => `${p.x},${p.y}`).join(" ");
  const stroke = tone === "invalid" ? "stroke-destructive" : "stroke-primary";
  const fill = tone === "invalid" ? "fill-destructive/20" : "fill-primary/20";

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={t("regionLabel")}
      className={cn("pointer-events-none absolute inset-0 touch-none select-none", className)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostCapture}
      onContextMenu={(e) => e.preventDefault()}
    >
      <p id={hintId} className="sr-only">
        {t("cornerHint")}
      </p>

      {ring && size.width > 0 && (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
            {/* White under-stroke keeps the outline readable on dark and light imagery. */}
            <polygon
              points={polygon}
              fill="none"
              stroke="white"
              strokeWidth={6}
              strokeLinejoin="round"
            />
            <polygon
              points={polygon}
              strokeWidth={3}
              strokeLinejoin="round"
              className={cn(stroke, fill)}
            />
          </svg>

          {pts.map((p, i) => (
            <Fragment key={i}>
              <button
                ref={(el) => {
                  cornerRefs.current[i] = el;
                }}
                type="button"
                data-handle="corner"
                data-corner-group={i}
                aria-label={t("cornerLabel", { n: i + 1, total: pts.length })}
                aria-describedby={hintId}
                onKeyDown={(e) => onCornerKey(e, i)}
                onFocus={() => setActiveCorner(i)}
                onBlur={(e) => onGroupBlur(e, i)}
                className="pointer-events-auto absolute flex cursor-grab touch-none items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring active:cursor-grabbing"
                style={{
                  left: p.x - HANDLE_SIZE_PX / 2,
                  top: p.y - HANDLE_SIZE_PX / 2,
                  width: HANDLE_SIZE_PX,
                  height: HANDLE_SIZE_PX,
                }}
              >
                <span
                  className={cn(
                    "size-5 rounded-full border-[3px] border-white shadow-md",
                    tone === "invalid" ? "bg-destructive" : "bg-primary",
                    dragging?.index === i && "scale-125",
                  )}
                />
              </button>

              {/* Assistive-tech route to removal (long press is not reachable by it).
                  Hidden until its corner is focused, but always in the tab/reading order. */}
              <button
                type="button"
                data-corner-group={i}
                aria-label={t("removeCornerLabel", { n: i + 1 })}
                onFocus={() => setActiveCorner(i)}
                onBlur={(e) => onGroupBlur(e, i)}
                onClick={() => removeAt(i, true)}
                className={cn(
                  "pointer-events-auto touch-none outline-none",
                  activeCorner === i
                    ? "absolute flex items-center justify-center rounded-full focus-visible:ring-4 focus-visible:ring-ring"
                    : "sr-only",
                )}
                style={
                  activeCorner === i
                    ? {
                        left: Math.min(Math.max(p.x + 14, 0), size.width - HANDLE_SIZE_PX),
                        top: Math.max(p.y - HANDLE_SIZE_PX - 6, 0),
                        width: HANDLE_SIZE_PX,
                        height: HANDLE_SIZE_PX,
                      }
                    : undefined
                }
              >
                <span className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-card text-foreground shadow-md">
                  <MinusIcon className="size-4" aria-hidden />
                </span>
              </button>

              {pts.length < maxCorners && midpointVisible(pts, i) && (
                <button
                  type="button"
                  data-handle="mid"
                  aria-label={t("addCornerLabel", { from: i + 1, to: ((i + 1) % pts.length) + 1 })}
                  onClick={(e) => onMidClick(e, i)}
                  // Pointer taps are handled by the root (hit-testing); keyboard and
                  // assistive activation arrive as a click with detail 0.
                  className="pointer-events-auto absolute flex touch-none items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring"
                  style={{
                    left: mids[i].x - HANDLE_SIZE_PX / 2,
                    top: mids[i].y - HANDLE_SIZE_PX / 2,
                    width: HANDLE_SIZE_PX,
                    height: HANDLE_SIZE_PX,
                  }}
                >
                  <span className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-card text-foreground shadow-md">
                    <PlusIcon className="size-4" aria-hidden />
                  </span>
                </button>
              )}
            </Fragment>
          ))}
        </>
      )}

      {renderLoupe && loupeMounted && (
        <div
          aria-hidden
          data-testid="boundary-loupe"
          data-active={dragging ? "true" : "false"}
          // Stays mounted after the first drag (hidden) so the magnifier map is
          // not re-created, and billed, on every drag.
          className={cn(
            "pointer-events-none absolute overflow-hidden rounded-full border-4 border-white bg-muted shadow-xl",
            !dragging && "invisible",
          )}
          style={{
            width: LOUPE_SIZE_PX,
            height: LOUPE_SIZE_PX,
            left: (loupeAt?.x ?? 0) - LOUPE_SIZE_PX / 2,
            top: (loupeAt?.y ?? 0) - LOUPE_SIZE_PX / 2,
          }}
        >
          {renderLoupe({
            center: loupeCenter ?? camera.center,
            zoom: loupeZoom(camera.zoom),
            size: LOUPE_SIZE_PX,
          })}
          <span className="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/60" />
        </div>
      )}

      {/* Two stable live regions: toggling role/aria-live on one node is unreliable in screen readers. */}
      {(["status", "alert"] as const).map((kind) => {
        const text = message && message.alert === (kind === "alert") ? message.text : "";
        return (
          <div
            key={kind}
            role={kind}
            className={cn(
              text
                ? "absolute inset-x-3 top-3 mx-auto w-fit max-w-full rounded-2xl border border-border/70 glass px-4 py-2 text-base font-medium"
                : "sr-only",
            )}
          >
            {text}
          </div>
        );
      })}
    </div>
  );
}
