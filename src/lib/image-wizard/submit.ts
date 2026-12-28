/**
 * Review-step submission, with its side effects injected so the whole path
 * (upload, then create) is unit-testable without Blob or a session.
 *
 * The file is uploaded here, at the last moment, not when it is picked: a
 * user who abandons the wizard earlier leaves nothing in blob storage. A
 * failure after the upload (name rejected, network) keeps `uploaded` in state,
 * so a retry does not upload the same file again.
 */
import type { ActionResult } from "@/lib/action-result";
import { uploadErrorKey } from "@/lib/upload-errors";
import { validateGardenName } from "@/lib/garden-wizard/garden-name";
import type { PreparedBackground } from "@/lib/images";
import { assessImageOutline, ringPxToLngLat } from "./outline";
import { scaleOf, sizeOf, type ImageWizardState, type UploadedImage } from "./state";

export interface CreateImageGardenInput {
  name: string;
  address: string | null;
  boundary: { type: "Polygon"; coordinates: [number[][]] };
  background: { url: string; pathname: string; widthPx: number; heightPx: number; mPerPx: number };
}

export interface SubmitDeps {
  upload: (
    prepared: PreparedBackground,
    opts: { userId: string },
  ) => Promise<UploadedImage & { widthPx: number; heightPx: number }>;
  create: (input: CreateImageGardenInput) => Promise<ActionResult<{ id: string }>>;
  /** Called as soon as the upload succeeds, before create runs. */
  onUploaded: (uploaded: UploadedImage) => void;
}

/** Errors the wizard shows itself; `errors.*` keys that exist in both catalogs. */
export type SubmitError =
  "nameRequired" | "nameTooLong" | "wizardIncomplete" | "uploadFailed" | string;

export type SubmitResult =
  { ok: true; id: string } | { ok: false; error: SubmitError; field?: "name" | "address" };

export function buildCreateInput(
  state: ImageWizardState,
  name: string,
  uploaded: UploadedImage,
): CreateImageGardenInput | null {
  const scale = scaleOf(state);
  if (!state.image || !scale?.ok || !state.ringPx) return null;
  const size = sizeOf(state.image);
  const { mpp } = scale.frame;
  if (assessImageOutline(state.ringPx, size, mpp).status !== "ok") return null;
  const address = state.address.trim();
  return {
    name,
    address: address === "" ? null : address,
    boundary: {
      type: "Polygon",
      coordinates: [ringPxToLngLat(state.ringPx, size, mpp).map((p) => [p[0], p[1]])],
    },
    // Only mPerPx and the pixel size are sent; the server derives the frame itself.
    background: {
      url: uploaded.url,
      pathname: uploaded.pathname,
      widthPx: size.widthPx,
      heightPx: size.heightPx,
      mPerPx: mpp,
    },
  };
}

export async function submitImageGarden(
  state: ImageWizardState,
  name: string,
  userId: string,
  deps: SubmitDeps,
): Promise<SubmitResult> {
  const invalidName = validateGardenName(name);
  if (invalidName) return { ok: false, error: invalidName, field: "name" };
  // Validate everything before spending an upload.
  if (!state.image || buildCreateInput(state, name, { url: "", pathname: "" }) === null) {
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

  const input = buildCreateInput(state, name, uploaded);
  if (!input) return { ok: false, error: "wizardIncomplete" };
  let result: ActionResult<{ id: string }>;
  try {
    result = await deps.create(input);
  } catch {
    return { ok: false, error: "generic" };
  }
  if (result.ok) return { ok: true, id: result.data.id };
  const nameField = result.fieldErrors?.name?.[0];
  if (nameField)
    return { ok: false, error: nameField === "tooLong" ? "tooLong" : "required", field: "name" };
  const addressField = result.fieldErrors?.address?.[0];
  if (addressField) {
    return {
      ok: false,
      error: addressField === "tooLong" ? "tooLong" : "required",
      field: "address",
    };
  }
  return { ok: false, error: result.error };
}
