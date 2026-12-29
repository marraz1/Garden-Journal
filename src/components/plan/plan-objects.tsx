"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { updateObject } from "@/actions/objects";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { toLngLat, toLocal } from "@/lib/geo";
import { createCommitQueue } from "@/lib/plan/commit-queue";
import { EMPTY_FACTS, type ObjectFacts } from "@/lib/plan/object-facts";
import { patchForChange } from "@/lib/plan/object-gestures";
import { draftAsObject, isDrawKind, measuredBand } from "@/lib/plan/draw";
import { chromeSpan, revealRect, sheetDock, type Span } from "@/lib/plan/draw-reveal";
import { freeSpotNear, marksAsObjects } from "@/lib/plan/quick-mark";
import { revealSelectionWithSpan } from "@/lib/plan/select-reveal";
import { screenToLocal, type ObjectTransform, type PlanObject } from "@/lib/plan/object-layer";
import { CONTROL_MAX_ZOOM, CONTROL_MIN_ZOOM } from "@/lib/maps/controls";
import type { Geometry } from "@/lib/validation";
import { usePlanLayer } from "./plan-layer-context";
import { usePlanMode } from "./plan-mode-context";
import { AIM_Y, DrawCrosshair, DrawVertices, PlanDraw } from "./plan-draw";
import { PlanObjectCard } from "./plan-object-card";
import { PlanObjectHandles } from "./plan-object-handles";
import { PlanObjectLayer, type PlanObjectLayerProps } from "./plan-object-layer";
import { PlanQuickMark } from "./plan-quick-mark";
import { useDrawShape, type DrawStart, type SavedShape } from "./use-draw-shape";
import { useQuickMark } from "./use-quick-mark";

export interface PlanObjectsProps {
  gardenId: string;
  objects: PlanObject[];
  facts: Record<string, ObjectFacts>;
  /** `can(role, "editContent")`, computed on the server. UI hint only: the action re-checks. */
  canEdit: boolean;
  origin: PlanObjectLayerProps["origin"];
  initialCamera: PlanObjectLayerProps["initialCamera"];
  /** Image gardens: the picture's size in metres. New shapes must start inside it. */
  pictureM?: { widthM: number; heightM: number };
}

/** Share of the layer height that is clear of the draw bars (top) and the bottom sheet. */
const VISIBLE_TOP = 0.2;
const VISIBLE_BOTTOM = 0.5;
/** Most camera moves made for one draft; see `camMoves`. */
const MAX_CAMERA_MOVES = 6;
/** Room kept between the draw chrome and the new rectangle, for its handles. */
const CHROME_MARGIN_PX = 28;

type SavePatch = { geometry: Geometry } | { diameterM: number };
type Override = { geometry: Geometry; saved: boolean };

function without(m: Record<string, Override>, id: string): Record<string, Override> {
  if (!m[id]) return m;
  const rest = { ...m };
  delete rest[id];
  return rest;
}

/**
 * Client owner of the plan's selection and optimistic edits (V2-20).
 *
 * Optimistic model: a gesture writes `overrides[id]` (what is drawn) on every
 * frame; on release one patch goes to `updateObject` through a per-object
 * queue. Success keeps the override until the server's refreshed objects
 * arrive (so the object never flashes back), failure deletes it, which
 * reverts to the last server geometry, and shows a toast.
 */
export function PlanObjects({
  gardenId,
  objects,
  facts,
  canEdit,
  origin,
  initialCamera,
  pictureM,
}: PlanObjectsProps) {
  const t = useTranslations("planPeek");
  const tErr = useTranslations("errors");
  const kinds = useTranslations("objectKinds");
  const tDraw = useTranslations("planDraw");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [seen, setSeen] = useState(objects);
  /** Shapes just drawn and saved: shown until the refreshed objects include them. */
  const [savedShapes, setSavedShapes] = useState<SavedShape[]>([]);
  const transformRef = useRef<ObjectTransform | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Objects with a gesture still running: a save finishing must not drop their preview. */
  const active = useRef(new Set<string>());
  const selectedRef = useRef<string | null>(null);
  const [status, setStatus] = useState("");

  // Fresh server data: previews that were already saved are now in `objects`.
  if (objects !== seen) {
    setSeen(objects);
    setOverrides((prev) => {
      const next: Record<string, Override> = {};
      for (const [id, o] of Object.entries(prev)) if (!o.saved) next[id] = o;
      return next;
    });
    setSavedShapes((prev) => {
      const ids = new Set(objects.map((o) => o.id));
      const rest = prev.filter((o) => !ids.has(o.id));
      return rest.length === prev.length ? prev : rest;
    });
  }

  const { map, visibleKinds } = usePlanLayer();

  // Quick mark (V2-18): the shell owns the mode; editors only (the action re-checks).
  const { mode, setMode } = usePlanMode();
  const marking = canEdit && mode?.type === "mark" ? mode : null;
  const quick = useQuickMark({
    gardenId,
    active: marking !== null,
    kind: marking?.kind ?? null,
    onFinished: useCallback(() => setMode(null), [setMode]),
  });
  const serverIds = useMemo(() => new Set(objects.map((o) => o.id)), [objects]);
  const markObjects = useMemo(
    () => marksAsObjects(quick.marks, serverIds),
    [quick.marks, serverIds],
  );

  // Drawing (V2-19): one area or line at a time, editors only (the action re-checks).
  const drawing = canEdit && mode?.type === "draw" && isDrawKind(mode.kind) ? mode : null;
  /** Real draw chrome band (px from the layer top), measured once the chrome is on screen. */
  const chromeBand = useRef<{ top: number; bottom: number; right?: number } | null>(null);
  /** The same chrome without margin or minimum: what the camera needs (null until measured). */
  const chromeFree = useRef<Span | null>(null);
  /** Bumped when the measured chrome changes, so the camera is re-aimed even if the rectangle was not. */
  const [chromeRev, setChromeRev] = useState(0);
  /** The rectangle a refit just replaced; the camera step ignores it until the new one is in. */
  const staleRect = useRef<Geometry | null>(null);
  const getStart = useCallback((): DrawStart => {
    const tr = transformRef.current;
    const el = rootRef.current?.querySelector('[data-testid="plan-object-layer"]');
    const r = el?.getBoundingClientRect();
    // A bit above the middle, so the new shape is not under the bottom sheet.
    if (tr && r && r.width > 0 && r.height > 0) {
      const centre = screenToLocal(tr, r.width / 2, r.height * 0.3);
      if (!pictureM) return { centre, pxPerM: tr.s };
      // The part of the layer above the bottom sheet, not the whole viewport.
      // Measured bar/sheet rects when known, else the estimates (first frame, no layout).
      const band = chromeBand.current;
      const a = screenToLocal(tr, 0, band ? band.top : r.height * VISIBLE_TOP);
      const b = screenToLocal(
        tr,
        band?.right ?? r.width,
        band ? band.bottom : r.height * VISIBLE_BOTTOM,
      );
      return {
        centre,
        pxPerM: tr.s,
        fit: {
          picture: { halfW: pictureM.widthM / 2, halfH: pictureM.heightM / 2 },
          visible: {
            minX: Math.min(a[0], b[0]),
            maxX: Math.max(a[0], b[0]),
            minY: Math.min(a[1], b[1]),
            maxY: Math.max(a[1], b[1]),
          },
        },
      };
    }
    const c = map?.getCenter();
    const ll = c ?? initialCamera.center;
    return { centre: toLocal([ll.lng, ll.lat], origin) };
  }, [map, origin, initialCamera.center, pictureM]);
  const draw = useDrawShape({
    gardenId,
    active: drawing !== null,
    kind: drawing?.kind ?? null,
    getStart,
    onSaved: useCallback((shape: SavedShape) => setSavedShapes((all) => [...all, shape]), []),
    onFinished: useCallback(() => setMode(null), [setMode]),
  });
  // The draw bar, hint and sheet are not in the DOM when a session starts, so the first start
  // uses the estimates; once they are, measure them and re-aim the still untouched rectangle.
  const chromeUp = drawing !== null && draw.draft !== null;
  const chromeUpRef = useRef(chromeUp);
  useEffect(() => {
    chromeUpRef.current = chromeUp;
  });
  const { refit } = draw;
  // A layout effect: the measured start is settled before the first paint, so no visible jump.
  useLayoutEffect(() => {
    if (!chromeUp) {
      chromeBand.current = null;
      chromeFree.current = null;
      return;
    }
    const root = rootRef.current;
    if (!root) return;
    const pick = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const measure = () => {
      const layer = pick("plan-object-layer");
      const bar = pick("draw-bar");
      const hint = pick("draw-hint");
      const sheet = pick("draw-sheet");
      if (!layer || !bar || !sheet) return;
      const l = layer.getBoundingClientRect();
      const tops = [bar, hint]
        .filter((e): e is HTMLElement => e !== null)
        .map((e) => e.getBoundingClientRect().bottom - l.top);
      const sheetTop = sheet.getBoundingClientRect().top - l.top;
      const s = sheet.getBoundingClientRect();
      // On a very short screen the column scrolls and the sheet runs past its end: the column's
      // own bottom is what the map can count on.
      const column = pick("draw-chrome")?.getBoundingClientRect();
      const colBottom = Math.min(s.bottom, column?.bottom ?? s.bottom);
      const dock = sheetDock(
        l,
        // The column, not the sheet, reaches the edge: a scrollbar narrows the sheet inside it.
        {
          left: s.left - l.left,
          right: Math.max(s.right, column?.right ?? 0) - l.left,
          bottom: colBottom - l.top,
        },
        bar.getBoundingClientRect().top - l.top,
      );
      const next = measuredBand(l.height, tops, sheetTop, CHROME_MARGIN_PX, dock);
      const free = chromeSpan(l.height, tops, sheetTop, dock);
      const prev = chromeBand.current;
      const prevFree = chromeFree.current;
      if (
        prev?.top === next?.top &&
        prev?.bottom === next?.bottom &&
        prev?.right === next?.right &&
        prevFree?.right === free?.right &&
        prevFree?.top === free?.top &&
        prevFree?.bottom === free?.bottom
      )
        return;
      chromeBand.current = next;
      chromeFree.current = free;
      setChromeRev((n) => n + 1);
      // The camera waits for the re-aimed rectangle: chasing the one about to be replaced would jump twice.
      staleRect.current = refit();
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    for (const id of ["plan-object-layer", "draw-bar", "draw-hint", "draw-sheet", "draw-chrome"]) {
      const e = pick(id);
      if (e) ro.observe(e);
    }
    return () => ro.disconnect();
  }, [chromeUp, refit]);
  // While a draft is open the camera may leave the picture a little, so handles near its edge
  // can be panned out from under the docked column. Browsing keeps the strict clamp. A layout
  // effect placed before the camera step below, so that step's own move is clamped the same way.
  useLayoutEffect(() => {
    map?.setDraftOpen?.(chromeUp, chromeUp ? chromeFree.current : null);
  }, [map, chromeUp, chromeRev]);
  useLayoutEffect(() => () => map?.setDraftOpen?.(false), [map]);
  // The camera follows the untouched rectangle: the picture wins over the visible band (Save is
  // refused outside it), so a wide, tiny or landscape plan can leave the handles under the bar or
  // the sheet. Pan (and, if it must, zoom out) until rectangle + handles are in the free area.
  // `seen` is the camera's interaction count right after our own move: any later change is the
  // user's, and the camera is theirs for the rest of the draft. A changed or saving draft is
  // never chased either.
  const camSeen = useRef<number | null>(null);
  /** Moves made for this draft. A safety stop, not a rule: a settled camera needs one or two. */
  const camMoves = useRef(0);
  const pictureW = pictureM?.widthM;
  const pictureH = pictureM?.heightM;
  const originLat = origin.lat;
  const originLng = origin.lng;
  const draftRect = draw.draft?.cls === "rect" ? draw.draft.rect : null;
  const draftDirty = draw.draft?.dirty ?? false;
  const draftHandled = draw.handled;
  const drawBusy = draw.busy !== null;
  useLayoutEffect(() => {
    if (!chromeUp) {
      camSeen.current = null;
      camMoves.current = 0;
      return;
    }
    const count = map?.getInteractionCount?.();
    if (!map || count === undefined) return;
    // First look at this draft: whatever the camera has done so far is the baseline.
    camSeen.current ??= count;
    if (camSeen.current !== count) return;
    if (!draftRect || draftRect === staleRect.current) return;
    if (draftDirty || draftHandled || drawBusy || camMoves.current >= MAX_CAMERA_MOVES) return;
    const tr = transformRef.current;
    const centre = map.getCenter();
    const zoom = map.getZoom();
    const layer = rootRef.current
      ?.querySelector('[data-testid="plan-object-layer"]')
      ?.getBoundingClientRect();
    if (!tr || !centre || zoom === undefined || !layer || !(layer.width > 0)) return;
    const target = revealRect({
      viewport: { width: layer.width, height: layer.height },
      centre: toLocal([centre.lng, centre.lat], { lat: originLat, lng: originLng }),
      scale: tr.s,
      zoom,
      zoomRange: { min: map.minZoom ?? CONTROL_MIN_ZOOM, max: map.maxZoom ?? CONTROL_MAX_ZOOM },
      rect: draftRect,
      span: chromeFree.current,
      draftOpen: true,
      picture:
        pictureW !== undefined && pictureH !== undefined
          ? { halfW: pictureW / 2, halfH: pictureH / 2 }
          : undefined,
    });
    if (!target) return;
    if (target.zoom !== zoom) map.setZoom(target.zoom);
    const [lng, lat] = toLngLat([target.cx, target.cy], { lat: originLat, lng: originLng });
    map.panTo({ lat, lng });
    camMoves.current += 1;
    camSeen.current = map.getInteractionCount?.() ?? null;
  }, [
    chromeUp,
    chromeRev,
    draftRect,
    draftDirty,
    draftHandled,
    drawBusy,
    map,
    originLat,
    originLng,
    pictureW,
    pictureH,
  ]);
  // A draw mode nobody may use (viewer, lawn, point kind) would hide the browse chrome for nothing.
  useEffect(() => {
    if (mode?.type === "draw" && !(canEdit && isDrawKind(mode.kind))) setMode(null);
  }, [mode, canEdit, setMode]);
  const draftObject = useMemo(
    () => (drawing && draw.draft ? draftAsObject(drawing.kind, draw.draft) : null),
    [drawing, draw.draft],
  );

  const shown = useMemo(
    () =>
      objects
        .filter((o) => !visibleKinds || visibleKinds.has(o.kind))
        .map((o) => (overrides[o.id] ? { ...o, geometry: overrides[o.id].geometry } : o))
        // Fresh marks and drawings are shown whatever the type filters say.
        .concat(markObjects)
        .concat(savedShapes.filter((o) => !serverIds.has(o.id)))
        .concat(draftObject ? [draftObject] : []),
    [objects, overrides, visibleKinds, markObjects, savedShapes, serverIds, draftObject],
  );
  // A type switched off while its object is open closes the card and handles.
  if (selectedId && !shown.some((o) => o.id === selectedId)) setSelectedId(null);
  // Marking takes taps for placing; an open card makes no sense then.
  if ((marking || drawing) && selectedId) setSelectedId(null);
  const selected = selectedId ? (shown.find((o) => o.id === selectedId) ?? null) : null;

  const fail = useRef<(id: string, error: string) => void>(() => {});
  useEffect(() => {
    fail.current = (id, error) => {
      active.current.delete(id);
      setOverrides((m) => without(m, id));
      toast.error(t("saveFailed"), {
        description: tErr.has(error as "generic") ? tErr(error as "generic") : tErr("generic"),
      });
    };
  });

  const queue = useRef<ReturnType<typeof createCommitQueue<SavePatch>> | null>(null);
  useEffect(() => {
    queue.current = createCommitQueue<SavePatch>(
      async (id, patch) => {
        const res = await updateObject(gardenId, id, patch);
        return res.ok ? { ok: true } : { ok: false, error: res.error };
      },
      {
        onSaved: (id) => {
          if (active.current.has(id)) return;
          setOverrides((m) => (m[id] ? { ...m, [id]: { ...m[id], saved: true } } : m));
        },
        onFailed: (id, error) => fail.current(id, error),
      },
    );
  }, [gardenId]);

  const onPreview = useCallback((id: string, geometry: Geometry) => {
    active.current.add(id);
    setOverrides((m) => ({ ...m, [id]: { geometry, saved: false } }));
  }, []);

  const onRevert = useCallback((id: string) => {
    active.current.delete(id);
    setOverrides((m) => without(m, id));
  }, []);

  const onCommit = useCallback(
    (id: string, before: Geometry, after: Geometry) => {
      active.current.delete(id);
      const patch = patchForChange(before, after);
      if (!patch) {
        onRevert(id);
        return;
      }
      setOverrides((m) => ({ ...m, [id]: { geometry: after, saved: false } }));
      queue.current?.enqueue(id, patch);
    },
    [onRevert],
  );

  const deselect = useCallback((restoreFocus: boolean) => {
    const id = selectedRef.current;
    setSelectedId(null);
    if (!restoreFocus || !id) return;
    // Focus would otherwise fall to <body> when the card unmounts.
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-gj-object="${CSS.escape(id)}"]`);
    el?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    selectedRef.current = selected?.id ?? null;
  });

  // Escape closes the card (and so the handles).
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Another dialog, menu or popover owns this Escape.
      const target = e.target instanceof Element ? e.target : null;
      if (
        target?.closest(
          '[role="dialog"]:not([data-testid="plan-object-card"]), [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]',
        )
      )
        return;
      deselect(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, deselect]);

  // Move focus into the card when it opens, so keyboard users land on it.
  const selectedKey = selected?.id ?? null;
  useEffect(() => {
    if (selectedKey) cardRef.current?.focus({ preventScroll: true });
  }, [selectedKey]);

  // The handles of a selected object must not end up under the card or the map buttons (#241):
  // once per selection, pan (and zoom out if it must) until the object and its handles are in the
  // part of the plan the card leaves free. After that the camera is the user's.
  const selectedEditable = canEdit && selected !== null && selected.kind !== "lawn";
  const selectedKind = selected?.kind;
  const selectedGeometry = selected?.geometry;
  useLayoutEffect(() => {
    if (!selectedEditable || !selectedKind || !selectedGeometry || !map) return;
    const root = rootRef.current;
    const card = cardRef.current;
    const tr = transformRef.current;
    const centre = map.getCenter();
    const zoom = map.getZoom();
    const layer = root?.querySelector('[data-testid="plan-object-layer"]')?.getBoundingClientRect();
    if (!card || !tr || !centre || zoom === undefined || !layer || !(layer.width > 0)) return;
    const shell = root?.closest('[data-testid="plan-shell"]');
    const controls = shell
      ?.querySelector('[data-testid="plan-map-controls"]')
      ?.getBoundingClientRect();
    const reveal = revealSelectionWithSpan({
      viewport: { width: layer.width, height: layer.height },
      centre: toLocal([centre.lng, centre.lat], { lat: originLat, lng: originLng }),
      scale: tr.s,
      zoom,
      zoomRange: { min: map.minZoom ?? CONTROL_MIN_ZOOM, max: map.maxZoom ?? CONTROL_MAX_ZOOM },
      picture:
        pictureW !== undefined && pictureH !== undefined
          ? { halfW: pictureW / 2, halfH: pictureH / 2 }
          : undefined,
      kind: selectedKind,
      geometry: selectedGeometry,
      layer,
      card: card.getBoundingClientRect(),
      controls: controls ?? null,
      chrome: {
        header: document.querySelector("header")?.getBoundingClientRect().bottom ?? null,
        toolbar:
          shell?.querySelector('[data-testid="plan-toolbar"]')?.getBoundingClientRect().bottom ??
          null,
      },
    });
    if (!reveal) return;
    const { target, span } = reveal;
    // Relaxed bounds for as long as the object is selected (#249), so a bed at the picture's edge
    // can leave the card's shadow; closing re-clamps. The draft owns the flag while it is open.
    map.setDraftOpen?.(true, { top: span.top, bottom: span.bottom, right: span.right });
    if (target.zoom !== zoom) map.setZoom(target.zoom);
    const [lng, lat] = toLngLat([target.cx, target.cy], { lat: originLat, lng: originLng });
    map.panTo({ lat, lng });
    return () => {
      if (!chromeUpRef.current) map.setDraftOpen?.(false);
    };
    // Only the selection changing re-runs this; the geometry is read at that moment, not chased.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  const label = selected
    ? (selected.name ?? facts[selected.id]?.catalogName ?? kinds(selected.kind))
    : "";

  const placeAtCentre = () => {
    if (!marking) return;
    const c = map?.getCenter();
    const ll = c ?? initialCamera.center;
    const [x, y] = toLocal([ll.lng, ll.lat], origin);
    const step = Math.max(
      0.5,
      (OBJECT_CATALOG[marking.kind] as { defaultRadius: number }).defaultRadius * 2,
    );
    const [px, py] = freeSpotNear(quick.marks, x, y, step);
    quick.place(px, py);
  };

  const addDrawPoint = () => {
    if (!drawing) return;
    const tr = transformRef.current;
    const r = rootRef.current
      ?.querySelector('[data-testid="plan-object-layer"]')
      ?.getBoundingClientRect();
    if (map && tr && r && r.width > 0 && r.height > 0) {
      // The aim mark, which sits above the sheet: what is shown is where the point lands.
      const [x, y] = screenToLocal(tr, r.width / 2, r.height * AIM_Y);
      draw.place(x, y);
    } else if (map) {
      const c = map.getCenter();
      if (c) {
        const [x, y] = toLocal([c.lng, c.lat], origin);
        draw.place(x, y);
      }
    } else if (draw.cursor) {
      draw.place(draw.cursor[0], draw.cursor[1]);
    }
  };

  // There is no separate Move mode: the handles show whenever an editable object is selected and
  // `selectedId` is plain component state (never stored), so a reload always starts unselected.
  // "Move" only hands keyboard focus to the move handle.
  const focusMove = () => {
    rootRef.current?.querySelector<HTMLElement>('[data-gj-handle="move"]')?.focus();
    setStatus(t("moveStarted", { name: label }));
  };

  return (
    <div ref={rootRef} className="contents">
      <PlanObjectLayer
        objects={shown}
        origin={origin}
        initialCamera={initialCamera}
        selectedId={selected?.id ?? null}
        onSelect={marking || drawing ? undefined : setSelectedId}
        onClearSelection={marking || drawing ? undefined : () => deselect(false)}
        onPlace={marking ? quick.place : drawing ? draw.place : undefined}
        transformRef={transformRef}
      >
        {drawing && draw.draft && draw.draft.cls === "rect" && draftObject && (
          <PlanObjectHandles
            key="draw-draft"
            object={draftObject}
            label={kinds(drawing.kind)}
            transformRef={transformRef}
            onPreview={(_, g) => draw.previewRect(g)}
            onCommit={(_, _before, after) => draw.commitRect(after)}
            onRevert={draw.revertRect}
          />
        )}
        {drawing && draw.draft && draw.draft.cls !== "rect" && (
          <>
            <DrawVertices
              points={draw.draft.points}
              colour={OBJECT_CATALOG[drawing.kind].colorVar}
            />
            {!map && draw.cursor && draw.busy === null && (
              <DrawCrosshair
                x={draw.cursor[0]}
                y={draw.cursor[1]}
                transformRef={transformRef}
                label={tDraw("crosshair")}
                onMove={draw.moveCursor}
                onAdd={addDrawPoint}
              />
            )}
          </>
        )}
        {canEdit && selected && selected.kind !== "lawn" && (
          <PlanObjectHandles
            key={selected.id}
            object={selected}
            label={label}
            transformRef={transformRef}
            onPreview={onPreview}
            onCommit={onCommit}
            onRevert={onRevert}
          />
        )}
      </PlanObjectLayer>
      <p role="status" className="sr-only">
        {selected ? status : ""}
      </p>
      {marking && (
        <PlanQuickMark
          kind={marking.kind}
          count={quick.count}
          busy={quick.busy}
          error={quick.error}
          canUndo={quick.count > 0}
          onKind={(kind) => setMode({ type: "mark", kind })}
          onUndo={() => void quick.undo()}
          onDone={() => void quick.done()}
          onPlaceAtCentre={placeAtCentre}
        />
      )}
      {drawing && draw.draft && (
        <PlanDraw
          kind={drawing.kind}
          draft={draw.draft}
          busy={draw.busy}
          error={draw.error}
          issue={draw.issue}
          refusal={draw.refusal}
          crosshair={!map}
          aim={!!map}
          onKind={(kind) => setMode({ type: "draw", kind })}
          onUndo={draw.undo}
          onCancel={draw.cancel}
          onSave={() => void draw.save()}
          onName={draw.setName}
          onStep={draw.stepSide}
          onSide={draw.setSide}
          onAddPoint={addDrawPoint}
        />
      )}
      {selected && (
        <PlanObjectCard
          key={selected.id}
          ref={cardRef}
          object={selected}
          facts={facts[selected.id] ?? EMPTY_FACTS}
          canEdit={canEdit}
          onClose={() => deselect(true)}
          onMove={focusMove}
        />
      )}
    </div>
  );
}
