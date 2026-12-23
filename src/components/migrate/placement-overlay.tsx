"use client";

import { MoveDiagonalIcon, RotateCwIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { project, unproject, type Camera, type Pt } from "@/lib/boundary/screen";
import { toLngLat, toLocal, type GeoOrigin, type LngLat, type LocalPoint } from "@/lib/geo";
import {
  blockCorners,
  gridToLocal,
  type GridBed,
  type GridDims,
  type Placement,
} from "@/lib/v1-migration";
import {
  cellAfterDrag,
  moveOffset,
  nudgeOffset,
  rotationAfterDrag,
} from "@/lib/v1-placement-gestures";

/** How far the rotate handle floats outside the block's top edge. */
const ROTATE_HANDLE_GAP_PX = 40;
const HANDLE_PX = 44;

type Drag =
  | { kind: "move"; pointerId: number; down: Pt; start: Placement }
  | { kind: "rotate" | "scale"; pointerId: number; down: Pt; start: Placement; centre: Pt };

/**
 * The old V1 grid drawn on the map as ONE translucent block (R7.2): drag it to
 * move, the round handle to rotate, the corner handle to resize (cell size in
 * metres). The geometry comes from `lib/v1-migration`, the same functions the
 * server uses to convert the beds, so the preview is what gets stored.
 *
 * Like `BoundaryEditor` it holds no Maps code: the host passes the map's
 * centre and zoom (north-up, untilted) and places this over the map box.
 * Everything except the block and its handles is click-through so the map
 * keeps panning. The handles are pointer affordances only; the sheet beside
 * the map has the accessible equivalents (cell size field, rotation slider),
 * and the block itself also moves with the arrow keys.
 */
export function PlacementOverlay({
  camera,
  origin,
  ring,
  grid,
  beds,
  placement,
  onChange,
  label,
}: {
  camera: { center: { lat: number; lng: number }; zoom: number };
  origin: GeoOrigin;
  /** The new plot boundary (open ring), drawn as an outline for reference. */
  ring: readonly LngLat[];
  grid: GridDims;
  beds: readonly GridBed[];
  placement: Placement;
  onChange: (next: Placement) => void;
  /** Accessible name of the region; defaults to the map wording. */
  label?: string;
}) {
  const t = useTranslations("migrate");
  const hintId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const dragRef = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);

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

  const cam: Camera = useMemo(
    () => ({ center: camera.center, zoom: camera.zoom, width: size.width, height: size.height }),
    [camera.center, camera.zoom, size.width, size.height],
  );
  const toScreen = (p: LocalPoint): Pt => project(cam, toLngLat(p, origin));
  const toLocalPoint = (p: Pt): LocalPoint => toLocal(unproject(cam, p), origin);

  const corners = blockCorners(grid, placement).map(toScreen);
  const centre = toScreen([placement.offset.x, placement.offset.y]);
  const ringPts = ring.map((p) => project(cam, p));
  const bedPolys = beds.map((b) => {
    const w = Math.max(1, b.gridW);
    const h = Math.max(1, b.gridH);
    const cs: [number, number][] = [
      [b.gridX, b.gridY],
      [b.gridX + w, b.gridY],
      [b.gridX + w, b.gridY + h],
      [b.gridX, b.gridY + h],
    ];
    return cs.map(([gx, gy]) => toScreen(gridToLocal(gx, gy, grid, placement)));
  });

  // Rotate handle floats outward from the middle of the top edge.
  const topMid = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
  const outLen = Math.hypot(topMid.x - centre.x, topMid.y - centre.y) || 1;
  const rotateAt = {
    x: topMid.x + ((topMid.x - centre.x) / outLen) * ROTATE_HANDLE_GAP_PX,
    y: topMid.y + ((topMid.y - centre.y) / outLen) * ROTATE_HANDLE_GAP_PX,
  };
  const scaleAt = corners[2];

  const rel = (e: PointerEvent): Pt => {
    const r = rootRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  function begin(kind: Drag["kind"], e: PointerEvent<Element>) {
    if (dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const down = rel(e);
    dragRef.current =
      kind === "move"
        ? { kind, pointerId: e.pointerId, down, start: placement }
        : { kind, pointerId: e.pointerId, down, start: placement, centre };
    setDragging(true);
  }

  function move(e: PointerEvent<Element>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const now = rel(e);
    if (d.kind === "move") {
      onChange({
        ...d.start,
        offset: moveOffset(d.start, toLocalPoint(d.down), toLocalPoint(now)),
      });
    } else if (d.kind === "rotate") {
      onChange({
        ...d.start,
        rotationDeg: rotationAfterDrag(d.start.rotationDeg, d.centre, d.down, now),
      });
    } else {
      onChange({ ...d.start, cellM: cellAfterDrag(d.start.cellM, d.centre, d.down, now) });
    }
  }

  function end(e: PointerEvent<Element>, cancelled: boolean) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    // A cancelled gesture (palm rejection, system gesture) puts the block back.
    if (cancelled) onChange(d.start);
  }

  const handlers = {
    move: {
      onPointerDown: (e: PointerEvent<Element>) => begin("move", e),
      onPointerMove: (e: PointerEvent<Element>) => move(e),
      onPointerUp: (e: PointerEvent<Element>) => end(e, false),
      onPointerCancel: (e: PointerEvent<Element>) => end(e, true),
    },
    rotate: {
      onPointerDown: (e: PointerEvent<Element>) => begin("rotate", e),
      onPointerMove: (e: PointerEvent<Element>) => move(e),
      onPointerUp: (e: PointerEvent<Element>) => end(e, false),
      onPointerCancel: (e: PointerEvent<Element>) => end(e, true),
    },
    scale: {
      onPointerDown: (e: PointerEvent<Element>) => begin("scale", e),
      onPointerMove: (e: PointerEvent<Element>) => move(e),
      onPointerUp: (e: PointerEvent<Element>) => end(e, false),
      onPointerCancel: (e: PointerEvent<Element>) => end(e, true),
    },
  };

  const polygon = (pts: readonly Pt[]) => pts.map((p) => `${p.x},${p.y}`).join(" ");
  const ready = size.width > 0 && size.height > 0;

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={label ?? t("overlayLabel")}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {ready && (
        <>
          <svg className="absolute inset-0 size-full">
            <polygon
              points={polygon(ringPts)}
              className="fill-none stroke-harvest"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              aria-hidden
            />
            <polygon
              data-testid="old-plan-block"
              points={polygon(corners)}
              tabIndex={0}
              role="group"
              aria-label={t("blockLabel")}
              aria-describedby={hintId}
              className={`pointer-events-auto fill-primary/25 stroke-primary outline-none focus-visible:stroke-[4] ${
                dragging ? "cursor-grabbing" : "cursor-grab"
              }`}
              strokeWidth={2.5}
              style={{ touchAction: "none" }}
              onKeyDown={(e) => {
                const next = nudgeOffset(placement.offset, e.key, e.shiftKey);
                if (!next) return;
                e.preventDefault();
                onChange({ ...placement, offset: next });
              }}
              {...handlers.move}
            />
            {bedPolys.map((pts, i) => (
              <polygon
                key={i}
                points={polygon(pts)}
                className="pointer-events-none fill-primary/30 stroke-primary/70"
                strokeWidth={1}
                aria-hidden
              />
            ))}
            <line
              x1={topMid.x}
              y1={topMid.y}
              x2={rotateAt.x}
              y2={rotateAt.y}
              className="stroke-primary"
              strokeWidth={2}
              aria-hidden
            />
          </svg>

          <span id={hintId} className="sr-only">
            {t("blockHint")}
          </span>

          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            data-testid="rotate-handle"
            className="pointer-events-auto absolute flex items-center justify-center rounded-full border-2 border-primary bg-background text-primary shadow-md"
            style={{
              width: HANDLE_PX,
              height: HANDLE_PX,
              left: rotateAt.x - HANDLE_PX / 2,
              top: rotateAt.y - HANDLE_PX / 2,
              touchAction: "none",
            }}
            {...handlers.rotate}
          >
            <RotateCwIcon className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            data-testid="scale-handle"
            className="pointer-events-auto absolute flex items-center justify-center rounded-full border-2 border-primary bg-background text-primary shadow-md"
            style={{
              width: HANDLE_PX,
              height: HANDLE_PX,
              left: scaleAt.x - HANDLE_PX / 2,
              top: scaleAt.y - HANDLE_PX / 2,
              touchAction: "none",
            }}
            {...handlers.scale}
          >
            <MoveDiagonalIcon className="size-5" aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
