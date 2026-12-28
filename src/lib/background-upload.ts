import { upload } from "@vercel/blob/client";
import { backgroundPathPrefix, type UploadPayload } from "@/lib/blob-upload";
import type { PreparedBackground } from "@/lib/images";
import { isQuotaResponse, UploadQuotaError } from "@/lib/upload-errors";

export interface UploadedBackground {
  url: string;
  pathname: string;
  widthPx: number;
  heightPx: number;
}

const HANDLE_UPLOAD_URL = "/api/blob/upload";

/**
 * The Blob SDK reports a refused token request as a generic error without the
 * status. Ask the route once more (same event the SDK sends) so a quota refusal
 * can be told apart; any probe failure just means "not the quota".
 */
async function tokenRouteRefusedForQuota(
  pathname: string,
  clientPayload: string,
): Promise<boolean> {
  try {
    const res = await fetch(HANDLE_UPLOAD_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: { pathname, clientPayload, multipart: false },
      }),
    });
    if (res.status !== 429) return false;
    return isQuotaResponse(res.status, await res.json());
  } catch {
    return false;
  }
}

/**
 * Uploads a prepared background straight to blob storage (same flow as the
 * progress photos). `userId` only builds the path; the server re-derives the
 * identity from the session and rejects any other prefix. Pass `gardenId` to
 * replace an existing garden's background (owner only), omit it for a new garden.
 */
export async function uploadBackgroundImage(
  prepared: PreparedBackground,
  opts: { userId: string; gardenId?: string; onProgress?: (percent: number) => void },
): Promise<UploadedBackground> {
  const ext = prepared.file.type === "image/webp" ? "webp" : "jpg";
  const payload: UploadPayload = opts.gardenId
    ? { kind: "background", gardenId: opts.gardenId }
    : { kind: "background" };

  const pathname = `${backgroundPathPrefix(opts.userId)}${crypto.randomUUID()}.${ext}`;
  const clientPayload = JSON.stringify(payload);

  let blob;
  try {
    blob = await upload(pathname, prepared.file, {
      access: "public",
      handleUploadUrl: HANDLE_UPLOAD_URL,
      clientPayload,
      onUploadProgress: ({ percentage }) => opts.onProgress?.(Math.round(percentage)),
    });
  } catch (error) {
    if (await tokenRouteRefusedForQuota(pathname, clientPayload)) throw new UploadQuotaError();
    throw error;
  }

  return {
    url: blob.url,
    pathname: blob.pathname,
    widthPx: prepared.widthPx,
    heightPx: prepared.heightPx,
  };
}
