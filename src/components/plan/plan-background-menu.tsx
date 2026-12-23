"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Layers } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";

/** Layers menu (R3.2): picture on/off, veil strength and names. A garden with no picture only gets names. */
export function PlanBackgroundMenu({
  background,
  onBackgroundChange,
  veil,
  onVeilChange,
  showNames,
  onShowNamesChange,
  pictureless = false,
}: {
  background: boolean;
  onBackgroundChange: (on: boolean) => void;
  /** 0..100 */
  veil: number;
  onVeilChange: (value: number) => void;
  showNames: boolean;
  onShowNamesChange: (on: boolean) => void;
  /** No picture to switch off or veil: only the names switch is offered. */
  pictureless?: boolean;
}) {
  const t = useTranslations("planShell");
  const objectsT = useTranslations("planObjects");
  const namesId = useId();
  const switchId = useId();
  const sliderId = useId();
  const hintId = useId();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("backgroundMenuImage")}
          className="pointer-events-auto flex size-11 items-center justify-center rounded-[14px] border border-border/70 glass text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Layers className="size-5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-4 glass p-4 text-base">
        {!pictureless && (
          <div className="flex min-h-11 items-center justify-between gap-3">
            <label htmlFor={switchId} className="font-medium">
              {t("backgroundShowImage")}
            </label>
            <Switch id={switchId} checked={background} onCheckedChange={onBackgroundChange} />
          </div>
        )}
        <div className="flex min-h-11 items-center justify-between gap-3">
          <label htmlFor={namesId} className="font-medium">
            {objectsT("showNames")}
          </label>
          <Switch id={namesId} checked={showNames} onCheckedChange={onShowNamesChange} />
        </div>
        {!pictureless && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={sliderId} className="font-medium">
                {t("veilLabel")}
              </label>
              <span aria-hidden className="text-muted-foreground tabular-nums">
                {t("veilValue", { value: veil })}
              </span>
            </div>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={veil}
              disabled={!background}
              aria-describedby={hintId}
              aria-valuetext={t("veilValue", { value: veil })}
              onChange={(e) => onVeilChange(Number(e.target.value))}
              className="h-11 w-full accent-primary disabled:opacity-50"
            />
            <p id={hintId} className="text-base text-muted-foreground">
              {t("veilHintImage")}
            </p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
