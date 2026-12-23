"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { updateGardenBoundary } from "@/actions/gardens";
import { OutlineStep } from "@/components/image-wizard/outline-step";
import { Button } from "@/components/ui/button";
import { boundaryPayload } from "@/lib/garden-settings";
import type { LngLat } from "@/lib/geo";
import type { PixelPoint } from "@/lib/image-plan";
import { sameRingPx, storedRingPx, type StoredImage } from "@/lib/image-settings";
import { assessImageOutline, ringPxToLngLat, seedRingPx } from "@/lib/image-wizard/outline";
import { useModalInert } from "./use-modal-inert";

/** `errors.*` keys shown as they are; anything else becomes `generic`. */
const SHOWN_ERRORS = new Set([
  "boundaryInvalid",
  "boundaryTooSmall",
  "boundaryTooLarge",
  "boundaryTooFar",
  "ringOutsideImage",
  "signInRequired",
  "notFound",
  "forbidden",
  "generic",
]);

/**
 * Full-screen "Edit outline" for an image garden's Settings. It is the
 * wizard's outline step (the same `BoundaryEditor` over the picture, the same
 * validators as the server) with its own header and a pinned Cancel/Save row.
 * Nothing is written until Save; Cancel with unsaved changes asks first.
 * `updateGardenBoundary` re-validates, derives the area and re-syncs the lawn.
 */
export function ImageOutlineSheet({
  gardenId,
  image,
  src,
  ring,
  onClose,
}: {
  gardenId: string;
  image: StoredImage;
  /** The normalised picture URL (never null here; the caller hides the editor otherwise). */
  src: string;
  /** The stored outline, open, in synthetic lng/lat; null when it cannot be read (the editor then starts from the wizard's seed). */
  ring: LngLat[] | null;
  /** `saved` is true after a successful save (the page refreshes itself). */
  onClose: (saved: boolean) => void;
}) {
  const t = useTranslations("gardenSettings");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");

  const size = useMemo(
    () => ({ widthPx: image.widthPx, heightPx: image.heightPx }),
    [image.widthPx, image.heightPx],
  );
  const picture = useMemo(
    () => ({ previewUrl: src, widthPx: image.widthPx, heightPx: image.heightPx }),
    [src, image.widthPx, image.heightPx],
  );
  const initial = useMemo(
    () => (ring ? storedRingPx(ring, size, image.mpp) : seedRingPx(size, image.mpp)),
    [ring, size, image.mpp],
  );
  const [ringPx, setRingPx] = useState<PixelPoint[]>(initial);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useModalInert(dialogRef);
  useEffect(() => titleRef.current?.focus(), []);

  const dirty = !sameRingPx(ringPx, initial);
  const valid = assessImageOutline(ringPx, size, image.mpp).status === "ok";
  // With no readable stored outline the seed itself is worth saving unchanged.
  const canSave = (dirty || ring === null) && valid && !saving;

  const onRing = useCallback((next: PixelPoint[]) => {
    setServerError(null);
    setRingPx(next);
  }, []);

  const requestCancel = useCallback(() => {
    if (savingRef.current) return;
    if (!dirty) onClose(false);
    else setConfirmDiscard(true);
  }, [dirty, onClose]);

  async function save() {
    // Ref, not state: a second tap in the same frame must not send twice.
    if (savingRef.current || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    setServerError(null);
    try {
      const open = ringPxToLngLat(ringPx, size, image.mpp);
      const result = await updateGardenBoundary(gardenId, boundaryPayload(open));
      if (!result.ok) {
        setServerError(SHOWN_ERRORS.has(result.error) ? result.error : "generic");
        return;
      }
      toast.success(t("outlineSaved"));
      onClose(true);
    } catch {
      setServerError("generic");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-outline-title"
      className="fixed inset-0 z-50 flex flex-col bg-background p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          if (confirmDiscard) setConfirmDiscard(false);
          else requestCancel();
        }
      }}
    >
      <OutlineStep
        image={picture}
        mpp={image.mpp}
        ringPx={ringPx}
        onRing={onRing}
        className="mb-0 h-full min-h-0 md:mb-0"
        nav={
          <h2
            id="edit-outline-title"
            ref={titleRef}
            tabIndex={-1}
            className="text-lg font-semibold outline-none"
          >
            {t("outlineTitle")}
          </h2>
        }
        notice={
          <>
            <p className="text-base text-muted-foreground">{t("outlineConsequence")}</p>
            {serverError && (
              <p
                role="alert"
                className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
              >
                {tErr(serverError)}
              </p>
            )}
          </>
        }
        footer={
          confirmDiscard ? (
            <div
              role="alertdialog"
              aria-labelledby="discard-outline"
              className="flex flex-col gap-3"
            >
              <p id="discard-outline" className="text-base font-medium">
                {t("discardBody")}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 flex-1 text-base"
                  onClick={() => setConfirmDiscard(false)}
                  autoFocus
                >
                  {t("keepEditing")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  className="h-11 flex-1 text-base"
                  onClick={() => onClose(false)}
                >
                  {t("discard")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1 text-base"
                onClick={requestCancel}
                disabled={saving}
              >
                {tc("cancel")}
              </Button>
              <Button
                type="button"
                className="h-11 flex-1 text-base"
                onClick={save}
                disabled={!canSave}
                aria-busy={saving}
              >
                {saving ? t("saving") : tc("save")}
              </Button>
            </div>
          )
        }
      />
    </div>
  );
}
