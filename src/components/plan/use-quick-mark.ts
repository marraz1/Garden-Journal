"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createObjects, deleteObject } from "@/actions/objects";
import type { ObjectKind } from "@/db/schema";
import {
  batches,
  draftsOf,
  isDuplicateTap,
  newMark,
  toCreateInput,
  type QuickMark,
} from "@/lib/plan/quick-mark";

export type QuickMarkBusy = "saving" | "undoing" | null;

/**
 * Client session of quick mark (V2-18).
 *
 * Persistence: taps are drafts held in the client and sent in ONE batch
 * (`createObjects`, all-or-nothing) on Done. Nothing is lost on the way out:
 * the same flush runs when the session ends for any other reason (leaving the
 * plan, switching mode, tab hidden) and the browser asks for confirmation if a
 * full page unload would drop drafts. A failed save puts the marks back to
 * drafts, so they stay on screen and Done retries.
 *
 * Undo pops the newest mark. A draft is dropped locally; a mark that an
 * auto-save already stored is deleted with `deleteObject`.
 */
export function useQuickMark({
  gardenId,
  active,
  kind,
  onFinished,
}: {
  gardenId: string;
  active: boolean;
  kind: ObjectKind | null;
  onFinished: () => void;
}) {
  const t = useTranslations("planQuickMark");
  const tErr = useTranslations("errors");

  const [marks, setMarks] = useState<QuickMark[]>([]);
  const [busy, setBusy] = useState<QuickMarkBusy>(null);
  const [error, setError] = useState<string | null>(null);

  // A finished session leaves nothing behind (render-phase reset, no effect).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setMarks([]);
      setError(null);
    }
  }

  const marksRef = useRef<QuickMark[]>([]);
  const gardenRef = useRef(gardenId);
  const kindRef = useRef(kind);
  const inflight = useRef<Promise<boolean> | null>(null);
  /** Done was pressed and its save is running: the batch is fixed until it answers. */
  const finishing = useRef(false);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const seq = useRef(0);
  const live = useRef(false);
  const messages = useRef<{
    failed: string;
    lost: (count: number) => string;
    describe: (error: string) => string;
  }>({
    failed: "",
    lost: () => "",
    describe: (error) => error,
  });
  useEffect(() => {
    gardenRef.current = gardenId;
    kindRef.current = kind;
    messages.current = {
      failed: t("saveFailed"),
      lost: (count) => t("lostOnLeave", { count }),
      describe: (e) => (tErr.has(e as "generic") ? tErr(e as "generic") : tErr("generic")),
    };
  });

  const update = useCallback((fn: (m: QuickMark[]) => QuickMark[]) => {
    marksRef.current = fn(marksRef.current);
    setMarks(marksRef.current);
  }, []);

  const setStatus = useCallback(
    (keys: Set<string>, status: QuickMark["status"], ids?: string[]) => {
      let i = 0;
      update((all) =>
        all.map((m) => {
          if (!keys.has(m.key)) return m;
          return { ...m, status, id: ids ? ids[i++] : m.id };
        }),
      );
    },
    [update],
  );

  const flushNow = useCallback(async (): Promise<boolean> => {
    for (const batch of batches(draftsOf(marksRef.current))) {
      const keys = new Set(batch.map((m) => m.key));
      setStatus(keys, "saving");
      setBusy("saving");
      let res: Awaited<ReturnType<typeof createObjects>>;
      try {
        res = await createObjects(gardenRef.current, batch.map(toCreateInput));
      } catch {
        res = { ok: false, error: "generic" };
      }
      if (!res.ok || res.data.ids.length !== batch.length) {
        const key = res.ok ? "generic" : res.error;
        setStatus(keys, "draft");
        setBusy(null);
        setError(key);
        // After the session ended nothing is left on screen: say plainly what was lost.
        toast.error(live.current ? messages.current.failed : messages.current.lost(batch.length), {
          description: messages.current.describe(key),
        });
        return false;
      }
      setStatus(keys, "saved", res.data.ids);
    }
    setBusy(null);
    setError(null);
    return true;
  }, [setStatus]);

  /**
   * Leaving: the drafts are snapshotted and sent on their own, so a save that is
   * still in flight (tab hide) cannot swallow the ones tapped after it.
   */
  const saveDetached = useCallback(async (drafts: QuickMark[]) => {
    for (const batch of batches(drafts)) {
      let res: Awaited<ReturnType<typeof createObjects>>;
      try {
        res = await createObjects(gardenRef.current, batch.map(toCreateInput));
      } catch {
        res = { ok: false, error: "generic" };
      }
      if (!res.ok || res.data.ids.length !== batch.length) {
        const key = res.ok ? "generic" : res.error;
        toast.error(messages.current.lost(batch.length), {
          description: messages.current.describe(key),
        });
      }
    }
  }, []);

  /** Single-flight: a second caller joins the running save, then picks up newer drafts. */
  const flush = useCallback(async (): Promise<boolean> => {
    for (;;) {
      if (!inflight.current) {
        if (draftsOf(marksRef.current).length === 0) return true;
        inflight.current = flushNow().finally(() => {
          inflight.current = null;
        });
      }
      if (!(await inflight.current)) return false;
      if (draftsOf(marksRef.current).length === 0) return true;
    }
  }, [flushNow]);

  const place = useCallback(
    (x: number, y: number, now = Date.now()) => {
      const k = kindRef.current;
      // While Done is saving, a new mark would miss the batch and split the count: ignore it.
      if (!k || finishing.current) return;
      const tap = { x, y, at: now };
      if (isDuplicateTap(lastTap.current, tap)) return;
      const mark = newMark(k, x, y, `qm-${(seq.current += 1)}`);
      if (!mark) return;
      lastTap.current = tap;
      update((all) => [...all, mark]);
    },
    [update],
  );

  const undo = useCallback(async () => {
    const last = marksRef.current.at(-1);
    if (!last || last.status === "saving") return;
    if (last.status === "draft") {
      update((all) => all.filter((m) => m.key !== last.key));
      return;
    }
    if (!last.id) return;
    setBusy("undoing");
    let res: Awaited<ReturnType<typeof deleteObject>>;
    try {
      res = await deleteObject(gardenRef.current, last.id);
    } catch {
      res = { ok: false, error: "generic" };
    }
    setBusy(null);
    if (res.ok) update((all) => all.filter((m) => m.key !== last.key));
    else toast.error(t("undoFailed"), { description: messages.current.describe(res.error) });
  }, [t, update]);

  const done = useCallback(async () => {
    // `flush` is single-flight, so a second Done simply joins the running save.
    finishing.current = true;
    let saved: boolean;
    try {
      saved = await flush();
    } finally {
      finishing.current = false;
    }
    if (!saved) return;
    update(() => []);
    onFinished();
  }, [flush, onFinished, update]);

  // Session end (mode switched off, plan left) and tab hide: save what is still a draft.
  useEffect(() => {
    if (!active) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (draftsOf(marksRef.current).length === 0 && !inflight.current) return;
      e.preventDefault();
    };
    live.current = true;
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onUnload);
      live.current = false;
      const rest = draftsOf(marksRef.current);
      // Drafts already "saving" belong to the running flush, which captured them.
      marksRef.current = [];
      if (rest.length > 0) void saveDetached(rest);
    };
  }, [active, flush, saveDetached]);

  return { marks, busy, error, place, undo, done, count: marks.length };
}
