"use client";

import { ArrowLeftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { discardPendingBackground, updateGardenBackground } from "@/actions/garden-image";
import { ImageStep } from "@/components/image-wizard/image-step";
import { ScaleStep } from "@/components/image-wizard/scale-step";
import { Button } from "@/components/ui/button";
import { uploadBackgroundImage } from "@/lib/background-upload";
import { uploadErrorKey } from "@/lib/upload-errors";
import type { LngLat } from "@/lib/geo";
import {
  backgroundPayload,
  currentWidthText,
  outlineFitsNewFrame,
  scaleChanged,
  type StoredImage,
} from "@/lib/image-settings";
import { clampPixel } from "@/lib/image-wizard/outline";
import { formatCentimetres, formatMetres } from "@/lib/image-wizard/format";
import {
  defaultReferenceLine,
  resolveScale,
  type ReferenceLine,
  type ScaleMode,
} from "@/lib/image-wizard/scale";
import type { PreparedBackground } from "@/lib/images";
import { useModalInert } from "./use-modal-inert";

type Step = "image" | "scale" | "confirm";

/** `errors.*` keys shown as they are; anything else becomes `generic`. */
const SHOWN_ERRORS = new Set([
  "backgroundTooSmall",
  "backgroundUrlInvalid",
  "backgroundScaleInvalid",
  "notImageGarden",
  "signInRequired",
  "notFound",
  "forbidden",
  "generic",
]);

/**
 * Pinned action row of every step: Cancel (first step) or Back, and the primary
 * action. While a discard prompt is open it takes the row's place.
 */
function FooterRow({
  discard,
  saving,
  onCancel,
  onBack,
  nextLabel,
  onNext,
  nextOk,
}: {
  discard: ReactNode;
  saving: boolean;
  onCancel: () => void;
  onBack?: () => void;
  nextLabel: string;
  onNext: () => void;
  nextOk: boolean;
}) {
  const tc = useTranslations("common");
  const tg = useTranslations("gardenWizard");
  if (discard) return <>{discard}</>;
  return (
    <div className="flex gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11 flex-1 text-base"
        onClick={onBack ?? onCancel}
        disabled={saving}
      >
        {onBack ? (
          <>
            <ArrowLeftIcon className="size-4" aria-hidden />
            {tg("back")}
          </>
        ) : (
          tc("cancel")
        )}
      </Button>
      <Button
        type="button"
        className="h-11 flex-1 text-base"
        onClick={onNext}
        disabled={!nextOk || saving}
        aria-busy={saving}
      >
        {nextLabel}
      </Button>
    </div>
  );
}

/**
 * Full-screen "Change scale" / "Replace picture" for an image garden's
 * Settings, built from the wizard's own steps. `replace` starts at the picture
 * picker (a new picture needs a new scale); otherwise it starts at the scale
 * with the current width prefilled and the stored file is reused.
 *
 * A last step warns that objects keep their metre positions while the picture
 * re-centres, and only its Save writes. The new file is uploaded at that
 * moment (so abandoning earlier leaves nothing in blob storage) and kept in
 * state if the server then refuses, so a retry does not upload twice. The old
 * file is removed by `updateGardenBackground`, best-effort, after commit.
 */
export function ImageBackgroundSheet({
  gardenId,
  userId,
  image,
  src,
  ring,
  replace,
  onClose,
}: {
  gardenId: string;
  userId: string;
  image: StoredImage;
  /** The normalised picture URL of the stored image, or null if it could not be shown. */
  src: string | null;
  /** The stored outline, to tell early whether a new scale would push it off the picture. */
  ring: LngLat[] | null;
  replace: boolean;
  /** `saved` is true after a successful save (the page refreshes itself). */
  onClose: (saved: boolean) => void;
}) {
  const t = useTranslations("gardenSettings");
  const tc = useTranslations("common");
  const tg = useTranslations("gardenWizard");
  const tErr = useTranslations("errors");
  const tScale = useTranslations("imageWizard.scale");
  const tReview = useTranslations("imageWizard.review");
  const tImage = useTranslations("imageWizard.image");
  const locale = useLocale();

  const [step, setStep] = useState<Step>(replace ? "image" : "scale");
  const [picked, setPicked] = useState<PreparedBackground | null>(null);
  const [uploaded, setUploaded] = useState<{ url: string; pathname: string } | null>(null);
  const [mode, setMode] = useState<ScaleMode>(replace ? "line" : "width");
  const [line, setLine] = useState<ReferenceLine | null>(() =>
    replace ? null : defaultReferenceLine({ widthPx: image.widthPx, heightPx: image.heightPx }),
  );
  const [lengthText, setLengthText] = useState("");
  const [widthText, setWidthText] = useState(() =>
    replace ? "" : currentWidthText(image, image.mpp),
  );
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useModalInert(dialogRef);
  useEffect(() => titleRef.current?.focus(), []);

  // Object URLs of replaced pictures (and of the last one on unmount) are released.
  const lastPicked = useRef<PreparedBackground | null>(null);
  useEffect(() => {
    const old = lastPicked.current;
    if (old && old !== picked) URL.revokeObjectURL(old.previewUrl);
    lastPicked.current = picked;
  }, [picked]);
  useEffect(
    () => () => {
      if (lastPicked.current) URL.revokeObjectURL(lastPicked.current.previewUrl);
    },
    [],
  );

  // What the scale step draws and measures: the new picture, or the stored one.
  const shown = useMemo(() => {
    if (replace) return picked;
    return src ? { previewUrl: src, widthPx: image.widthPx, heightPx: image.heightPx } : null;
  }, [replace, picked, src, image.widthPx, image.heightPx]);

  const size = useMemo(
    () => (shown ? { widthPx: shown.widthPx, heightPx: shown.heightPx } : null),
    [shown],
  );
  const scale = useMemo(
    () => (size ? resolveScale({ mode, size, line, lengthText, widthText }) : null),
    [size, mode, line, lengthText, widthText],
  );
  const mpp = scale?.ok ? scale.frame.mpp : null;
  // No readable outline means nothing to push off the new picture.
  const fits =
    mpp !== null && size !== null && (ring === null || outlineFitsNewFrame(ring, size, mpp));
  const changed = replace || (mpp !== null && scaleChanged(image.mpp, mpp));
  const canContinue = mpp !== null && fits && changed;

  const title = replace ? t("replaceTitle") : t("scaleTitle");

  function onImage(next: PreparedBackground) {
    // A different picture invalidates everything measured on the old one.
    setPicked(next);
    // A picture uploaded for a failed save is now orphaned: drop it (best effort).
    if (uploaded) void discardPendingBackground(uploaded).catch(() => {});
    setUploaded(null);
    setLine(defaultReferenceLine({ widthPx: next.widthPx, heightPx: next.heightPx }));
    setMode("line");
    setLengthText("");
    setWidthText("");
    setError(null);
  }

  function onLine(next: ReferenceLine) {
    if (!size) return;
    setLine({ a: clampPixel(next.a, size), b: clampPixel(next.b, size) });
  }

  // Replace needs a picture before it may continue; the scale step needs a valid scale.
  const dirty = replace ? picked !== null : changed && mpp !== null;
  function requestCancel() {
    if (savingRef.current) return;
    if (!dirty) onClose(false);
    else setConfirmDiscard(true);
  }

  async function save() {
    if (savingRef.current || !shown || !size || mpp === null || !canContinue) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      let file: { url: string; pathname: string } | null = null;
      if (replace) {
        if (!picked) return;
        file = uploaded;
        if (!file) {
          try {
            const up = await uploadBackgroundImage(picked, { userId, gardenId });
            file = { url: up.url, pathname: up.pathname };
            setUploaded(file);
          } catch (uploadError) {
            setError(uploadErrorKey(uploadError));
            return;
          }
        }
      } else {
        if (!image.src || !image.pathname) {
          setError("backgroundUrlInvalid");
          return;
        }
        file = { url: image.src, pathname: image.pathname };
      }
      const result = await updateGardenBackground(gardenId, backgroundPayload(file, size, mpp));
      if (!result.ok) {
        // The stored file was refused: forget it so the retry uploads a fresh one.
        if (replace && result.error === "backgroundUrlInvalid") setUploaded(null);
        setError(SHOWN_ERRORS.has(result.error) ? result.error : "generic");
        return;
      }
      toast.success(replace ? t("pictureSaved") : t("scaleSaved"));
      onClose(true);
    } catch {
      setError("generic");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const discardRow = (
    <div role="alertdialog" aria-labelledby="discard-background" className="flex flex-col gap-3">
      <p id="discard-background" className="text-base font-medium">
        {t("discardChanges")}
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
  );

  const header = (
    <h2 ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
      {title}
    </h2>
  );

  const errorText = error === "uploadFailed" ? tReview("uploadFailed") : error ? tErr(error) : null;

  let body;
  if (step === "image") {
    body = (
      <ImageStep
        image={picked}
        onImage={onImage}
        nav={header}
        footer={
          <FooterRow
            discard={confirmDiscard ? discardRow : null}
            saving={saving}
            onCancel={requestCancel}
            nextLabel={tg("next")}
            onNext={() => setStep("scale")}
            nextOk={picked !== null}
          />
        }
      />
    );
  } else if (step === "scale" && shown && size && scale) {
    body = (
      <ScaleStep
        image={shown}
        mode={mode}
        line={line}
        lengthText={lengthText}
        widthText={widthText}
        scale={scale}
        onMode={setMode}
        onLine={onLine}
        onLength={setLengthText}
        onWidth={setWidthText}
        className="mb-0 h-full min-h-0 md:mb-0"
        nav={header}
        hideTitle
        notice={
          <>
            {scale.ok && !fits && (
              <p
                role="alert"
                className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
              >
                {tErr("backgroundTooSmall")}
              </p>
            )}
            {scale.ok && fits && !changed && (
              <p className="text-base text-muted-foreground">{t("scaleUnchanged")}</p>
            )}
          </>
        }
        footer={
          <FooterRow
            discard={confirmDiscard ? discardRow : null}
            saving={saving}
            onCancel={requestCancel}
            onBack={replace ? () => setStep("image") : undefined}
            nextLabel={tg("next")}
            onNext={() => setStep("confirm")}
            nextOk={canContinue}
          />
        }
      />
    );
  } else if (step === "confirm" && mpp !== null && size) {
    const frameW = size.widthPx * mpp;
    const frameH = size.heightPx * mpp;
    body = (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {/* The picture the warning is about, so the area above the panel is not empty. */}
        <div
          data-testid="confirm-preview"
          className="relative min-h-24 flex-1 overflow-hidden rounded-3xl bg-muted"
        >
          {/* A blob: or stored-picture URL; next/image cannot optimise it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={shown?.previewUrl}
            alt={tImage("previewLabel")}
            className="absolute inset-0 size-full object-contain"
          />
        </div>
        <div className="flex max-h-[65%] flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl short:p-3">
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
            {header}
            <p
              role="note"
              className="rounded-2xl border border-harvest/40 bg-harvest/10 p-3 text-base font-medium"
            >
              {t("warnObjects")}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-base text-muted-foreground">
              <li>{t("warnLawn")}</li>
              {replace && <li>{t("warnOldPicture")}</li>}
            </ul>
            <p className="text-base font-semibold" data-testid="confirm-scale">
              {tScale("result", {
                width: formatMetres(frameW, locale),
                height: formatMetres(frameH, locale),
                cm: formatCentimetres(mpp, locale),
              })}
            </p>
            {errorText && (
              <p
                role="alert"
                className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
              >
                {errorText}
              </p>
            )}
          </div>
          <FooterRow
            discard={confirmDiscard ? discardRow : null}
            saving={saving}
            onCancel={requestCancel}
            onBack={() => setStep("scale")}
            nextLabel={saving ? t("saving") : tc("save")}
            onNext={() => void save()}
            nextOk={canContinue}
          />
        </div>
      </div>
    );
  } else {
    body = null;
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          if (confirmDiscard) setConfirmDiscard(false);
          else requestCancel();
        }
      }}
    >
      {body}
    </div>
  );
}
