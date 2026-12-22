"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import type {
  ComponentProps,
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { Maximize2, Move } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  labelAnchor,
  pointRadius,
  type ObjectTransform,
  type PlanObject,
} from "@/lib/plan/object-layer";
import {
  NUDGE_BIG_M,
  NUDGE_M,
  adjustSize,
  arrowDirection,
  editCapabilities,
  polygonHandle,
  rectCorner,
  resizePointRadius,
  resizePolygonByHandle,
  resizeRectCorner,
  screenDeltaToLocal,
  translateGeometry,
  withRadius,
} from "@/lib/plan/object-gestures";
import type { Geometry } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { LayerAnchor } from "./plan-object-layer";

/** Touch target of every handle (CLAUDE.md design rule). */
const HANDLE_PX = 44;
/** Where a point's resize handle sits at least this far (px) from its centre. */
const POINT_HANDLE_MIN_PX = 34;
/** Idle time after the last arrow key before the change is saved. */
const KEY_COMMIT_MS = 500;

type XY = [number, number];

export interface ObjectHandlesProps {
  object: PlanObject;
  /** Display name for the accessible labels. */
  label: string;
  transformRef: MutableRefObject<ObjectTransform | null>;
  /** Live geometry while dragging (optimistic, not saved). */
  onPreview: (id: string, geometry: Geometry) => void;
  /** The gesture ended: persist `after` (the caller diffs against `before`). */
  onCommit: (id: string, before: Geometry, after: Geometry) => void;
  /** The gesture was cancelled: drop the preview. */
  onRevert: (id: string) => void;
}

const HANDLE_BASE =
  "pointer-events-auto absolute flex touch-none items-center justify-center rounded-full outline-none select-none";
const FOCUS = "focus-visible:shadow-[0_0_0_3px_#fff,0_0_0_6px_#000]";

/** Capture can throw when the pointer is already gone (touch cancelled): never fatal. */
function capture(el: HTMLElement, id: number, on: boolean) {
  try {
    if (on) el.setPointerCapture?.(id);
    else el.releasePointerCapture?.(id);
  } catch {
    /* the gesture just ends without capture */
  }
}

interface HandleButtonProps {
  transformRef: MutableRefObject<ObjectTransform | null>;
  /** Current geometry, read when a drag starts. */
  read: () => Geometry;
  update: (start: Geometry, delta: XY, tr: ObjectTransform) => Geometry;
  onPreview: (geometry: Geometry) => void;
  onCommit: (before: Geometry, after: Geometry) => void;
  onRevert: () => void;
  /** A drag is about to start: save any pending keyboard edit first. */
  onDragStart: () => void;
  "data-gj-handle": "move" | "resize";
}

/** One draggable handle: owns its pointer capture, so a drag never reaches the map. */
function HandleButton({
  transformRef,
  read,
  update,
  onPreview,
  onCommit,
  onRevert,
  onDragStart,
  ...rest
}: HandleButtonProps & Omit<ComponentProps<"button">, keyof HandleButtonProps>) {
  const drag = useRef<{ x: number; y: number; start: Geometry; tr: ObjectTransform } | null>(null);
  const last = useRef<Geometry | null>(null);

  // Unmounted mid-drag (Escape, selection change): drop the unsaved preview.
  useEffect(
    () => () => {
      if (drag.current) {
        drag.current = null;
        onRevert();
      }
    },
    [onRevert],
  );

  return (
    <button
      type="button"
      {...rest}
      onPointerDown={(e: ReactPointerEvent<HTMLButtonElement>) => {
        const tr = transformRef.current;
        if (e.button !== 0 || !tr) return;
        e.preventDefault();
        e.stopPropagation();
        onDragStart();
        capture(e.currentTarget, e.pointerId, true);
        const start = read();
        drag.current = { x: e.clientX, y: e.clientY, start, tr };
        last.current = start;
      }}
      onPointerMove={(e: ReactPointerEvent<HTMLButtonElement>) => {
        const d = drag.current;
        if (!d) return;
        const delta = screenDeltaToLocal(d.tr, e.clientX - d.x, e.clientY - d.y);
        const next = update(d.start, delta, d.tr);
        last.current = next;
        onPreview(next);
      }}
      onPointerUp={(e: ReactPointerEvent<HTMLButtonElement>) => {
        const d = drag.current;
        drag.current = null;
        capture(e.currentTarget, e.pointerId, false);
        if (d && last.current) onCommit(d.start, last.current);
      }}
      onPointerCancel={() => {
        if (!drag.current) return;
        drag.current = null;
        onRevert();
      }}
    />
  );
}

/**
 * Edit handles of the selected object (V2-20): one to move, and, where the
 * shape allows, handles to resize. They are the ONLY elements that start a
 * drag, so panning the map anywhere else is untouched; each captures its
 * pointer and sets `touch-action: none`, so a finger on a handle never also
 * pans or zooms the map. Everything is computed from pointer DELTAS through the
 * live transform, so no layout measurement is needed and the result is the
 * same at any zoom or map heading.
 */
export function PlanObjectHandles({
  object,
  label,
  transformRef,
  onPreview,
  onCommit,
  onRevert,
}: ObjectHandlesProps) {
  const t = useTranslations("planPeek");
  const hintId = useId();
  const caps = editCapabilities(object.geometry);

  // Latest geometry without re-binding handlers on every preview.
  const geomRef = useRef(object.geometry);
  useEffect(() => {
    geomRef.current = object.geometry;
  });
  const kindRef = useRef(object.kind);
  useEffect(() => {
    kindRef.current = object.kind;
  });

  /** Keyboard sequence: the geometry before the first key, saved after a pause. */
  const keyBase = useRef<Geometry | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushKeys = useCallback(() => {
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    const base = keyBase.current;
    keyBase.current = null;
    if (base) onCommit(object.id, base, geomRef.current);
  }, [object.id, onCommit]);

  // Selection changed or the handles went away: save what was typed so far.
  useEffect(() => flushKeys, [flushKeys]);

  const keyStep = (
    e: ReactKeyboardEvent,
    compute: (g: Geometry, dir: XY, step: number) => Geometry,
  ) => {
    const dir = arrowDirection(e.key);
    const tr = transformRef.current;
    if (!dir || !tr) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? NUDGE_BIG_M : NUDGE_M;
    if (!keyBase.current) keyBase.current = geomRef.current;
    const next = compute(geomRef.current, dir, step);
    geomRef.current = next;
    onPreview(object.id, next);
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(flushKeys, KEY_COMMIT_MS);
  };

  /** Arrow = one step along that SCREEN direction, whatever the map heading. */
  const moveByKey = (e: ReactKeyboardEvent) =>
    keyStep(e, (g, dir, step) => {
      const tr = transformRef.current!;
      const [lx, ly] = screenDeltaToLocal(tr, dir[0], dir[1]);
      const len = Math.hypot(lx, ly) || 1;
      return translateGeometry(g, (lx / len) * step, (ly / len) * step);
    });

  /** Right/Up grow, Left/Down shrink. */
  const resizeByKey = (e: ReactKeyboardEvent) =>
    keyStep(e, (g, dir, step) => adjustSize(g, dir[0] > 0 || dir[1] < 0 ? step : -step));

  const read = useCallback(() => geomRef.current, []);
  const preview = useCallback(
    (geometry: Geometry) => onPreview(object.id, geometry),
    [object.id, onPreview],
  );
  const commit = useCallback(
    (before: Geometry, after: Geometry) => onCommit(object.id, before, after),
    [object.id, onCommit],
  );
  const revert = useCallback(() => onRevert(object.id), [object.id, onRevert]);

  const g = object.geometry;
  const [mx, my] = labelAnchor(g);
  const hint = t("handleHint");

  const move = caps.move && (
    <LayerAnchor id={`handle-move-${object.id}`} x={mx} y={my}>
      <HandleButton
        transformRef={transformRef}
        read={read}
        onPreview={preview}
        onCommit={commit}
        onRevert={revert}
        onDragStart={flushKeys}
        update={(start, [dx, dy]) => translateGeometry(start, dx, dy)}
        data-gj-handle="move"
        aria-label={t("moveHandle", { name: label })}
        aria-describedby={hintId}
        className={cn(
          HANDLE_BASE,
          FOCUS,
          g.type === "point"
            ? "border-2 border-dashed border-primary bg-transparent"
            : "bg-primary text-primary-foreground shadow-md ring-2 ring-white/85 dark:ring-black/60",
        )}
        style={{
          width: HANDLE_PX,
          height: HANDLE_PX,
          left: -HANDLE_PX / 2,
          top: -HANDLE_PX / 2,
          cursor: "grab",
        }}
        onKeyDown={moveByKey}
        onBlur={flushKeys}
      >
        {g.type !== "point" && <Move aria-hidden className="size-5" />}
      </HandleButton>
    </LayerAnchor>
  );

  const resizeBtn = (
    key: string,
    name: string,
    x: number,
    y: number,
    update: (start: Geometry, delta: XY, tr: ObjectTransform) => Geometry,
    offsetStyle?: CSSProperties,
  ) => (
    <LayerAnchor key={key} id={`handle-${key}-${object.id}`} x={x} y={y}>
      <HandleButton
        transformRef={transformRef}
        read={read}
        onPreview={preview}
        onCommit={commit}
        onRevert={revert}
        onDragStart={flushKeys}
        update={update}
        data-gj-handle="resize"
        aria-label={name}
        aria-describedby={hintId}
        className={cn(
          HANDLE_BASE,
          FOCUS,
          "bg-background text-foreground shadow-md ring-2 ring-primary",
        )}
        style={{
          width: HANDLE_PX,
          height: HANDLE_PX,
          left: -HANDLE_PX / 2,
          top: -HANDLE_PX / 2,
          cursor: "nwse-resize",
          ...offsetStyle,
        }}
        onKeyDown={resizeByKey}
        onBlur={flushKeys}
      >
        <Maximize2 aria-hidden className="size-4" />
      </HandleButton>
    </LayerAnchor>
  );

  const resizeName = t("resizeHandle", { name: label });
  let resize: ReactNode = null;
  if (caps.resize === "point" && g.type === "point") {
    const r = pointRadius(object.kind, g);
    // Shown at the circle's east edge, pushed out so it never sits on the move handle.
    const pad = `max(0px, calc(${POINT_HANDLE_MIN_PX}px - var(--gj-s) * ${r} * 1px))`;
    resize = resizeBtn(
      "point",
      resizeName,
      g.x + r,
      g.y,
      (start, [dx, dy], tr) => {
        if (start.type !== "point") return start;
        const r0 = pointRadius(kindRef.current, start);
        const shown = Math.max(r0, POINT_HANDLE_MIN_PX / tr.s);
        const target: XY = [start.x + shown + dx, start.y + dy];
        return withRadius(
          start,
          resizePointRadius({
            startR: r0,
            startHandleDist: shown,
            centre: [start.x, start.y],
            target,
          }),
        );
      },
      {
        transform: `translate(calc(var(--gj-ex) * ${pad}), calc(var(--gj-ey) * ${pad}))`,
      },
    );
  } else if (caps.resize === "rect" && g.type === "rect") {
    resize = [0, 1, 2, 3].map((i) => {
      const [cx, cy] = rectCorner(g, i);
      return resizeBtn(
        `corner-${i}`,
        t("cornerHandle", { name: label, n: i + 1 }),
        cx,
        cy,
        (start, [dx, dy]) => {
          if (start.type !== "rect") return start;
          const c = rectCorner(start, i);
          return resizeRectCorner(start, i, [c[0] + dx, c[1] + dy]);
        },
      );
    });
  } else if (caps.resize === "polygon" && g.type === "polygon") {
    const [hx, hy] = polygonHandle(g);
    resize = resizeBtn("polygon", resizeName, hx, hy, (start, [dx, dy]) => {
      if (start.type !== "polygon") return start;
      const h = polygonHandle(start);
      return resizePolygonByHandle(start, [h[0] + dx, h[1] + dy]);
    });
  }

  return (
    <>
      <p id={hintId} className="sr-only">
        {hint}
      </p>
      {move}
      {resize}
    </>
  );
}
