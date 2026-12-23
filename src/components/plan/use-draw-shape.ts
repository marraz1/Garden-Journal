"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createObject } from "@/actions/objects";
import type { ObjectKind } from "@/db/schema";
import {
  addPoint,
  draftAsObject,
  drawClassOf,
  drawIssue,
  newDraft,
  removeLastPoint,
  setRectSide,
  stepRectSide,
  toCreateInput,
  withName,
  withRect,
  type DrawDraft,
  type DrawIssue,
  type PlaceRefusal,
  type RectSide,
  type StartFit,
} from "@/lib/plan/draw";
import { isDuplicateTap } from "@/lib/plan/quick-mark";
import type { PlanObject } from "@/lib/plan/object-layer";
import type { Geometry } from "@/lib/validation";

export type DrawBusy = "saving" | null;

/** Where a session starts: the rectangle's centre and the crosshair. */
export interface DrawStart {
  centre: readonly [number, number];
  pxPerM?: number;
  /** Image gardens: the picture and the visible part of it the shape must start in. */
  fit?: StartFit;
}

/** A shape the server accepted, kept on screen until the refreshed objects include it. */
export type SavedShape = PlanObject;

type CreateResult = Awaited<ReturnType<typeof createObject>>;

/**
 * Client session of drawing one area or line (V2-19).
 *
 * Persistence: the shape is a draft in the client and is sent in ONE
 * `createObject` call on Save. Cancel discards it and creates nothing. Leaving
 * for any other reason (plan left, mode switched) saves a draft the user has
 * changed and that is valid, with the same detached save as quick mark, and
 * says plainly when a shape was lost (unfinished, or the save failed). An
 * untouched starting rectangle is never saved, and a hidden tab never saves:
 * a half-drawn polygon must not become an object behind the user's back (a
 * `beforeunload` prompt guards a hard unload instead).
 *
 * Save is single-flight; while it runs the draft is frozen (taps, handles and
 * fields are ignored), so what is stored is exactly what was confirmed. A
 * failed save keeps the draft and the error, and Save retries.
 */
export function useDrawShape({
  gardenId,
  active,
  kind,
  getStart,
  onSaved,
  onFinished,
}: {
  gardenId: string;
  active: boolean;
  kind: ObjectKind | null;
  getStart: () => DrawStart;
  onSaved: (shape: SavedShape) => void;
  onFinished: () => void;
}) {
  const t = useTranslations("planDraw");
  const tErr = useTranslations("errors");
  const kinds = useTranslations("objectKinds");

  const [draft, setDraftState] = useState<DrawDraft | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState<DrawBusy>(null);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<PlaceRefusal | null>(null);
  /**
   * A handle drag has begun on this draft. `dirty` only flips when a drag is committed, so this is
   * what keeps the camera (and refit) away from a rectangle under the user's finger.
   */
  const [handled, setHandled] = useState(false);
  const handledRef = useRef(false);
  const markHandled = useCallback(() => {
    handledRef.current = true;
    setHandled(true);
  }, []);

  const draftRef = useRef<DrawDraft | null>(null);
  /** Rect geometry at the last finished gesture: where a cancelled drag returns to. */
  const settledRect = useRef<Geometry | null>(null);
  const gardenRef = useRef(gardenId);
  const kindRef = useRef(kind);
  /** The kind the draft was last drawn as: what a save on leaving uses. */
  const draftKindRef = useRef<ObjectKind | null>(null);
  const getStartRef = useRef(getStart);
  const onSavedRef = useRef(onSaved);
  /**
   * The running save and the session it belongs to. A session ends when its
   * draft is left, cancelled or replaced; a save that outlives it must not
   * touch whatever session is current by then (state, draft or mode).
   */
  const inflight = useRef<{ sid: number; run: Promise<boolean> } | null>(null);
  const sessionRef = useRef(0);
  const saveRunning = () => inflight.current?.sid === sessionRef.current;
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const live = useRef(false);
  const messages = useRef<{
    failed: string;
    lost: (kind: ObjectKind) => string;
    unfinished: (kind: ObjectKind) => string;
    describe: (error: string) => string;
  }>({
    failed: "",
    lost: () => "",
    unfinished: () => "",
    describe: (e) => e,
  });
  useEffect(() => {
    gardenRef.current = gardenId;
    kindRef.current = kind;
    getStartRef.current = getStart;
    onSavedRef.current = onSaved;
    messages.current = {
      failed: t("saveFailed"),
      lost: (k) => t("lostOnLeave", { kind: kinds(k).toLowerCase() }),
      unfinished: (k) => t("unfinishedOnLeave", { kind: kinds(k).toLowerCase() }),
      describe: (e) => (tErr.has(e as "generic") ? tErr(e as "generic") : tErr("generic")),
    };
  });

  /**
   * The draft is let go without Cancel: a changed, valid one is saved on its
   * own (detached from the screen), anything else is said to be lost. Never
   * touches a draft whose save is running: that save reports for itself.
   */
  const leaveDraft = useCallback(() => {
    const d = draftRef.current;
    const k = draftKindRef.current;
    draftRef.current = null;
    sessionRef.current += 1;
    // A save of this very draft reports for itself.
    if (!d || !k || !d.dirty || inflight.current?.sid === sessionRef.current - 1) return;
    const input = toCreateInput(k, d);
    if (!input) {
      toast.error(messages.current.unfinished(k));
      return;
    }
    void (async () => {
      let res: CreateResult;
      try {
        res = await createObject(gardenRef.current, input);
      } catch {
        res = { ok: false, error: "generic" };
      }
      if (!res.ok) {
        toast.error(messages.current.lost(k), {
          description: messages.current.describe(res.error),
        });
      }
    })();
  }, []);

  const setDraft = useCallback((next: DrawDraft | null) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  // A finished session leaves nothing behind (render-phase reset, no effect).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setDraftState(null);
      setCursor(null);
      setError(null);
      setRefusal(null);
      setHandled(false);
    }
  }

  // The first frame of a session: read the camera once, outside render.
  useLayoutEffect(() => {
    if (!active || !kind) return;
    if (draftRef.current) {
      // Same way of drawing (bed -> greenhouse): the shape carries over.
      if (draftRef.current.cls === drawClassOf(kind)) {
        draftKindRef.current = kind;
        return;
      }
      // Another way (bed -> path, e.g. a new Add): the old drawing is let go first.
      leaveDraft();
    }
    draftKindRef.current = kind;
    sessionRef.current += 1;
    const start = getStartRef.current();
    const fresh = newDraft(kind, start.centre, start.pxPerM, start.fit);
    if (!fresh) return;
    settledRect.current = fresh.rect;
    handledRef.current = false;
    setHandled(false);
    setDraft(fresh);
    setCursor([start.centre[0], start.centre[1]]);
  }, [active, kind, setDraft, leaveDraft]);

  /**
   * Re-aims an untouched starting rectangle once the real chrome is measured
   * (the draw bar and sheet do not exist when the session starts). A draft the
   * user has changed, or one that is saving, is never moved. Returns the rectangle it replaced
   * (null when nothing moved), so a caller can tell a draft that is about to change from a settled one.
   */
  const refit = useCallback((): Geometry | null => {
    const d = draftRef.current;
    const k = draftKindRef.current;
    if (!d || !k || d.dirty || handledRef.current || d.cls !== "rect" || saveRunning()) return null;
    const start = getStartRef.current();
    if (!start.fit) return null;
    const fresh = newDraft(k, start.centre, start.pxPerM, start.fit);
    if (!fresh?.rect) return null;
    const a = d.rect;
    const b = fresh.rect;
    if (a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h) return null;
    settledRect.current = fresh.rect;
    setDraft(fresh);
    return a;
  }, [setDraft]);

  const update = useCallback(
    (fn: (d: DrawDraft) => DrawDraft) => {
      if (saveRunning() || !draftRef.current) return;
      setError(null);
      setDraft(fn(draftRef.current));
    },
    [setDraft],
  );

  const place = useCallback(
    (x: number, y: number, now = Date.now()) => {
      const d = draftRef.current;
      if (!d || saveRunning()) return;
      const tap = { x, y, at: now };
      // A double tap (its zoom gesture) can arrive as two clicks.
      if (isDuplicateTap(lastTap.current, tap)) return;
      const res = addPoint(d, x, y);
      if (res.refused) {
        setRefusal(res.refused === "notDrawn" ? null : res.refused);
        return;
      }
      lastTap.current = tap;
      setRefusal(null);
      setDraft(res.draft);
      setCursor([x, y]);
    },
    [setDraft],
  );

  const undo = useCallback(() => {
    setRefusal(null);
    update(removeLastPoint);
  }, [update]);

  const setName = useCallback((name: string) => update((d) => withName(d, name)), [update]);
  const setSide = useCallback(
    (side: RectSide, m: number) =>
      update((d) => {
        const next = setRectSide(d, side, m);
        settledRect.current = next.rect;
        return next;
      }),
    [update],
  );
  const stepSide = useCallback(
    (side: RectSide, direction: 1 | -1) =>
      update((d) => {
        const next = stepRectSide(d, side, direction);
        settledRect.current = next.rect;
        return next;
      }),
    [update],
  );

  /** Live geometry of a corner / move drag. */
  const previewRect = useCallback(
    (g: Geometry) => {
      markHandled();
      update((d) => withRect(d, g, false));
    },
    [update, markHandled],
  );
  const commitRect = useCallback(
    (g: Geometry) =>
      update((d) => {
        const next = withRect(d, g);
        settledRect.current = next.rect;
        return next;
      }),
    [update],
  );
  const revertRect = useCallback(
    () => update((d) => (settledRect.current ? withRect(d, settledRect.current, false) : d)),
    [update],
  );

  const moveCursor = useCallback((x: number, y: number) => setCursor([x, y]), []);

  const issue: DrawIssue | null = draft && kind ? drawIssue(kind, draft) : null;

  const save = useCallback(async (): Promise<boolean> => {
    if (saveRunning()) return inflight.current!.run;
    const d = draftRef.current;
    const k = kindRef.current;
    if (!d || !k) return false;
    const input = toCreateInput(k, d);
    if (!input) return false;
    const sid = sessionRef.current;
    const run = (async () => {
      setBusy("saving");
      let res: CreateResult;
      try {
        res = await createObject(gardenRef.current, input);
      } catch {
        res = { ok: false, error: "generic" };
      }
      const current = sid === sessionRef.current;
      if (!res.ok) {
        if (current) {
          setBusy(null);
          setError(res.error);
        }
        // After the session ended nothing is left on screen: say plainly what was lost.
        if (!current || !live.current) {
          toast.error(messages.current.lost(k), {
            description: messages.current.describe(res.error),
          });
        }
        return false;
      }
      const saved = draftAsObject(k, d, res.data.id);
      if (saved) onSavedRef.current({ ...saved, name: input.name });
      // Saved, but the user has moved on: the new session is none of this save's business.
      if (!current) return false;
      setBusy(null);
      setError(null);
      draftRef.current = null;
      sessionRef.current += 1;
      return true;
    })().finally(() => {
      if (inflight.current?.run === run) inflight.current = null;
    });
    inflight.current = { sid, run };
    return run;
  }, []);

  const finish = useCallback(async () => {
    if (await save()) onFinished();
  }, [save, onFinished]);

  const cancel = useCallback(() => {
    // Nothing may be saved on the way out: forget the draft before the session ends.
    if (saveRunning()) return;
    draftRef.current = null;
    sessionRef.current += 1;
    onFinished();
  }, [onFinished]);

  // Session end (mode switched off, plan left): keep what the user changed.
  useEffect(() => {
    if (!active) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!draftRef.current?.dirty && !saveRunning()) return;
      e.preventDefault();
    };
    live.current = true;
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      live.current = false;
      leaveDraft();
    };
  }, [active, leaveDraft]);

  return {
    draft,
    cursor,
    handled,
    busy,
    error,
    refusal,
    issue,
    place,
    refit,
    undo,
    setName,
    setSide,
    stepSide,
    previewRect,
    commitRect,
    revertRect,
    moveCursor,
    save: finish,
    cancel,
  };
}
