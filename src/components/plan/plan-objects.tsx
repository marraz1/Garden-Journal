"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { updateObject } from "@/actions/objects";
import { createCommitQueue } from "@/lib/plan/commit-queue";
import { EMPTY_FACTS, type ObjectFacts } from "@/lib/plan/object-facts";
import { patchForChange } from "@/lib/plan/object-gestures";
import type { ObjectTransform, PlanObject } from "@/lib/plan/object-layer";
import type { Geometry } from "@/lib/validation";
import { usePlanLayer } from "./plan-layer-context";
import { PlanObjectCard } from "./plan-object-card";
import { PlanObjectHandles } from "./plan-object-handles";
import { PlanObjectLayer, type PlanObjectLayerProps } from "./plan-object-layer";

export interface PlanObjectsProps {
  gardenId: string;
  objects: PlanObject[];
  facts: Record<string, ObjectFacts>;
  /** `can(role, "editContent")`, computed on the server. UI hint only: the action re-checks. */
  canEdit: boolean;
  origin: PlanObjectLayerProps["origin"];
  initialCamera: PlanObjectLayerProps["initialCamera"];
}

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
}: PlanObjectsProps) {
  const t = useTranslations("planPeek");
  const tErr = useTranslations("errors");
  const kinds = useTranslations("objectKinds");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [seen, setSeen] = useState(objects);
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
  }

  const { visibleKinds } = usePlanLayer();
  const shown = useMemo(
    () =>
      objects
        .filter((o) => !visibleKinds || visibleKinds.has(o.kind))
        .map((o) => (overrides[o.id] ? { ...o, geometry: overrides[o.id].geometry } : o)),
    [objects, overrides, visibleKinds],
  );
  // A type switched off while its object is open closes the card and handles.
  if (selectedId && !shown.some((o) => o.id === selectedId)) setSelectedId(null);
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

  const label = selected
    ? (selected.name ?? facts[selected.id]?.catalogName ?? kinds(selected.kind))
    : "";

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
        onSelect={setSelectedId}
        onClearSelection={() => deselect(false)}
        transformRef={transformRef}
      >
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
