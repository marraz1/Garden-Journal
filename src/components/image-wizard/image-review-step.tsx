"use client";

import { ArrowLeftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createGardenFromImage } from "@/actions/garden-image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { GARDEN_ADDRESS_MAX, GARDEN_NAME_MAX } from "@/lib/garden-boundary";
import { formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import { uploadBackgroundImage } from "@/lib/background-upload";
import { formatCentimetres, formatMetres } from "@/lib/image-wizard/format";
import { assessImageOutline } from "@/lib/image-wizard/outline";
import {
  scaleOf,
  sizeOf,
  type ImageWizardState,
  type UploadedImage,
} from "@/lib/image-wizard/state";
import { submitImageGarden, type SubmitDeps } from "@/lib/image-wizard/submit";

/** Where a created garden lands (same as the map wizard). */
const PLAN_PATH = "/plan";

/** `errors.*` keys this form shows as they are; anything else becomes `generic`. */
const SHOWN_ERRORS = new Set([
  "boundaryInvalid",
  "boundaryTooSmall",
  "boundaryTooLarge",
  "boundaryTooFar",
  "ringOutsideImage",
  "backgroundUrlInvalid",
  "uploadQuotaExceeded",
  "backgroundScaleInvalid",
  "required",
  "tooLong",
  "signInRequired",
  "notFound",
  "forbidden",
  "generic",
]);

type FocusTarget = { to: "name" | "address" | "form"; tick: number };

const defaultDeps = (onUploaded: SubmitDeps["onUploaded"]): SubmitDeps => ({
  upload: (prepared, opts) => uploadBackgroundImage(prepared, opts),
  create: createGardenFromImage,
  onUploaded,
});

/**
 * Wizard step 4: name the garden, add an optional free-text address and
 * create it. The picture is uploaded now, at the last moment, then
 * `createGardenFromImage` is called; the server re-derives everything from the
 * outline, the scale and the uploaded URL. A ref guards against double submits
 * and stays on after success until the page navigates away.
 */
export function ImageReviewStep({
  state,
  userId,
  onName,
  onAddress,
  onUploaded,
  onBack,
  deps,
}: {
  state: ImageWizardState;
  userId: string;
  onName: (name: string) => void;
  onAddress: (address: string) => void;
  onUploaded: (uploaded: UploadedImage | null) => void;
  onBack: () => void;
  /** Override for tests; defaults to the real Blob upload and server action. */
  deps?: SubmitDeps;
}) {
  const t = useTranslations("imageWizard.review");
  const tg = useTranslations("gardenReview");
  const tw = useTranslations("gardenWizard");
  const tm = useTranslations("boundaryMetrics");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const ids = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const formErrRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const [phase, setPhase] = useState<"idle" | "uploading" | "creating">("idle");
  const [nameError, setNameError] = useState<"required" | "tooLong" | null>(null);
  const [addressError, setAddressError] = useState<"required" | "tooLong" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const pending = phase !== "idle";

  const name = state.name ?? tg("defaultName");
  const scale = scaleOf(state);
  const size = state.image ? sizeOf(state.image) : null;
  const assessment = useMemo(
    () => (size && scale?.ok ? assessImageOutline(state.ringPx, size, scale.frame.mpp) : null),
    [size, scale, state.ringPx],
  );

  useEffect(() => {
    if (!focus) return;
    (focus.to === "name"
      ? nameRef
      : focus.to === "address"
        ? addressRef
        : formErrRef
    ).current?.focus();
  }, [focus]);

  if (!state.image || !size || !scale?.ok || assessment?.status !== "ok" || !state.ringPx) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p role="alert" className="text-base text-destructive">
          {t("incomplete")}
        </p>
        <Button type="button" variant="outline" className="h-11 text-base" onClick={onBack}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          {tw("back")}
        </Button>
      </section>
    );
  }

  const metrics = formatMetrics(assessment, locale);
  const areaText = tm("area", { m2: metrics.areaM2, ares: metrics.ares });
  const points = state.ringPx.map((p) => `${p[0]},${p[1]}`).join(" ");
  const strokeW = Math.max(size.widthPx, size.heightPx) / 150;

  function fail(to: FocusTarget["to"]) {
    setFocus((f) => ({ to, tick: (f?.tick ?? 0) + 1 }));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setNameError(null);
    setAddressError(null);
    setFormError(null);
    setPhase(state.uploaded ? "creating" : "uploading");
    const result = await submitImageGarden(state, name, userId, deps ?? defaultDeps(onUploaded));
    if (result.ok) {
      // Stay locked: the user is leaving, a second tap must not create another garden.
      router.replace(PLAN_PATH);
      return;
    }
    if (result.field === "address") {
      setAddressError(result.error === "tooLong" ? "tooLong" : "required");
      fail("address");
    } else if (result.field === "name") {
      setNameError(result.error === "tooLong" ? "tooLong" : "required");
      fail("name");
    } else {
      // The stored file was refused: forget it so the retry uploads a fresh one.
      if (result.error === "backgroundUrlInvalid") onUploaded(null);
      setFormError(result.error);
      fail("form");
    }
    inFlight.current = false;
    setPhase("idle");
  }

  const formErrorText =
    formError === "wizardIncomplete"
      ? t("incomplete")
      : formError === "uploadFailed"
        ? t("uploadFailed")
        : tErr((formError && SHOWN_ERRORS.has(formError) ? formError : "generic") as "generic");

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base text-muted-foreground">{tw("stepOf", { n: 4, total: 4 })}</span>
        <div className="grid w-24 grid-cols-4 gap-1" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="h-1 rounded-full bg-primary" />
          ))}
        </div>
      </div>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>

      <div className="flex flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4">
        <svg
          viewBox={`0 0 ${size.widthPx} ${size.heightPx}`}
          role="img"
          aria-label={`${t("previewLabel")}. ${areaText}`}
          className="max-h-60 w-full rounded-2xl bg-muted"
        >
          <image href={state.image.previewUrl} width={size.widthPx} height={size.heightPx} />
          <polygon
            points={points}
            fill="none"
            stroke="white"
            strokeWidth={strokeW * 2}
            strokeLinejoin="round"
          />
          <polygon
            points={points}
            strokeLinejoin="round"
            className="fill-primary/25 stroke-primary"
            strokeWidth={strokeW}
          />
        </svg>
        <div className="flex flex-col gap-0.5">
          <p className="text-lg font-semibold">{areaText}</p>
          <p className="text-base text-muted-foreground">
            {t("summaryScale", {
              cm: formatCentimetres(scale.frame.mpp, locale),
              width: formatMetres(scale.frame.widthM, locale),
              height: formatMetres(scale.frame.heightM, locale),
            })}
          </p>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-name`} className="text-base">
            {tg("nameLabel")}
          </Label>
          <Input
            ref={nameRef}
            id={`${ids}-name`}
            value={name}
            maxLength={GARDEN_NAME_MAX * 2}
            autoComplete="off"
            disabled={pending}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={`${ids}-name-hint${nameError ? ` ${ids}-name-err` : ""}`}
            onChange={(e) => {
              onName(e.target.value);
              if (nameError) setNameError(null);
            }}
            className="h-11 text-base"
          />
          <p id={`${ids}-name-hint`} className="text-base text-muted-foreground">
            {t("nameHint")}
          </p>
          {nameError && (
            <p
              id={`${ids}-name-err`}
              role="alert"
              className="text-base font-medium text-destructive"
            >
              {tErr(nameError)}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-address`} className="text-base">
            {t("addressLabel")}
          </Label>
          <Input
            ref={addressRef}
            id={`${ids}-address`}
            aria-invalid={addressError ? true : undefined}
            value={state.address}
            maxLength={GARDEN_ADDRESS_MAX}
            autoComplete="off"
            disabled={pending}
            aria-describedby={`${ids}-address-hint${addressError ? ` ${ids}-address-err` : ""}`}
            onChange={(e) => {
              onAddress(e.target.value);
              if (addressError) setAddressError(null);
            }}
            className="h-11 text-base"
          />
          <p id={`${ids}-address-hint`} className="text-base text-muted-foreground">
            {t("addressHint")}
          </p>
          {addressError && (
            <p
              id={`${ids}-address-err`}
              role="alert"
              className="text-base font-medium text-destructive"
            >
              {tErr(addressError)}
            </p>
          )}
        </div>

        {formError && (
          <div
            ref={formErrRef}
            tabIndex={-1}
            role="alert"
            className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive outline-none"
          >
            {formErrorText}
          </div>
        )}

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 text-base"
            onClick={onBack}
            disabled={pending}
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            {tw("back")}
          </Button>
          <Button type="submit" className="h-11 flex-[2] text-base" disabled={pending}>
            {phase === "uploading"
              ? t("uploading")
              : phase === "creating"
                ? tg("creating")
                : tg("create")}
          </Button>
        </div>
        <p className="text-base text-muted-foreground">{tg("afterCreate")}</p>
      </form>
      <span className="sr-only" role="status" aria-live="polite">
        {phase === "uploading" ? t("uploading") : phase === "creating" ? tg("creating") : ""}
      </span>
    </section>
  );
}
