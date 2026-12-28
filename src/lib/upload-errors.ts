/**
 * Maps a failed background upload to a user-facing `errors.*` key. The Blob
 * SDK throws a generic error and drops the HTTP status, so the uploader probes
 * the token route once after a failure to learn whether it was the quota.
 */

/** Same string the token route sends in its 429 body and in `errors.*`. */
export const UPLOAD_QUOTA_ERROR = "uploadQuotaExceeded";

export class UploadQuotaError extends Error {
  constructor() {
    super(UPLOAD_QUOTA_ERROR);
    this.name = "UploadQuotaError";
  }
}

/** True only for the route's quota refusal: HTTP 429 with `{error:"uploadQuotaExceeded"}`. */
export function isQuotaResponse(status: number, body: unknown): boolean {
  return (
    status === 429 &&
    typeof body === "object" &&
    body !== null &&
    (body as { error?: unknown }).error === UPLOAD_QUOTA_ERROR
  );
}

/** `errors.*` key to show for a failed upload; everything but the quota stays generic. */
export function uploadErrorKey(error: unknown): "uploadQuotaExceeded" | "uploadFailed" {
  return error instanceof UploadQuotaError ? UPLOAD_QUOTA_ERROR : "uploadFailed";
}
