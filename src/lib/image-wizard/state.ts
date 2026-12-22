/**
 * State machine of the image-based new-garden wizard (image -> scale ->
 * outline -> review). Pure: no React, no Google. Everything the user entered
 * lives here, so Back and forward never lose the image, the scale inputs or
 * the outline.
 */
import type { PreparedBackground } from "@/lib/images";
import type { PixelPoint } from "@/lib/image-plan";
import { assessImageOutline, clampPixel, MAX_CORNERS, seedRingPx } from "./outline";
import {
  defaultReferenceLine,
  resolveScale,
  type ReferenceLine,
  type ScaleMode,
  type ScaleResolution,
} from "./scale";

export const WIZARD_STEPS = ["image", "scale", "outline", "review"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export interface UploadedImage {
  url: string;
  pathname: string;
}

export interface ImageWizardState {
  step: WizardStep;
  image: PreparedBackground | null;
  /** Set once the file is in blob storage, so a retry after a failed create does not upload twice. */
  uploaded: UploadedImage | null;
  mode: ScaleMode;
  line: ReferenceLine | null;
  /** Typed as the user wrote it ("12,5"), so editing never fights a reformatter. */
  lengthText: string;
  widthText: string;
  /** Outline in image pixels; null until the outline step seeds it. */
  ringPx: PixelPoint[] | null;
  /** Typed name; null while the default is untouched. */
  name: string | null;
  address: string;
}

export type ImageWizardAction =
  | { type: "image"; image: PreparedBackground }
  | { type: "uploaded"; uploaded: UploadedImage | null }
  | { type: "mode"; mode: ScaleMode }
  | { type: "line"; line: ReferenceLine }
  | { type: "length"; text: string }
  | { type: "width"; text: string }
  | { type: "ring"; ring: PixelPoint[] | null }
  | { type: "name"; name: string }
  | { type: "address"; address: string }
  | { type: "next" }
  | { type: "back" };

export const initialImageWizardState: ImageWizardState = {
  step: "image",
  image: null,
  uploaded: null,
  mode: "line",
  line: null,
  lengthText: "",
  widthText: "",
  ringPx: null,
  name: null,
  address: "",
};

export function sizeOf(image: PreparedBackground) {
  return { widthPx: image.widthPx, heightPx: image.heightPx };
}

/** The scale the current inputs describe (or why they do not). Null before an image exists. */
export function scaleOf(state: ImageWizardState): ScaleResolution | null {
  if (!state.image) return null;
  return resolveScale({
    mode: state.mode,
    size: sizeOf(state.image),
    line: state.line,
    lengthText: state.lengthText,
    widthText: state.widthText,
  });
}

/** The server-equivalent verdict on the current outline, at the current scale. */
export function outlineOf(state: ImageWizardState) {
  const scale = scaleOf(state);
  if (!state.image || !scale?.ok) return null;
  return assessImageOutline(state.ringPx, sizeOf(state.image), scale.frame.mpp);
}

export function canLeave(state: ImageWizardState): boolean {
  switch (state.step) {
    case "image":
      return state.image !== null;
    case "scale":
      return scaleOf(state)?.ok === true;
    case "outline":
      return outlineOf(state)?.status === "ok";
    case "review":
      return false;
  }
}

export function imageWizardReducer(
  state: ImageWizardState,
  action: ImageWizardAction,
): ImageWizardState {
  switch (action.type) {
    case "image":
      // A different picture invalidates everything measured on the old one.
      return {
        ...state,
        image: action.image,
        uploaded: null,
        line: defaultReferenceLine(sizeOf(action.image)),
        ringPx: null,
        // The scale typed for the old picture means nothing for the new one.
        mode: "line",
        lengthText: "",
        widthText: "",
        // name and address describe the garden, not the picture, so they are kept.
      };
    case "uploaded":
      return { ...state, uploaded: action.uploaded };
    case "mode":
      return { ...state, mode: action.mode };
    case "line": {
      if (!state.image) return state;
      const size = sizeOf(state.image);
      return {
        ...state,
        line: { a: clampPixel(action.line.a, size), b: clampPixel(action.line.b, size) },
      };
    }
    case "length":
      return { ...state, lengthText: action.text };
    case "width":
      return { ...state, widthText: action.text };
    case "ring": {
      if (!state.image) return state;
      if (action.ring === null) return { ...state, ringPx: null };
      // Beyond the server cap there is nothing valid to keep; the editor never produces it.
      if (action.ring.length > MAX_CORNERS) return state;
      const size = sizeOf(state.image);
      return { ...state, ringPx: action.ring.map((p) => clampPixel(p, size)) };
    }
    case "name":
      return { ...state, name: action.name };
    case "address":
      return { ...state, address: action.address };
    case "next": {
      if (!canLeave(state)) return state;
      if (state.step === "image") return { ...state, step: "scale" };
      if (state.step === "scale") {
        const scale = scaleOf(state);
        if (!state.image || !scale?.ok) return state;
        return {
          ...state,
          step: "outline",
          ringPx: state.ringPx ?? seedRingPx(sizeOf(state.image), scale.frame.mpp),
        };
      }
      return { ...state, step: "review" };
    }
    case "back": {
      const i = WIZARD_STEPS.indexOf(state.step);
      return i === 0 ? state : { ...state, step: WIZARD_STEPS[i - 1] };
    }
  }
}
