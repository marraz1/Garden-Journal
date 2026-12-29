"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MutableRefObject,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { toLocal } from "@/lib/geo";
import { exceedsSlop } from "@/lib/plan/image-gestures";
import { pointerHubFor, registerPointer, touchPointer } from "@/lib/plan/pointer-hub";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import {
  cssMatrix,
  geometryPath,
  hitTestObjects,
  inBounds,
  labelAnchor,
  lineWidth,
  objectTransform,
  pointRadius,
  screenToLocal,
  shapeArea,
  shapeClass,
  sortForRender,
  uprightMatrix,
  viewBounds,
  type ObjectCamera,
  type ObjectTransform,
  type PlanObject,
} from "@/lib/plan/object-layer";
import { cn } from "@/lib/utils";
import { visibleLabelIds, type LabelCandidate } from "@/lib/plan/label-declutter";
import { objectColour } from "@/lib/plan/object-colour";
import { usePlanLayer } from "./plan-layer-context";

/**
 * Minimum touch target (CLAUDE.md design rule): points get a 44px button, and small areas
 * get an invisible halo to the same size when tapped (see `hitTestObjects`).
 */
export const POINT_HIT_PX = 44;
/** Finger slop when a tap is matched against thin or tiny shapes. */
const TAP_SLOP_PX = 22;
/** Icons and names overhang their anchor; points this far off-screen are still kept. */
const CULL_PAD_PX = 160;

export interface PlanObjectLayerProps {
  objects: PlanObject[];
  /** The garden origin local metres are relative to. */
  origin: { lat: number; lng: number };
  /** Camera used until the live map exists (and when the background is off). */
  initialCamera: { center: { lat: number; lng: number }; zoom: number; heading: number };
  selectedId?: string | null;
  /** Tapping or activating an object. The peek card (V2-20) consumes this. */
  onSelect?: (id: string) => void;
  /** A tap that hits no object (tap-away). */
  onClearSelection?: () => void;
  /**
   * Placing mode (quick mark): a tap anywhere reports local metres here instead
   * of selecting, and existing point badges let the tap through to the map.
   */
  onPlace?: (x: number, y: number) => void;
  /**
   * Written with the live metres->screen transform on every camera change, so
   * the edit handles can turn pointer deltas into metres without re-rendering.
   */
  transformRef?: MutableRefObject<ObjectTransform | null>;
  /**
   * Upright, screen-sized children (edit handles) rendered inside the
   * transformed HTML container; position them with {@link LayerAnchor}.
   */
  children?: ReactNode;
}

interface Pt {
  x: number;
  y: number;
}

const num = (n: number) => String(Math.round(n * 1e4) / 1e4);

const colourOf = (o: PlanObject): string => objectColour(o.kind, o.family);

const KEY_ACTIVATE = new Set(["Enter", " "]);

interface ItemProps {
  object: PlanObject;
  label: string;
  selected: boolean;
  tabStop: boolean;
  onActivate: (id: string) => void;
  onFocusItem: (id: string) => void;
}

/**
 * Focus indicator: a white halo under a black core, drawn as separate paths so
 * it never competes with the object's own stroke. One of the two always has
 * >= 3:1 against any satellite or veil colour.
 */
const FOCUS_RING =
  "pointer-events-none opacity-0 [g:focus-visible>&]:opacity-100 fill-none [stroke-linejoin:round]";

/** Areas, lines and the lawn: drawn in the SVG, focusable. */
const ShapeItem = memo(function ShapeItem({
  object,
  label,
  selected,
  tabStop,
  onActivate,
  onFocusItem,
}: ItemProps) {
  const g = object.geometry;
  const d = geometryPath(g);
  if (!d) return null;
  const colour = colourOf(object);
  const isLine = g.type === "line";
  const isLawn = shapeClass(object) === "lawn";
  return (
    <g
      role="button"
      tabIndex={tabStop ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      data-gj-object={object.id}
      data-kind={object.kind}
      data-selected={selected || undefined}
      className="outline-none"
      onFocus={() => onFocusItem(object.id)}
      onKeyDown={(e) => {
        if (KEY_ACTIVATE.has(e.key)) {
          e.preventDefault();
          onActivate(object.id);
        }
      }}
      style={{ pointerEvents: "none" }}
    >
      <path
        d={d}
        fillRule="evenodd"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill={isLine ? "none" : colour}
        fillOpacity={isLine ? undefined : isLawn ? 0.22 : selected ? 0.55 : 0.4}
        stroke={colour}
        strokeOpacity={isLawn && !selected ? 0.5 : 1}
        strokeDasharray={isLawn ? "6 5" : undefined}
        style={{
          strokeWidth: isLine
            ? `max(${selected ? 5 : 2}px, calc(var(--gj-s) * ${num(lineWidth(object.kind, g))} * 1px))`
            : selected
              ? "3.5px"
              : isLawn
                ? "1px"
                : "2px",
        }}
      />
      <path
        data-gj-focus="outer"
        d={d}
        fillRule="evenodd"
        vectorEffect="non-scaling-stroke"
        stroke="#fff"
        className={FOCUS_RING}
        style={{ strokeWidth: "9px" }}
      />
      <path
        data-gj-focus="inner"
        d={d}
        fillRule="evenodd"
        vectorEffect="non-scaling-stroke"
        stroke="#000"
        className={FOCUS_RING}
        style={{ strokeWidth: "4px" }}
      />
    </g>
  );
});

/** True-size footprint of a point (radius `r` metres), purely visual. */
const PointFootprint = memo(function PointFootprint({ object }: { object: PlanObject }) {
  const g = object.geometry;
  if (g.type !== "point") return null;
  const colour = colourOf(object);
  return (
    <circle
      cx={g.x}
      cy={g.y}
      r={pointRadius(object.kind, g)}
      fill={colour}
      fillOpacity={0.28}
      stroke={colour}
      vectorEffect="non-scaling-stroke"
      style={{ strokeWidth: "1.5px" }}
    />
  );
});

/**
 * Anchors an upright, screen-sized child at local metres `(x, y)`. The parent
 * container carries the one metres->screen matrix; `translate()` here is a
 * static transform in metres (not layout, so no 1/64px snapping), and the
 * inner `.gj-up` undoes the container's scale, rotation and flip.
 */
export function LayerAnchor({
  x,
  y,
  id,
  children,
}: {
  x: number;
  y: number;
  id: string;
  children: ReactNode;
}) {
  return (
    <div
      data-gj-wrap={id}
      className="pointer-events-none absolute top-0 left-0"
      style={{ transform: `translate(${num(x)}px, ${num(y)}px)` }}
    >
      <div className="gj-up pointer-events-none" style={{ transform: "var(--gj-up)" }}>
        {children}
      </div>
    </div>
  );
}

// Map labels are 16px (body-text floor); the heavy shadow keeps them legible on imagery.
const NameText = ({ name, below }: { name: string; below: boolean }) => (
  <span
    data-gj-name
    aria-hidden
    className="pointer-events-none absolute left-0 max-w-48 truncate text-base font-medium whitespace-nowrap text-white [text-shadow:0_0_3px_rgb(0_0_0/0.9),0_0_6px_rgb(0_0_0/0.6)]"
    style={{ top: below ? 26 : 0, transform: below ? "translateX(-50%)" : "translate(-50%, -50%)" }}
  >
    {name}
  </span>
);

/** Point objects: an icon badge with a hit area of at least 44px at every zoom. */
const PointItem = memo(function PointItem({
  object,
  label,
  selected,
  showName,
  tabStop,
  onActivate,
  onFocusItem,
}: ItemProps & { showName: boolean }) {
  const g = object.geometry;
  if (g.type !== "point") return null;
  const Icon = OBJECT_CATALOG[object.kind].icon;
  return (
    <LayerAnchor id={object.id} x={g.x} y={g.y}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        tabIndex={tabStop ? 0 : -1}
        data-gj-object={object.id}
        data-kind={object.kind}
        data-selected={selected || undefined}
        onClick={() => onActivate(object.id)}
        onFocus={() => onFocusItem(object.id)}
        className="pointer-events-auto absolute flex touch-none items-center justify-center rounded-full outline-none focus-visible:shadow-[0_0_0_3px_#fff,0_0_0_6px_#000]"
        style={{
          width: POINT_HIT_PX,
          height: POINT_HIT_PX,
          left: -POINT_HIT_PX / 2,
          top: -POINT_HIT_PX / 2,
        }}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-8 items-center justify-center rounded-full text-white shadow-md ring-2 ring-white/85 dark:text-neutral-900 dark:ring-black/60",
            selected && "ring-4 ring-ring",
          )}
          style={{ backgroundColor: colourOf(object) }}
        >
          <Icon className="size-[18px]" />
        </span>
      </button>
      {showName && object.name && <NameText name={object.name} below />}
    </LayerAnchor>
  );
});

/** Names of shapes (areas, lines, lawn), anchored inside the shape. */
const ShapeName = memo(function ShapeName({ object }: { object: PlanObject }) {
  if (!object.name) return null;
  const [x, y] = labelAnchor(object.geometry);
  return (
    <LayerAnchor id={`name-${object.id}`} x={x} y={y}>
      <NameText name={object.name} below={false} />
    </LayerAnchor>
  );
});

/**
 * The plan's object layer (R2.3, §4): every object drawn from the catalog on
 * top of the map.
 *
 * Rendering: one SVG whose single group carries the local-metre -> screen
 * matrix, plus ONE HTML container with the same matrix holding point icons and
 * names (each undoes the matrix, so it stays upright and screen-sized). A
 * camera change writes two transforms and two variables outside React: pan
 * costs two style writes however many objects exist, and points far outside
 * the view are `display: none` (diffed, so only changes touch the DOM).
 *
 * Input: with a live map the container is `pointer-events-none`; only point
 * buttons take events. Areas, lines and the lawn are matched against Maps'
 * own `click` in metres (`hitTestObjects`), so dragging across a bed still
 * pans the map. With no map (background off, no key, loading, failed) there
 * is nothing to pan, so the layer itself takes the tap and runs the same
 * hit-test. Keyboard users get a roving tab stop with arrow keys, so 300
 * objects are one Tab stop and never trap focus.
 */
export function PlanObjectLayer({
  objects,
  origin,
  initialCamera,
  selectedId = null,
  onSelect,
  onClearSelection,
  onPlace,
  transformRef: externalTransformRef,
  children,
}: PlanObjectLayerProps) {
  const t = useTranslations("planObjects");
  const kinds = useTranslations("objectKinds");
  const { map, showNames } = usePlanLayer();
  const hintId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const htmlRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const transformRef = useRef<ReturnType<typeof objectTransform> | null>(null);
  const culledRef = useRef(new Map<string, { el: HTMLElement; x: number; y: number }>());
  // Name labels by object id, for hiding the ones that collide at low zoom.
  const labelsRef = useRef(new Map<string, { el: HTMLElement; candidate: LabelCandidate }>());
  const [focusId, setFocusId] = useState<string | null>(null);

  const sorted = useMemo(() => sortForRender(objects), [objects]);
  const areaLike = useMemo(() => sorted.filter((o) => o.geometry.type !== "point"), [sorted]);
  const points = useMemo(() => sorted.filter((o) => o.geometry.type === "point"), [sorted]);
  // Keyboard order is reading order of the plan: top-most first.
  const keyOrder = useMemo(() => [...sorted].reverse().map((o) => o.id), [sorted]);
  const tabStop = focusId && keyOrder.includes(focusId) ? focusId : (keyOrder[0] ?? null);

  const labelOf = useCallback(
    (o: PlanObject) => (o.name ? `${o.name}, ${kinds(o.kind)}` : kinds(o.kind)),
    [kinds],
  );

  const onSelectRef = useRef(onSelect);
  const onClearRef = useRef(onClearSelection);
  const onPlaceRef = useRef(onPlace);
  const externalTrRef = useRef(externalTransformRef);
  const objectsRef = useRef(objects);
  const originRef = useRef(origin);
  const initialRef = useRef(initialCamera);
  const selectedRef = useRef(selectedId);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onClearRef.current = onClearSelection;
    onPlaceRef.current = onPlace;
    externalTrRef.current = externalTransformRef;
    objectsRef.current = objects;
    originRef.current = origin;
    initialRef.current = initialCamera;
    selectedRef.current = selectedId;
  });

  const apply = useCallback(() => {
    const el = rootRef.current;
    const { width, height } = sizeRef.current;
    if (!el || width === 0 || height === 0) return;
    const c = map?.getCenter();
    const cam: ObjectCamera = {
      width,
      height,
      center: c ?? initialRef.current.center,
      zoom: map?.getZoom() ?? initialRef.current.zoom,
      heading: map?.getHeading() ?? initialRef.current.heading,
    };
    const tr = objectTransform(cam, originRef.current);
    transformRef.current = tr;
    if (externalTrRef.current) externalTrRef.current.current = tr;
    const m = cssMatrix(tr);
    if (groupRef.current) groupRef.current.style.transform = m;
    if (htmlRef.current) {
      htmlRef.current.style.transform = m;
      htmlRef.current.style.setProperty("--gj-up", uprightMatrix(tr));
    }
    el.style.setProperty("--gj-s", String(tr.s));
    // Unit vector of local east on screen: handles offset themselves along it.
    el.style.setProperty("--gj-ex", String(Math.round((tr.a / tr.s) * 1e6) / 1e6));
    el.style.setProperty("--gj-ey", String(Math.round((-tr.b / tr.s) * 1e6) / 1e6));
    // Revealed only now: before the first camera the items would all sit at 0,0.
    el.style.visibility = "visible";

    // Cull points far outside the view. Diffed against the last state so a pan
    // that changes nothing touches no DOM; the focused/selected one stays.
    const bounds = viewBounds(tr, width, height, CULL_PAD_PX);
    for (const [id, item] of culledRef.current) {
      const keep =
        inBounds(bounds, item.x, item.y) ||
        id === selectedRef.current ||
        item.el.contains(document.activeElement);
      const hidden = item.el.style.display === "none";
      if (keep === hidden) item.el.style.display = keep ? "" : "none";
    }

    // Declutter names at low zoom: only labels in view compete for space.
    const labels = labelsRef.current;
    if (labels.size > 0) {
      const inView = [...labels.values()]
        .filter(({ candidate: c }) => inBounds(bounds, c.x, c.y))
        .map(({ candidate }) => candidate);
      const shown = visibleLabelIds(inView, tr);
      for (const [id, { el: label }] of labels) {
        const hide = shown !== null && !shown.has(id);
        const hidden = label.style.visibility === "hidden";
        if (hide !== hidden) label.style.visibility = hide ? "hidden" : "";
      }
    }
  }, [map]);

  // Registry of name labels; empty while names are off.
  useLayoutEffect(() => {
    const reg = labelsRef.current;
    reg.clear();
    const root = htmlRef.current;
    if (!root || !showNames) return;
    const add = (o: PlanObject, wrapId: string, below: boolean, x: number, y: number) => {
      if (!o.name) return;
      const el = root.querySelector<HTMLElement>(
        `[data-gj-wrap="${CSS.escape(wrapId)}"] [data-gj-name]`,
      );
      if (!el) return;
      const priority =
        o.geometry.type === "point"
          ? Math.PI * pointRadius(o.kind, o.geometry) ** 2
          : shapeArea(o.geometry);
      reg.set(o.id, { el, candidate: { id: o.id, x, y, name: o.name, below, priority } });
    };
    for (const o of points) {
      if (o.geometry.type === "point") add(o, o.id, true, o.geometry.x, o.geometry.y);
    }
    for (const o of areaLike) {
      const [x, y] = labelAnchor(o.geometry);
      add(o, `name-${o.id}`, false, x, y);
    }
    apply();
  }, [points, areaLike, showNames, apply]);

  // Registry of point wrappers for culling; rebuilt only when the set changes.
  useLayoutEffect(() => {
    const reg = culledRef.current;
    reg.clear();
    const root = htmlRef.current;
    if (!root) return;
    for (const p of points) {
      if (p.geometry.type !== "point") continue;
      const el = root.querySelector<HTMLElement>(`[data-gj-wrap="${CSS.escape(p.id)}"]`);
      if (el) reg.set(p.id, { el, x: p.geometry.x, y: p.geometry.y });
    }
    apply();
  }, [points, apply]);

  // Camera -> transforms, at most once per frame, never through React state.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        apply();
      });
    };
    const measure = () => {
      const r = el.getBoundingClientRect();
      sizeRef.current = { width: r.width, height: r.height };
      apply();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const offMove = map?.onMove(schedule);
    return () => {
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
      offMove?.();
    };
  }, [map, apply]);

  // Taps on areas, lines and the lawn arrive as map clicks (the overlay itself
  // is click-through, so panning over shapes keeps working).
  useEffect(() => {
    if (!map) return;
    return map.onClick((ll) => {
      const tr = transformRef.current;
      if (!tr) return;
      const [x, y] = toLocal([ll.lng, ll.lat], originRef.current);
      if (onPlaceRef.current) {
        onPlaceRef.current(x, y);
        return;
      }
      const hit = hitTestObjects(objectsRef.current, x, y, TAP_SLOP_PX / tr.s, POINT_HIT_PX / tr.s);
      if (hit) onSelectRef.current?.(hit.id);
      else onClearRef.current?.();
    });
  }, [map]);

  // No map: nothing underneath to pan, so the layer takes the tap itself.
  const onLayerClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (map) return;
    if ((e.target as Element).closest?.("button")) return;
    const tr = transformRef.current;
    const root = rootRef.current;
    if (!tr || !root) return;
    const r = root.getBoundingClientRect();
    const [x, y] = screenToLocal(tr, e.clientX - r.left, e.clientY - r.top);
    if (onPlaceRef.current) {
      onPlaceRef.current(x, y);
      return;
    }
    const hit = hitTestObjects(objectsRef.current, x, y, TAP_SLOP_PX / tr.s, POINT_HIT_PX / tr.s);
    if (hit) onSelectRef.current?.(hit.id);
    else onClearRef.current?.();
  };

  // Belt and braces: native Tab focus or find-in-page can still try to scroll.
  const resetScroll = () => {
    const el = rootRef.current;
    if (el && (el.scrollLeft !== 0 || el.scrollTop !== 0)) {
      el.scrollLeft = 0;
      el.scrollTop = 0;
    }
  };

  // A drag that started on a point ends with a click on it; that is not a tap.
  const swallowClick = useRef(false);
  const activate = useCallback((id: string) => {
    if (swallowClick.current) return;
    onSelectRef.current?.(id);
  }, []);

  // The layer is a SIBLING of the viewport, so a press on a point button never reaches the
  // viewport's gesture handlers. Drags and pinches that start on a point are forwarded to the
  // camera here. Edit handles stop their own pointerdown, so they never get this far.
  // The pointer registry is shared with the viewport, so one finger here and one on the empty
  // map are one pinch, and neither is a tap. Ids this layer put in the hub, to clean up on unmount.
  const ownIds = useRef(new Map<number, HTMLElement>());
  useEffect(() => {
    const ids = ownIds.current;
    const root = rootRef.current;
    if (!map) return;
    const h = pointerHubFor(map);
    // A point button removed mid-gesture (filter, delete) never sends up/cancel to this layer, and a
    // removed capture element fires lostpointercapture at the document, so watch the DOM instead.
    const observer =
      root && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            ids.forEach((el, id) => {
              if (el.isConnected) return;
              h.pointers.delete(id);
              ids.delete(id);
            });
          })
        : null;
    if (root) observer?.observe(root, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      ids.forEach((_, id) => h.pointers.delete(id));
      ids.clear();
    };
  }, [map]);
  const localPt = (e: ReactPointerEvent): Pt => {
    const r = rootRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const onPointDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const hub = map ? pointerHubFor(map) : null;
    if (!hub || !map?.dragBy || (e.pointerType === "mouse" && e.button !== 0)) return;
    const el = (e.target as Element).closest?.<HTMLElement>("[data-gj-object]");
    if (!el || el.tagName.toLowerCase() !== "button") return;
    swallowClick.current = false;
    const p = localPt(e);
    registerPointer(hub, e.pointerId, p, e.pointerType);
    ownIds.current.set(e.pointerId, el);
    if (hub.pointers.size > 1) {
      swallowClick.current = true; // a finger of a pinch never activates the point
    }
    // Capture on the button: moves keep coming, and the click still lands on it.
    try {
      el.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer already gone */
    }
  };
  const onPointMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const hub = map ? pointerHubFor(map) : null;
    const a = hub ? touchPointer(hub, e.pointerId) : undefined;
    if (!hub || !a || !map?.dragBy) return;
    const next = localPt(e);
    if (hub.pointers.size >= 2 && map.pinch) {
      const [first, second] = [...hub.pointers.values()];
      const prev: [Pt, Pt] = [first.pos, second.pos];
      a.pos = next;
      map.pinch(prev, [first.pos, second.pos]);
      hub.gesture.moved = true;
      swallowClick.current = true;
      return;
    }
    if (!hub.gesture.moved) {
      if (!exceedsSlop(next.x - a.start.x, next.y - a.start.y)) return;
      hub.gesture.moved = true;
      swallowClick.current = true;
      a.pos = a.start; // include the slop distance so the first step does not jump
    }
    map.dragBy(next.x - a.pos.x, next.y - a.pos.y);
    a.pos = next;
  };
  const onPointEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const hub = map ? pointerHubFor(map) : null;
    if (!hub || !hub.pointers.delete(e.pointerId)) return;
    ownIds.current.delete(e.pointerId);
    // A finger left a pinch: the other one must not jump.
    hub.pointers.forEach((o) => (o.pos = o.start = { ...o.pos }));
    // The click, if any, follows pointerup at once; after that a keyboard activation is real again.
    if (hub.gesture.multi) swallowClick.current = true;
    if (swallowClick.current) setTimeout(() => (swallowClick.current = false), 0);
  };
  const onFocusItem = useCallback((id: string) => setFocusId(id), []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = (e.target as Element).closest?.("[data-gj-object]");
    const id = target?.getAttribute("data-gj-object");
    if (!id) return;
    const i = keyOrder.indexOf(id);
    let next = i;
    if (e.key === "ArrowRight" || e.key === "ArrowDown")
      next = Math.min(keyOrder.length - 1, i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = keyOrder.length - 1;
    else return;
    e.preventDefault();
    const nodes = rootRef.current?.querySelectorAll<HTMLElement>("[data-gj-object]");
    const nextEl = [...(nodes ?? [])].find(
      (n) => n.getAttribute("data-gj-object") === keyOrder[next],
    );
    // A culled point is display:none and cannot take focus; show it first.
    const wrap = nextEl?.closest<HTMLElement>("[data-gj-wrap]");
    if (wrap) wrap.style.display = "";
    // preventScroll: focusing a point far off-screen must never scroll the layer.
    nextEl?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={t("layerLabel")}
      aria-describedby={hintId}
      data-testid="plan-object-layer"
      data-placing={onPlace ? "true" : undefined}
      className={cn(
        // Placing: point badges must not swallow the tap that marks beside them.
        onPlace && "[&_[data-gj-object]]:pointer-events-none",
        // clip (not hidden): a clipped box can never become a scroll container.
        "absolute inset-0 overflow-clip",
        map ? "pointer-events-none" : "pointer-events-auto",
      )}
      style={{ visibility: "hidden" }}
      onKeyDown={onKeyDown}
      onClick={onLayerClick}
      onPointerDown={onPointDown}
      onPointerMove={onPointMove}
      onPointerUp={onPointEnd}
      onPointerCancel={onPointEnd}
      onLostPointerCapture={onPointEnd}
      onScroll={resetScroll}
      onFocusCapture={resetScroll}
    >
      <p id={hintId} className="sr-only">
        {t("layerHint")}
      </p>
      <svg
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        focusable="false"
      >
        <g ref={groupRef}>
          {areaLike.map((o) => (
            <ShapeItem
              key={o.id}
              object={o}
              label={labelOf(o)}
              selected={o.id === selectedId}
              tabStop={o.id === tabStop}
              onActivate={activate}
              onFocusItem={onFocusItem}
            />
          ))}
          {points.map((o) => (
            <PointFootprint key={o.id} object={o} />
          ))}
        </g>
      </svg>
      <div
        ref={htmlRef}
        className="pointer-events-none absolute top-0 left-0 h-0 w-0"
        style={{ transformOrigin: "0 0" }}
      >
        {points.map((o) => (
          <PointItem
            key={o.id}
            object={o}
            label={labelOf(o)}
            selected={o.id === selectedId}
            showName={showNames}
            tabStop={o.id === tabStop}
            onActivate={activate}
            onFocusItem={onFocusItem}
          />
        ))}
        {showNames && areaLike.map((o) => <ShapeName key={o.id} object={o} />)}
        {children}
      </div>
    </div>
  );
}
