import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { decideUpload, parseUploadPayload } from "@/lib/blob-upload";
import {
  AuthError,
  ForbiddenError,
  GardenNotFoundError,
  requireGardenAccess,
  requireUser,
} from "@/lib/guards";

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
 * Status codes: 401 no session, 404 not a member (or unknown garden, never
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
        return decision.policy;
      },
    });

    return NextResponse.json(result);
  } catch (error) {
    // Only our own guard/validation errors are echoed; anything else (database,
    // blob SDK) gets a generic message so internals never reach the client.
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
