"use client";

import { useReducer } from "react";
import { BoundaryStep } from "@/components/garden-wizard/boundary-step";
import { LocateStep } from "@/components/garden-wizard/locate-step";
import { initialWizardState, wizardReducer } from "@/lib/garden-wizard/locate";
import type { GeoOrigin } from "@/lib/geo";
import type { MapsConfig } from "@/lib/maps/config";
import type { GridBed, GridDims } from "@/lib/v1-migration";
import { PlaceStep } from "./place-step";

/**
 * V1 link flow (R7.2): the new-garden wizard's step 1 (find the plot, outline
 * it) followed by placing the old grid. Same reducer and screens as
 * `NewGardenWizard`; its step 2 is the placement instead of the name form.
 * State lives on the client; one server call at the end writes everything.
 */
export function LinkV1Wizard({
  gardenId,
  grid,
  beds,
  existingOrigin,
  config,
}: {
  gardenId: string;
  grid: GridDims;
  beds: GridBed[];
  existingOrigin: GeoOrigin | null;
  /** Override for tests. */
  config?: MapsConfig | null;
}) {
  const [state, dispatch] = useReducer(wizardReducer, initialWizardState);

  if (state.step === 2 && state.boundary) {
    return (
      <PlaceStep
        gardenId={gardenId}
        ring={state.boundary}
        existingOrigin={existingOrigin}
        grid={grid}
        beds={beds}
        onBack={() => dispatch({ type: "back" })}
        config={config}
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
        config={config}
      />
    );
  }

  return (
    <LocateStep
      view={state.view}
      onViewChange={(view) => dispatch({ type: "view", view })}
      onAddress={(address) => dispatch({ type: "address", address })}
      onNext={() => dispatch({ type: "next" })}
      config={config}
    />
  );
}
