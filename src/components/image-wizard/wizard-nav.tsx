"use client";

import { ArrowLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { WIZARD_STEPS, type WizardStep } from "@/lib/image-wizard/state";

/** "Step n of 4" plus a progress bar. */
export function WizardNav({ step }: { step: WizardStep }) {
  const t = useTranslations("gardenWizard");
  const n = WIZARD_STEPS.indexOf(step) + 1;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-base text-muted-foreground">
        {t("stepOf", { n, total: WIZARD_STEPS.length })}
      </span>
      <div className="grid w-24 grid-cols-4 gap-1" aria-hidden>
        {WIZARD_STEPS.map((s, i) => (
          <span
            key={s}
            className={i < n ? "h-1 rounded-full bg-primary" : "h-1 rounded-full bg-border"}
          />
        ))}
      </div>
    </div>
  );
}

/** Back / Next row shared by the first three steps. */
export function WizardActions({
  onBack,
  onNext,
  nextDisabled,
}: {
  onBack?: () => void;
  onNext: () => void;
  nextDisabled?: boolean;
}) {
  const t = useTranslations("gardenWizard");
  return (
    <div className="flex gap-2">
      {onBack && (
        <Button type="button" variant="outline" className="h-11 flex-1 text-base" onClick={onBack}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          {t("back")}
        </Button>
      )}
      <Button
        type="button"
        className="h-11 flex-1 text-base"
        onClick={onNext}
        disabled={nextDisabled}
      >
        {t("next")}
      </Button>
    </div>
  );
}
