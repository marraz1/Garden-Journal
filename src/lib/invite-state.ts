import type { InvitePreview } from "@/lib/queries/invites";

/**
 * Join links that must answer HTTP 404: unknown tokens and revoked ones.
 * Expired and used-up links keep their explanatory page (200), exactly what
 * the page already disclosed — a 404 for revoked adds nothing new, since a
 * revoked link was already indistinguishable from an unknown one in the body.
 */
export function isInviteGone(invite: Pick<InvitePreview, "status"> | null): boolean {
  return !invite || invite.status === "inviteInvalid";
}
