"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { updateGardenSettings } from "@/actions/garden-settings";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GARDEN_ADDRESS_MAX, GARDEN_NAME_MAX } from "@/lib/garden-boundary";

/**
 * "General" section for V2 gardens: name, address and the default map
 * brightness (`map_veil`). No grid or area fields: the area comes from the
 * boundary. Field values live in state, so a failed save never clears them.
 */
export function GeneralSettingsForm({
  gardenId,
  defaults,
}: {
  gardenId: string;
  defaults: { name: string; address: string | null; mapVeil: number };
}) {
  const t = useTranslations("gardenSettings");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const submitting = useRef(false);
  const [name, setName] = useState(defaults.name);
  const [address, setAddress] = useState(defaults.address ?? "");
  const [veil, setVeil] = useState(defaults.mapVeil);
  const [error, setError] = useState<{ key: string; fields: Record<string, string[]> } | null>(
    null,
  );

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    startTransition(async () => {
      try {
        const result = await updateGardenSettings(gardenId, {
          name,
          address,
          mapVeil: veil,
        });
        if (!result.ok) {
          setError({ key: result.error, fields: result.fieldErrors ?? {} });
          toast.error(tErr(result.error));
          return;
        }
        setError(null);
        toast.success(t("saved"));
        router.refresh();
      } catch {
        setError({ key: "generic", fields: {} });
        toast.error(tErr("generic"));
      } finally {
        submitting.current = false;
      }
    });
  }

  const nameError = error?.fields.name?.[0];
  const addressError = error?.fields.address?.[0];

  return (
    <form
      onSubmit={onSubmit}
      aria-labelledby="general-title"
      className="flex max-w-md flex-col gap-5"
    >
      <h2 id="general-title" className="text-xl font-semibold">
        {t("generalTitle")}
      </h2>

      <div className="flex flex-col gap-2">
        <Label htmlFor="gs-name" className="text-base font-medium">
          {t("name")}
        </Label>
        <Input
          id="gs-name"
          required
          maxLength={GARDEN_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "gs-name-err" : undefined}
          className="h-11 text-base"
        />
        {nameError && (
          <p id="gs-name-err" className="text-base text-destructive">
            {tErr(nameError === "tooLong" ? "tooLong" : "required")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="gs-address" className="text-base font-medium">
          {`${t("address")} (${tc("optional")})`}
        </Label>
        <Input
          id="gs-address"
          maxLength={GARDEN_ADDRESS_MAX}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          aria-invalid={addressError ? true : undefined}
          aria-describedby={addressError ? "gs-address-err" : undefined}
          className="h-11 text-base"
        />
        {addressError && (
          <p id="gs-address-err" className="text-base text-destructive">
            {tErr(addressError === "tooLong" ? "tooLong" : "required")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="gs-veil" className="text-base font-medium">
          {t("veilLabel", { value: veil })}
        </Label>
        <input
          id="gs-veil"
          type="range"
          min={0}
          max={100}
          step={5}
          value={veil}
          onChange={(e) => setVeil(Number(e.target.value))}
          aria-describedby="gs-veil-hint"
          className="h-11 w-full accent-primary"
        />
        <p id="gs-veil-hint" className="text-base text-muted-foreground">
          {t("veilHint")}
        </p>
      </div>

      <Button type="submit" size="touch" disabled={pending} aria-busy={pending}>
        {pending ? t("saving") : tc("save")}
      </Button>
    </form>
  );
}
