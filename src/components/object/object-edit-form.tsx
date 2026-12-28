"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { updateObject } from "@/actions/objects";
import { SpeciesCombobox, type Species } from "@/components/object/species-combobox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import {
  buildPatch,
  DIAMETER_MAX_M,
  DIAMETER_MIN_M,
  isEmptyPatch,
  kindOptions,
  kindSelectable,
  NAME_MAX,
  parseDiameter,
  parsePlantedYear,
  PLANTED_YEAR_MIN,
  VARIETY_MAX,
  type FieldError,
} from "@/lib/object-edit";
import { kindAllowsCatalog } from "@/lib/object-input";
import type { ObjectEditData } from "@/lib/queries/object-edit";
import type { ObjectKind } from "@/db/schema";

/** Error keys shown as they are; anything else is reported as `generic`. */
const SHOWN_ERRORS = new Set([
  "objectInvalid",
  "objectKindLocked",
  "notFound",
  "forbidden",
  "signInRequired",
  "generic",
]);

type Field = "name" | "variety" | "year" | "diameter";
type Errors = Partial<Record<Field, FieldError>>;

/**
 * Object edit form (V2-25, R5.5). Everything the user typed stays in state on
 * any error. Only changed fields are sent (`buildPatch`), and `updateObject`
 * re-validates all of it on the server.
 */
export function ObjectEditForm({
  gardenId,
  data,
  maxYear,
}: {
  gardenId: string;
  data: ObjectEditData;
  maxYear: number;
}) {
  const t = useTranslations("objectEdit");
  const tKinds = useTranslations("objectKinds");
  const tErr = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const ids = useId();
  const fieldId = (f: Field) => `${ids}-${f}`;
  const errId = (f: Field) => `${ids}-${f}-error`;

  const [kind, setKind] = useState<ObjectKind>(data.kind);
  const [name, setName] = useState(data.name ?? "");
  const [species, setSpecies] = useState<Species | null>(
    data.catalogId && data.catalogName
      ? { id: data.catalogId, name: data.catalogName, latinName: data.catalogLatinName }
      : null,
  );
  const [variety, setVariety] = useState(data.variety ?? "");
  const [year, setYear] = useState(data.plantedYear ? String(data.plantedYear) : "");
  const [diameter, setDiameter] = useState(data.diameterM);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [focus, setFocus] = useState<{ to: Field | "form"; tick: number } | null>(null);
  const formErrRef = useRef<HTMLParagraphElement>(null);

  const planted = kindAllowsCatalog(kind);
  const hasDiameter = data.geometryType === "point";
  const options = kindOptions(data.kind, data.geometryType);
  const kindLocked = data.kind === "bed";

  useEffect(() => {
    if (!focus) return;
    const el =
      focus.to === "form" ? formErrRef.current : document.getElementById(fieldId(focus.to));
    el?.focus();
    // fieldId is derived from a stable id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  function requestFocus(to: Field | "form") {
    setFocus((f) => ({ to, tick: (f?.tick ?? 0) + 1 }));
  }

  function validate(): { errors: Errors; year: number | null; diameter: number | null } {
    const found: Errors = {};
    if (name.trim().length > NAME_MAX) found.name = "tooLong";
    let yearValue: number | null = null;
    let diameterValue: number | null = null;
    if (planted) {
      if (variety.trim().length > VARIETY_MAX) found.variety = "tooLong";
      const y = parsePlantedYear(year, maxYear);
      if (y.ok) yearValue = y.value;
      else found.year = y.error;
    }
    if (hasDiameter) {
      const d = parseDiameter(diameter);
      // A stored point always has a size: clearing the field is an error, not "keep the old one".
      if (d.ok && d.value === null && data.diameterM !== "") found.diameter = "invalid";
      else if (d.ok) diameterValue = d.value;
      else found.diameter = d.error;
    }
    return { errors: found, year: yearValue, diameter: diameterValue };
  }

  function currentPatch(checked: { year: number | null; diameter: number | null }) {
    return buildPatch(
      {
        kind: data.kind,
        name: data.name,
        catalogId: data.catalogId,
        variety: data.variety,
        plantedYear: data.plantedYear,
        diameterM: hasDiameter && data.diameterM ? Number(data.diameterM) : null,
      },
      {
        kind,
        name,
        catalogId: species?.id ?? null,
        variety,
        plantedYear: checked.year,
        diameterM: checked.diameter,
      },
    );
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    const checked = validate();
    setErrors(checked.errors);
    setFormError(null);
    const first = (["name", "variety", "year", "diameter"] as const).find((f) => checked.errors[f]);
    if (first) {
      requestFocus(first);
      return;
    }
    if (isEmptyPatch(currentPatch(checked))) {
      // Nothing to save: behave as a successful save without a write.
      router.push(`/objects/${data.id}`);
      return;
    }
    // A type change rewrites what the object is, so it is confirmed first.
    if (kind !== data.kind) setConfirming(true);
    else void save();
  }

  async function save() {
    if (inFlight.current) return;
    const checked = validate();
    inFlight.current = true;
    setPending(true);
    setConfirming(false);
    try {
      const result = await updateObject(gardenId, data.id, currentPatch(checked));
      if (result.ok) {
        toast.success(t("saved"));
        router.push(`/objects/${data.id}`);
        router.refresh();
        return; // Stay locked while navigating away.
      }
      const fe = result.fieldErrors ?? {};
      const serverErrors: Errors = {};
      if (fe.plantedYear) serverErrors.year = "outOfRange";
      if (fe.diameter) serverErrors.diameter = "invalid";
      if (Object.keys(serverErrors).length > 0) {
        setErrors(serverErrors);
        requestFocus(serverErrors.year ? "year" : "diameter");
      } else {
        setFormError(SHOWN_ERRORS.has(result.error) ? result.error : "generic");
        requestFocus("form");
      }
    } catch {
      // Network failure: the form keeps everything the user typed.
      setFormError("generic");
      requestFocus("form");
    }
    inFlight.current = false;
    setPending(false);
  }

  const errorText = (f: Field): string | null => {
    const e = errors[f];
    if (!e) return null;
    if (f === "name") return t("nameTooLong", { max: NAME_MAX });
    if (f === "variety") return t("varietyTooLong", { max: VARIETY_MAX });
    if (f === "year")
      return e === "outOfRange"
        ? t("yearRange", { min: PLANTED_YEAR_MIN, max: maxYear })
        : t("yearInvalid");
    return e === "outOfRange"
      ? t("diameterRange", { min: DIAMETER_MIN_M, max: DIAMETER_MAX_M })
      : t("diameterInvalid");
  };
  const fieldProps = (f: Field, hint?: string) => ({
    id: fieldId(f),
    "aria-invalid": errors[f] ? true : undefined,
    "aria-describedby": [errors[f] ? errId(f) : null, hint].filter(Boolean).join(" ") || undefined,
  });
  const fieldError = (f: Field) =>
    errors[f] ? (
      <p id={errId(f)} role="alert" className="text-base text-destructive">
        {errorText(f)}
      </p>
    ) : null;

  const statusText: Record<string, string> = {
    needsArea: t("needsArea"),
    needsPoint: t("needsPoint"),
    needsLine: t("needsLine"),
    locked: t("kindUnavailable"),
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor={fieldId("name")}>{t("nameLabel")}</Label>
        <Input
          {...fieldProps("name")}
          className="h-11"
          value={name}
          placeholder={t("namePlaceholder")}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
        {fieldError("name")}
      </div>

      {planted && (
        <>
          <SpeciesCombobox value={species} onChange={setSpecies} locale={locale} />

          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId("variety")}>{t("varietyLabel")}</Label>
            <Input
              {...fieldProps("variety")}
              className="h-11"
              value={variety}
              autoComplete="off"
              onChange={(e) => setVariety(e.target.value)}
            />
            {fieldError("variety")}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId("year")}>{t("yearLabel")}</Label>
            <Input
              {...fieldProps("year", `${ids}-year-hint`)}
              className="h-11"
              inputMode="numeric"
              autoComplete="off"
              placeholder={String(maxYear)}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
            <p id={`${ids}-year-hint`} className="text-base text-muted-foreground">
              {t("yearHint", { min: PLANTED_YEAR_MIN, max: maxYear })}
            </p>
            {fieldError("year")}
          </div>
        </>
      )}

      {hasDiameter && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId("diameter")}>{t("diameterLabel")}</Label>
          <div className="flex items-center gap-2">
            <Input
              {...fieldProps("diameter", `${ids}-diameter-hint`)}
              className="h-11 flex-1"
              inputMode="decimal"
              autoComplete="off"
              value={diameter}
              onChange={(e) => setDiameter(e.target.value)}
            />
            <span className="text-base text-muted-foreground" aria-hidden>
              {t("unitM")}
            </span>
          </div>
          <p id={`${ids}-diameter-hint`} className="text-base text-muted-foreground">
            {t("diameterHint", { min: DIAMETER_MIN_M, max: DIAMETER_MAX_M })}
          </p>
          {fieldError("diameter")}
        </div>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-medium">{t("kindLabel")}</legend>
        {kindLocked ? (
          <p className="text-base">
            <span className="font-medium">{tKinds(data.kind)}</span>
            <span className="block text-base text-muted-foreground">{t("kindLocked")}</span>
          </p>
        ) : (
          options.map(({ kind: k, status }) => {
            const Icon = OBJECT_CATALOG[k].icon;
            const selectable = kindSelectable(status);
            const noteId = `${ids}-kind-${k}-note`;
            return (
              <label
                key={k}
                className={`flex min-h-11 items-center gap-3 rounded-2xl border px-3 py-2 ${
                  kind === k ? "border-primary bg-primary/10" : "border-border/70 bg-card"
                } ${selectable ? "cursor-pointer" : "opacity-60"}`}
              >
                <input
                  type="radio"
                  name={`${ids}-kind`}
                  value={k}
                  checked={kind === k}
                  disabled={!selectable}
                  aria-describedby={selectable ? undefined : noteId}
                  onChange={() => setKind(k)}
                  className="size-5 accent-primary"
                />
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 text-base">
                  {tKinds(k)}
                  {!selectable && (
                    <span id={noteId} className="block text-base text-muted-foreground">
                      {statusText[status]}
                    </span>
                  )}
                </span>
              </label>
            );
          })
        )}
      </fieldset>

      {formError && (
        <p
          ref={formErrRef}
          tabIndex={-1}
          role="alert"
          className="rounded-2xl border border-destructive/40 p-3 text-base text-destructive outline-none"
        >
          {tErr(formError as "generic")}
        </p>
      )}

      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="flex-1 text-base"
          disabled={pending}
          onClick={() => router.push(`/objects/${data.id}`)}
        >
          {tc("cancel")}
        </Button>
        <Button type="submit" size="touch" className="flex-1 text-base" disabled={pending}>
          {pending ? t("saving") : tc("save")}
        </Button>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription className="text-base">
              {t("confirmBody", { from: tKinds(data.kind), to: tKinds(kind) })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="touch"
              className="text-base"
              onClick={() => setConfirming(false)}
            >
              {tc("cancel")}
            </Button>
            <Button type="button" size="touch" className="text-base" onClick={() => void save()}>
              {t("confirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
