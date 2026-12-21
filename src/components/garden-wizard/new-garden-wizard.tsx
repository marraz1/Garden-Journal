"use client";

import { useReducer } from "react";
import { initialWizardState, wizardReducer } from "@/lib/garden-wizard/locate";
import { BoundaryStep } from "./boundary-step";
import { LocateStep } from "./locate-step";
import { ReviewStep } from "./review-step";

/**
 * Two-step new-garden wizard. All state lives here on the client (no grid or
 * size fields). Step 1 has two parts: 1a locate the plot, 1b outline it.
 * Step 2 (review, name, create) is `ReviewStep`.
 */
export function NewGardenWizard() {
  const [state, dispatch] = useReducer(wizardReducer, initialWizardState);

  if (state.step === 2) {
    return (
      <ReviewStep
        boundary={state.boundary}
        address={state.address}
        name={state.name}
        onNameChange={(name) => dispatch({ type: "name", name })}
        onBack={() => dispatch({ type: "back" })}
      />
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
