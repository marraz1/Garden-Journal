/**
 * Pure decisions for `/api/blob/upload` (no I/O, no framework), so the rules
 * can be unit-tested without Vercel Blob, a session or a database.
 *
 * Identity is NEVER taken from the client payload: the route derives the user
 * from the session and passes `userId` in. The payload only says what the
 * caller wants to do; the route then authorises that against the session.
 */

export const PROGRESS_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];
export const PROGRESS_MAX_BYTES = 8 * 1024 * 1024;

/** Backgrounds are re-encoded client-side, so HEIC never reaches the store. */
export const BACKGROUND_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const BACKGROUND_MAX_BYTES = 4 * 1024 * 1024;

export type UploadPayload =
  { kind: "progress"; gardenId: string } | { kind: "background"; gardenId?: string };

export type UploadPolicy = {
  allowedContentTypes: string[];
  maximumSizeInBytes: number;
  addRandomSuffix: true;
};

export type UploadRejection = "badPayload" | "badPath";

/** Garden ids are text columns defaulted to `crypto.randomUUID()` (schema.ts `id()`). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isGardenId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/**
 * Parses `clientPayload`. A bare, non-JSON string is the legacy progress-photo
 * form (the garden id). Returns null for anything unrecognised.
 */
export function parseUploadPayload(raw: string | null | undefined): UploadPayload | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) {
    return isGardenId(trimmed) ? { kind: "progress", gardenId: trimmed } : null;
  }

  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { kind, gardenId } = data as Record<string, unknown>;

  if (kind === "progress") {
    return isGardenId(gardenId) ? { kind, gardenId } : null;
  }
  if (kind === "background") {
    if (gardenId === undefined || gardenId === null) return { kind };
    return isGardenId(gardenId) ? { kind, gardenId } : null;
  }
  return null;
}

/** Required pathname prefix for a user's background uploads. */
export function backgroundPathPrefix(userId: string): string {
  return `backgrounds/${userId}/`;
}

const BAD_PATH_CHARS = /[\u0000-\u001f\u007f-\u009f\\%]/;

/** `<prefix><file>` with no traversal, empty/dot segments, control chars, backslashes or `%`. */
function isPathUnder(pathname: string, prefix: string): boolean {
  if (!pathname.startsWith(prefix) || BAD_PATH_CHARS.test(pathname)) return false;
  const rest = pathname.slice(prefix.length).split("/");
  return rest.every((s) => s !== "" && s !== "." && s !== "..");
}

/**
 * True only if `pathname` is `backgrounds/<userId>/<file>` for THIS user, with
 * no traversal, empty or dot segments, control characters, backslashes or
 * percent-escapes (the pathname is used verbatim as the blob key).
 */
export function isBackgroundPathAllowed(pathname: string, userId: string): boolean {
  if (!userId || userId.includes("/")) return false;
  return isPathUnder(pathname, backgroundPathPrefix(userId));
}

/**
 * Validates the request shape and returns the token policy. Authorisation
 * (session, membership, role) is the caller's job and must have succeeded
 * first: `background` without a garden needs a user; with a garden it needs
 * `manageGarden`; `progress` needs `editContent`.
 */
export function decideUpload(
  payload: UploadPayload | null,
  pathname: string,
  userId: string,
): { ok: true; policy: UploadPolicy } | { ok: false; reason: UploadRejection } {
  if (!payload) return { ok: false, reason: "badPayload" };

  if (payload.kind === "progress") {
    // The token is scoped to this garden's folder: an editor must not be able to
    // write under another garden or under `backgrounds/<otherUser>/`.
    if (!isPathUnder(pathname, `gardens/${payload.gardenId}/`)) {
      return { ok: false, reason: "badPath" };
    }
    return {
      ok: true,
      policy: {
        allowedContentTypes: PROGRESS_CONTENT_TYPES,
        maximumSizeInBytes: PROGRESS_MAX_BYTES,
        addRandomSuffix: true,
      },
    };
  }

  if (!isBackgroundPathAllowed(pathname, userId)) return { ok: false, reason: "badPath" };
  return {
    ok: true,
    policy: {
      allowedContentTypes: BACKGROUND_CONTENT_TYPES,
      maximumSizeInBytes: BACKGROUND_MAX_BYTES,
      addRandomSuffix: true,
    },
  };
}
