import type { PreparedBackground } from "@/lib/images";
import {
  imageWizardReducer,
  initialImageWizardState,
  type ImageWizardAction,
  type ImageWizardState,
} from "./state";

/** Test helper: a prepared picture without decoding anything. */
export function fakeImage(widthPx = 1000, heightPx = 800): PreparedBackground {
  return {
    file: new File(["x"], "plot.webp", { type: "image/webp" }),
    previewUrl: "blob:plot",
    widthPx,
    heightPx,
  };
}

export function run(
  actions: ImageWizardAction[],
  from = initialImageWizardState,
): ImageWizardState {
  return actions.reduce(imageWizardReducer, from);
}

/** Image 1000x800, 500 px line = 25 m (0.05 m/px), advanced to the outline step. */
export function atOutline(): ImageWizardState {
  return run([
    { type: "image", image: fakeImage() },
    { type: "next" },
    { type: "line", line: { a: [100, 200], b: [600, 200] } },
    { type: "length", text: "25" },
    { type: "next" },
  ]);
}
