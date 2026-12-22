"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  HANDLE_SIZE_PX,
  LOUPE_SIZE_PX,
  LOUPE_ZOOM_DELTA,
  loupePosition,
} from "@/lib/boundary/screen";
import type { ImageSize, PixelPoint } from "@/lib/image-plan";
import { clampPixel } from "@/lib/image-wizard/outline";
import { pixelToScreen, screenToPixel } from "@/lib/image-wizard/loupe";
import {
  LINE_KEY_STEP_BIG_PX,
  LINE_KEY_STEP_PX,
  type ReferenceLine,
} from "@/lib/image-wizard/scale";
import type { ImageCamera } from "@/lib/plan/image-camera";
import { cn } from "@/lib/utils";
import { ImageLoupe } from "./image-loupe";
import { useCameraTick } from "./use-camera-tick";

type End = "a" | "b";

interface Drag {
  pointerId: number;
  end: End;
  /** Pointer minus handle centre at press, so the handle does not jump under the finger. */
  grab: { x: number; y: number };
}

/**
 * The measuring line over the image: two 44px handles joined by a line. Drag
 * them with a finger or mouse, or focus one and nudge it with the arrow keys
 * (Shift = bigger steps). It lives in `ImageViewport`'s children, so it follows
 * pan and zoom through the same camera as the picture. Handle presses stop
 * propagating so they never start a pan.
 */
export function ReferenceLineOverlay({
  camera,
  src,
  line,
  onChange,
}: {
  camera: ImageCamera;
  src: string;
  line: ReferenceLine;
  onChange: (line: ReferenceLine) => void;
}) {
  const t = useTranslations("imageWizard.scale");
  const hintId = useId();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState<{ end: End; at: { x: number; y: number } } | null>(null);
  useCameraTick(camera);

  const m = camera.getMatrix();
  const { widthPx, heightPx } = camera.spec.size;
  const size: ImageSize = { widthPx, heightPx };
  if (!m) return null;

  const pa = pixelToScreen(m, line.a);
  const pb = pixelToScreen(m, line.b);
  const pos = { a: pa, b: pb };

  const set = (end: End, p: PixelPoint) => onChange({ ...line, [end]: clampPixel(p, size) });

  function down(e: PointerEvent<HTMLButtonElement>, end: End) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!e.isPrimary) return;
    e.stopPropagation(); // a handle press is not a pan
    e.preventDefault();
    const r = root.current?.getBoundingClientRect();
    const at = { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
    drag.current = {
      end,
      pointerId: e.pointerId,
      grab: { x: at.x - pos[end].x, y: at.y - pos[end].y },
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer already gone; move/up still bubble */
    }
    setDragging({ end, at: pos[end] });
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    const cur = camera.getMatrix();
    if (!d || d.pointerId !== e.pointerId || !cur) return;
    const r = root.current?.getBoundingClientRect();
    const x = e.clientX - (r?.left ?? 0) - d.grab.x;
    const y = e.clientY - (r?.top ?? 0) - d.grab.y;
    const p = clampPixel(screenToPixel(cur, x, y), size);
    set(d.end, p);
    setDragging({ end: d.end, at: pixelToScreen(cur, p) });
  }

  function up(e: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragging(null);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      /* already released */
    }
  }

  function key(e: KeyboardEvent<HTMLButtonElement>, end: End) {
    if (!m) return;
    const step = (e.shiftKey ? LINE_KEY_STEP_BIG_PX : LINE_KEY_STEP_PX) / m.scale;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const cur = line[end];
    set(end, [cur[0] + d[0], cur[1] + d[1]]);
  }

  const loupeAt = dragging
    ? loupePosition(dragging.at, camera.getViewport(), LOUPE_SIZE_PX, 0)
    : null;

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 select-none" role="group">
      <p id={hintId} className="sr-only">
        {t("lineEndHint")}
      </p>
      <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
        <line
          x1={pa.x}
          y1={pa.y}
          x2={pb.x}
          y2={pb.y}
          stroke="white"
          strokeWidth={6}
          strokeLinecap="round"
        />
        <line
          x1={pa.x}
          y1={pa.y}
          x2={pb.x}
          y2={pb.y}
          strokeWidth={3}
          strokeLinecap="round"
          className="stroke-harvest"
        />
      </svg>
      {(["a", "b"] as const).map((end) => (
        <button
          key={end}
          type="button"
          data-testid={`line-end-${end}`}
          aria-label={end === "a" ? t("lineEndA") : t("lineEndB")}
          aria-describedby={hintId}
          onPointerDown={(e) => down(e, end)}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={(e) => key(e, end)}
          className="pointer-events-auto absolute flex cursor-grab touch-none items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring active:cursor-grabbing"
          style={{
            left: pos[end].x - HANDLE_SIZE_PX / 2,
            top: pos[end].y - HANDLE_SIZE_PX / 2,
            width: HANDLE_SIZE_PX,
            height: HANDLE_SIZE_PX,
          }}
        >
          <span
            className={cn(
              "size-5 rounded-full border-[3px] border-white bg-harvest shadow-md",
              dragging?.end === end && "scale-125",
            )}
          />
        </button>
      ))}
      {dragging && loupeAt && (
        <div
          aria-hidden
          data-testid="line-loupe"
          className="pointer-events-none absolute overflow-hidden rounded-full border-4 border-white bg-muted shadow-xl"
          style={{
            width: LOUPE_SIZE_PX,
            height: LOUPE_SIZE_PX,
            left: loupeAt.x - LOUPE_SIZE_PX / 2,
            top: loupeAt.y - LOUPE_SIZE_PX / 2,
          }}
        >
          <ImageLoupe
            src={src}
            widthPx={widthPx}
            heightPx={heightPx}
            mpp={camera.spec.mpp}
            center={line[dragging.end]}
            zoom={camera.getState().zoom + LOUPE_ZOOM_DELTA}
            size={LOUPE_SIZE_PX}
          />
          <span className="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-harvest/70" />
        </div>
      )}
    </div>
  );
}
