"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { discardPendingBackground } from "@/actions/garden-image";
import { imageWizardReducer, initialImageWizardState, scaleOf } from "@/lib/image-wizard/state";
import type { ReferenceLine, ScaleMode } from "@/lib/image-wizard/scale";
import type { PixelPoint } from "@/lib/image-plan";
import type { PreparedBackground } from "@/lib/images";
import type { GridBed, GridDims } from "@/lib/v1-migration";
import { ImageStep } from "./image-step";
import { LinkV1ImagePlaceStep } from "./link-v1-image-place-step";
import { OutlineStep } from "./outline-step";
import { ScaleStep } from "./scale-step";

/**
 * V1 link flow on a picture (IMG-09): picture -> scale -> outline -> place the
 * old grid. Same reducer and first three screens as `NewImageGardenWizard`;
 * its fourth step ("review" in the reducer, which only names the garden) is the
 * placement here.
 * `userId` only builds the upload path; the server re-derives identity.
 */
export function LinkV1ImageWizard({
  gardenId,
  userId,
  grid,
  beds,
}: {
  gardenId: string;
  userId: string;
  grid: GridDims;
  beds: GridBed[];
}) {
  const [state, dispatch] = useReducer(imageWizardReducer, initialImageWizardState);

  // Object URLs of replaced pictures (and of the last one on unmount) are released.
  const previous = useRef<PreparedBackground | null>(null);
  useEffect(() => {
    const old = previous.current;
    if (old && old !== state.image) URL.revokeObjectURL(old.previewUrl);
    previous.current = state.image;
  }, [state.image]);
  useEffect(
    () => () => {
      if (previous.current) URL.revokeObjectURL(previous.current.previewUrl);
    },
    [],
  );

  const back = useCallback(() => dispatch({ type: "back" }), []);
  const next = useCallback(() => dispatch({ type: "next" }), []);
  const onRing = useCallback((ring: PixelPoint[]) => dispatch({ type: "ring", ring }), []);
  const onLine = useCallback((line: ReferenceLine) => dispatch({ type: "line", line }), []);

  const scale = scaleOf(state);

  if (state.step === "review") {
    return (
      <LinkV1ImagePlaceStep
        gardenId={gardenId}
        state={state}
        userId={userId}
        grid={grid}
        beds={beds}
        onUploaded={(uploaded) => dispatch({ type: "uploaded", uploaded })}
        onBack={back}
      />
    );
  }

  if (state.step === "outline" && state.image && scale?.ok) {
    return (
      <OutlineStep
        image={state.image}
        mpp={scale.frame.mpp}
        ringPx={state.ringPx}
        onRing={onRing}
        onBack={back}
        onNext={next}
      />
    );
  }

  if (state.step === "scale" && state.image && scale) {
    return (
      <ScaleStep
        image={state.image}
        mode={state.mode}
        line={state.line}
        lengthText={state.lengthText}
        widthText={state.widthText}
        scale={scale}
        onMode={(mode: ScaleMode) => dispatch({ type: "mode", mode })}
        onLine={onLine}
        onLength={(text) => dispatch({ type: "length", text })}
        onWidth={(text) => dispatch({ type: "width", text })}
        onBack={back}
        onNext={next}
      />
    );
  }

  return (
    <ImageStep
      image={state.image}
      onImage={(image) => {
        // A picture uploaded for a failed save is now orphaned: drop it (best effort).
        if (state.uploaded) void discardPendingBackground(state.uploaded).catch(() => {});
        dispatch({ type: "image", image });
      }}
      onNext={next}
    />
  );
}
