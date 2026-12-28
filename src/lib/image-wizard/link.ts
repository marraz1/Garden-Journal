/**
 * Pure parts of the "link my V1 grid plan to a picture" flow (IMG-09): the
 * default placement, the client-side frame check and the submission with its
 * side effects injected (upload, then `linkV1PlanToImage`), so the whole path
 * is unit-testable without Blob or a session. The server re-derives
 * and re-checks everything; this only keeps a bad placement from being sent.
 */
import type { ActionResult } from "@/lib/action-result";
import { uploadErrorKey } from "@/lib/upload-errors";
import { geometriesFitFrame } from "@/lib/garden-image";
import { frameFromScale, pixelToLocal } from "@/lib/image-plan";
import {
  bedRect,
  defaultPlacement,
  type GridBed,
  type GridDims,
  type Placement,
} from "@/lib/v1-migration";
import { assessImageOutline, ringPxToLngLat } from "./outline";
import { scaleOf, sizeOf, type ImageWizardState, type UploadedImage } from "./state";
import type { SubmitDeps } from "./submit";

export interface LinkV1ImageInput {
  cellM: number;
  rotationDeg: number;
  offset: { x: number; y: number };
  boundary: { type: "Polygon"; coordinates: [number[][]] };
  background: { url: string; pathname: string; widthPx: number; heightPx: number; mPerPx: number };
}

/** The block starts centred on the outline and sized to fit inside it. */
export function initialPlacement(state: ImageWizardState, grid: GridDims): Placement | null {
  const scale = scaleOf(state);
  if (!state.image || !scale?.ok || !state.ringPx) return null;
  const size = sizeOf(state.image);
  return defaultPlacement(
    state.ringPx.map((p) => pixelToLocal(p, size, scale.frame.mpp)),
    grid,
  );
}

/** True when every bed, as it would be stored, lies inside the picture. */
export function bedsFitPicture(
  state: ImageWizardState,
  beds: readonly GridBed[],
  grid: GridDims,
  placement: Placement,
): boolean {
  if (!state.image) return false;
  const scale = scaleOf(state);
  if (!scale?.ok) return false;
  const frame = frameFromScale(scale.frame.mpp, sizeOf(state.image));
  if (!frame.ok) return false;
  return geometriesFitFrame(
    beds.map((b) => bedRect(b, grid, placement)),
    frame,
  );
}

export function buildLinkInput(
  state: ImageWizardState,
  placement: Placement,
  uploaded: UploadedImage,
): LinkV1ImageInput | null {
  const scale = scaleOf(state);
  if (!state.image || !scale?.ok || !state.ringPx) return null;
  const size = sizeOf(state.image);
  const { mpp } = scale.frame;
  if (assessImageOutline(state.ringPx, size, mpp).status !== "ok") return null;
  return {
    cellM: placement.cellM,
    rotationDeg: placement.rotationDeg,
    offset: placement.offset,
    boundary: {
      type: "Polygon",
      coordinates: [ringPxToLngLat(state.ringPx, size, mpp).map((p) => [p[0], p[1]])],
    },
    background: {
      url: uploaded.url,
      pathname: uploaded.pathname,
      widthPx: size.widthPx,
      heightPx: size.heightPx,
      mPerPx: mpp,
    },
  };
}

export interface LinkDeps extends Omit<SubmitDeps, "create"> {
  link: (input: LinkV1ImageInput) => Promise<ActionResult<{ linked: number }>>;
}

export type LinkResult = { ok: true; linked: number } | { ok: false; error: string };

/**
 * Uploads the picture at the last moment (so an abandoned wizard leaves
 * nothing in Blob), then links. A failure after the upload keeps `uploaded`
 * in the caller's state, so a retry does not upload the same file twice.
 */
export async function submitLink(
  state: ImageWizardState,
  placement: Placement,
  userId: string,
  deps: LinkDeps,
): Promise<LinkResult> {
  if (!state.image || buildLinkInput(state, placement, { url: "", pathname: "" }) === null) {
    return { ok: false, error: "wizardIncomplete" };
  }
  let uploaded = state.uploaded;
  if (!uploaded) {
    try {
      const up = await deps.upload(state.image, { userId });
      uploaded = { url: up.url, pathname: up.pathname };
    } catch (error) {
      return { ok: false, error: uploadErrorKey(error) };
    }
    deps.onUploaded(uploaded);
  }
  const input = buildLinkInput(state, placement, uploaded);
  if (!input) return { ok: false, error: "wizardIncomplete" };
  try {
    const result = await deps.link(input);
    return result.ok
      ? { ok: true, linked: result.data.linked }
      : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "generic" };
  }
}
