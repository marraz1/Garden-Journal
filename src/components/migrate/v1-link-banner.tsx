import "server-only";
import { cookies } from "next/headers";
import type { MemberRole } from "@/db/schema";
import { can } from "@/lib/permissions";
import { v1BannerCookieName } from "@/lib/v1-migration";
import { V1BannerCard } from "./v1-banner-card";

/**
 * Server gate for the migration card: only the owner (`manageGarden`) of a V1
 * garden sees it (R7.3), and not after pressing "Later". Editors and viewers
 * get nothing and keep the V1 plan. The action behind the link re-checks the
 * role; hiding the card is not the security boundary.
 */
export async function V1LinkBanner({
  gardenId,
  userId,
  role,
  bedCount,
}: {
  gardenId: string;
  userId: string;
  role: MemberRole;
  bedCount: number;
}) {
  if (!can(role, "manageGarden")) return null;
  const store = await cookies();
  if (store.get(v1BannerCookieName(gardenId))?.value === userId) return null;
  return <V1BannerCard gardenId={gardenId} bedCount={bedCount} />;
}
