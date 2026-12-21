"use client";

import { useReducer } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { initialWizardState, wizardReducer } from "@/lib/garden-wizard/locate";
import { BoundaryStep } from "./boundary-step";
import { LocateStep } from "./locate-step";

/**
 * Two-step new-garden wizard. All state lives here on the client (no grid or
 * size fields). Step 1 has two parts: 1a locate the plot, 1b outline it.
 * Step 2 (review, name, create) is delivered by later stories and is a stub
 * until then.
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

  if (state.part === "boundary") {
    return (
      <BoundaryStep
        view={state.view}
        boundary={state.boundary}
        onBoundaryChange={(ring) => dispatch({ type: "boundary", ring })}
        onBack={() => dispatch({ type: "back" })}
        onNext={() => dispatch({ type: "next" })}
      />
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
