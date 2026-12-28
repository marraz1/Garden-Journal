import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { listAllBlobs, loadUserBackgroundReferences } from "@/lib/blob-housekeeping";
import { BLOB_HOUSEKEEPING, decideBackgroundQuota } from "@/lib/blob-sweep";
import { backgroundPathPrefix, decideUpload, parseUploadPayload } from "@/lib/blob-upload";
import {
  AuthError,
  ForbiddenError,
  GardenNotFoundError,
  requireGardenAccess,
  requireUser,
} from "@/lib/guards";

/** Message of the quota refusal; also the `errors.*` key the client can show. */
const QUOTA_ERROR = "uploadQuotaExceeded";

/**
 * True when this user already holds too many (unreferenced) background files.
 * Fails OPEN: if listing or the database is down, uploads must keep working;
 * the quota is housekeeping, not a security control.
 */
async function backgroundQuotaExceeded(userId: string): Promise<boolean> {
  try {
    const prefix = backgroundPathPrefix(userId);
    const [blobs, refs] = await Promise.all([
      listAllBlobs(prefix, 5),
      loadUserBackgroundReferences(prefix),
    ]);
    return !decideBackgroundQuota(blobs, refs, {
      maxUnreferenced: BLOB_HOUSEKEEPING.maxUnreferencedBackgrounds,
      maxTotal: BLOB_HOUSEKEEPING.maxTotalBackgrounds,
    }).ok;
  } catch (error) {
    console.warn("[blob-upload] quota check skipped", error instanceof Error ? error.name : error);
    return false;
  }
}

/** GardenNotFoundError extends ForbiddenError, so it must be tested first. */
function statusFor(error: unknown): number {
  if (error instanceof AuthError) return 401;
  if (error instanceof GardenNotFoundError) return 404;
  if (error instanceof ForbiddenError) return 403;
  return 400;
}

/**
 * Issues short-lived client tokens so photos go straight from the phone to the
 * blob store — the bytes never pass through this server, which matters on a
 * weak mobile connection.
 *
 * `clientPayload` is JSON: `{kind:"progress", gardenId}` or
 * `{kind:"background", gardenId?}`. The payload is untrusted: identity always
 * comes from the session.
 *
 * Status codes: 429 background quota (`uploadQuotaExceeded`), 401 no session, 404 not a member (or unknown garden, never
 * revealing which), 403 member without the role, 400 everything else. Bodies
 * stay the generic guard messages.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const payload = parseUploadPayload(clientPayload);

        let user;
        if (payload?.kind === "progress") {
          // Only members with edit rights may add photos to a garden.
          ({ user } = await requireGardenAccess(payload.gardenId, "editContent"));
        } else if (payload?.kind === "background" && payload.gardenId) {
          // Replacing a background changes the garden's scale: owner only.
          ({ user } = await requireGardenAccess(payload.gardenId, "manageGarden"));
        } else {
          // New garden (no garden yet) or an unusable payload: signed-in only.
          user = await requireUser();
        }

        const decision = decideUpload(payload, pathname, user.id);
        if (!decision.ok) throw new Error(`Upload rejected: ${decision.reason}`);
        if (payload?.kind === "background" && (await backgroundQuotaExceeded(user.id))) {
          throw new Error(QUOTA_ERROR);
        }
        return decision.policy;
      },
    });

    return NextResponse.json(result);
  } catch (error) {
    // Only our own guard/validation errors are echoed; anything else (database,
    // blob SDK) gets a generic message so internals never reach the client.
    if (error instanceof Error && error.message === QUOTA_ERROR) {
      return NextResponse.json({ error: QUOTA_ERROR }, { status: 429 });
    }
    const known =
      error instanceof ForbiddenError ||
      error instanceof AuthError ||
      (error instanceof Error && error.message.startsWith("Upload rejected:"));
    if (!known) console.error("[blob-upload]", error);
    return NextResponse.json(
      { error: known ? (error as Error).message : "Upload failed" },
      { status: statusFor(error) },
    );
  }
}
