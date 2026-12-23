"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { discardPendingBackground } from "@/actions/garden-image";
import { imageWizardReducer, initialImageWizardState, scaleOf } from "@/lib/image-wizard/state";
import type { ReferenceLine, ScaleMode } from "@/lib/image-wizard/scale";
import type { PixelPoint } from "@/lib/image-plan";
import type { PreparedBackground } from "@/lib/images";
import { ImageReviewStep } from "./image-review-step";
import { ImageStep } from "./image-step";
import { OutlineStep } from "./outline-step";
import { ScaleStep } from "./scale-step";

/**
 * New-garden wizard on an uploaded picture: image -> scale -> outline ->
 * review. All state
 * lives in one reducer here, so Back and forward keep the picture, the scale
 * inputs and the outline. `userId` only builds the upload path; the server
 * re-derives identity from the session.
 */
export function NewImageGardenWizard({ userId }: { userId: string }) {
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
      <ImageReviewStep
        state={state}
        userId={userId}
        onName={(name) => dispatch({ type: "name", name })}
        onAddress={(address) => dispatch({ type: "address", address })}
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
