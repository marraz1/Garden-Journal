"use client";

import { ArrowLeftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createGardenFromMap } from "@/actions/gardens";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { GARDEN_NAME_MAX } from "@/lib/garden-boundary";
import {
  clipName,
  suggestFromAddress,
  validateGardenName,
  type GardenNameError,
} from "@/lib/garden-wizard/garden-name";
import { assessBoundary, formatMetrics } from "@/lib/garden-wizard/boundary-metrics";
import { plotPreview } from "@/lib/garden-wizard/plot-preview";
import type { LngLat } from "@/lib/geo";

/** Where a created garden lands. The first-run hint (V2-23) can hang off this later. */
const PLAN_PATH = "/plan";

/** Error keys this form can show as they are; anything else is reported as `generic`. */
const SHOWN_ERRORS = new Set([
  "boundaryInvalid",
  "boundaryTooSmall",
  "boundaryTooLarge",
  "boundaryTooFar",
  "required",
  "tooLong",
  "signInRequired",
  "notFound",
  "forbidden",
  "generic",
]);

type FocusTarget = { to: "name" | "form"; tick: number };

/**
 * Wizard step 2 (R1.7, R1.8): review the plot, name the garden, create it.
 *
 * - The preview is a static SVG of the ring: no second Maps load (billed), so
 *   there is no Google logo/attribution to keep visible on this step.
 * - The name is suggested from the address and stays editable. The typed name
 *   lives in the wizard state so Back and forth does not lose it.
 * - Creation is guarded by a ref as well as by the disabled button: two taps
 *   or Enter presses in the same tick must not create two gardens. After
 *   success the guard stays on until the page navigates away.
 */
export function ReviewStep({
  boundary,
  address,
  name: typedName,
  onNameChange,
  onBack,
}: {
  boundary: LngLat[] | null;
  address: string | null;
  /** Name the user typed, or null while the suggestion is untouched. */
  name: string | null;
  onNameChange: (name: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations("gardenReview");
  const tw = useTranslations("gardenWizard");
  const tm = useTranslations("boundaryMetrics");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const ids = useId();
  const nameId = `${ids}-name`;
  const hintId = `${ids}-hint`;
  const nameErrId = `${ids}-name-error`;

  const nameRef = useRef<HTMLInputElement>(null);
  const formErrRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [nameError, setNameError] = useState<GardenNameError | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusTarget | null>(null);

  const suggested = useMemo(() => {
    const s = suggestFromAddress(address);
    if (!s) return t("defaultName");
    if (s.kind === "place") return clipName(s.text);
    const street =
      locale === "lt" && s.locative ? `${s.stem} ${s.locative}` : `${s.stem} ${s.typeToken}`;
    return clipName(t("nameFromStreet", { street }));
  }, [address, locale, t]);
  const name = typedName ?? suggested;

  const assessment = useMemo(() => assessBoundary(boundary), [boundary]);
  const preview = useMemo(
    () => (assessment.status === "ok" ? plotPreview(boundary) : null),
    [assessment.status, boundary],
  );

  useEffect(() => {
    if (!focus) return;
    (focus.to === "name" ? nameRef.current : formErrRef.current)?.focus();
  }, [focus]);

  if (assessment.status !== "ok" || !boundary) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p role="alert" className="text-base text-destructive">
          {t("noBoundary")}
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

  function fail(to: FocusTarget["to"]) {
    setFocus((f) => ({ to, tick: (f?.tick ?? 0) + 1 }));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;

    const invalid = validateGardenName(name);
    if (invalid) {
      setNameError(invalid);
      setFormError(null);
      fail("name");
      return;
    }
    setNameError(null);
    setFormError(null);

    inFlight.current = true;
    setPending(true);
    try {
      const result = await createGardenFromMap({
        name,
        address,
        boundary: { type: "Polygon", coordinates: [boundary] },
      });
      if (result.ok) {
        // Stay locked: the user is leaving, a second tap must not create another garden.
        router.replace(PLAN_PATH);
        return;
      }
      const nameField = result.fieldErrors?.name?.[0];
      if (nameField) {
        setNameError(nameField === "tooLong" ? "tooLong" : "required");
        fail("name");
      } else {
        setFormError(SHOWN_ERRORS.has(result.error) ? result.error : "generic");
        fail("form");
      }
    } catch {
      // Network failure or a thrown server error: keep the form, let the user retry.
      setFormError("generic");
      fail("form");
    }
    inFlight.current = false;
    setPending(false);
  }

  function onNameInput(value: string) {
    onNameChange(value);
    if (nameError) setNameError(validateGardenName(value));
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base text-muted-foreground">{tw("stepOf", { n: 2, total: 2 })}</span>
        <div className="grid w-16 grid-cols-2 gap-1" aria-hidden>
          <span className="h-1 rounded-full bg-primary" />
          <span className="h-1 rounded-full bg-primary" />
        </div>
      </div>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>

      <div className="flex flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4">
        {preview && (
          <svg
            viewBox={`0 0 ${preview.width} ${preview.height}`}
            role="img"
            aria-label={`${t("previewLabel")}. ${areaText}`}
            className="h-48 w-full rounded-2xl bg-muted"
          >
            <polygon
              points={preview.points}
              strokeLinejoin="round"
              className="fill-primary/25 stroke-primary"
              strokeWidth={3}
            />
          </svg>
        )}
        <div className="flex flex-col gap-0.5">
          <p className="text-lg font-semibold">{areaText}</p>
          {address && (
            <p className="text-base text-muted-foreground">
              <span className="sr-only">{t("addressLabel")}: </span>
              {address}
            </p>
          )}
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId} className="text-base">
            {t("nameLabel")}
          </Label>
          <Input
            ref={nameRef}
            id={nameId}
            name="name"
            value={name}
            maxLength={GARDEN_NAME_MAX * 2}
            autoComplete="off"
            disabled={pending}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${hintId} ${nameErrId}` : hintId}
            onChange={(e) => onNameInput(e.target.value)}
            className="h-11 text-base"
          />
          <p id={hintId} className="text-base text-muted-foreground">
            {t("nameHint")}
          </p>
          {nameError && (
            <p id={nameErrId} role="alert" className="text-base font-medium text-destructive">
              {tErr(nameError)}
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
            {tErr(formError as Parameters<typeof tErr>[0])}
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
            {pending ? t("creating") : t("create")}
          </Button>
        </div>
        <p className="text-base text-muted-foreground">{t("afterCreate")}</p>
      </form>
      <span className="sr-only" role="status" aria-live="polite">
        {pending ? t("creating") : ""}
      </span>
    </section>
  );
}
