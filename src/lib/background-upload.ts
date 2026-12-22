import { upload } from "@vercel/blob/client";
import { backgroundPathPrefix, type UploadPayload } from "@/lib/blob-upload";
import type { PreparedBackground } from "@/lib/images";

export interface UploadedBackground {
  url: string;
  pathname: string;
  widthPx: number;
  heightPx: number;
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

  const blob = await upload(
    `${backgroundPathPrefix(opts.userId)}${crypto.randomUUID()}.${ext}`,
    prepared.file,
    {
      access: "public",
      handleUploadUrl: "/api/blob/upload",
      clientPayload: JSON.stringify(payload),
      onUploadProgress: ({ percentage }) => opts.onProgress?.(Math.round(percentage)),
    },
  );

  return {
    url: blob.url,
    pathname: blob.pathname,
    widthPx: prepared.widthPx,
    heightPx: prepared.heightPx,
  };
}
