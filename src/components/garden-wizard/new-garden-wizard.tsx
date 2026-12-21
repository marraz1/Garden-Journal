"use client";

import { useReducer } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { initialWizardState, wizardReducer } from "@/lib/garden-wizard/locate";
import { LocateStep } from "./locate-step";

/**
 * Two-step new-garden wizard. All state lives here on the client (no grid or
 * size fields); step 1 is the locate map, step 2 (boundary review, name,
 * create) is delivered by later stories and is a stub until then.
 */
export function NewGardenWizard() {
  const t = useTranslations("gardenWizard");
  const [state, dispatch] = useReducer(wizardReducer, initialWizardState);

  if (state.step === 2) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
        <span className="text-base text-muted-foreground">{t("stepOf", { n: 2, total: 2 })}</span>
        <h1 className="text-2xl font-semibold">{t("step2Title")}</h1>
        <p className="text-base text-muted-foreground">{t("step2Pending")}</p>
        <Button
          type="button"
          variant="outline"
          className="h-11 text-base"
          onClick={() => dispatch({ type: "back" })}
        >
          {t("back")}
        </Button>
      </section>
    );
  }

  return (
    <LocateStep
      view={state.view}
      onViewChange={(view) => dispatch({ type: "view", view })}
      onAddress={(address) => dispatch({ type: "address", address })}
      onNext={() => dispatch({ type: "next" })}
    />
  );
}
