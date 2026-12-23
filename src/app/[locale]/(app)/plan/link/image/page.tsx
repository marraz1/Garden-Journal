import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { LinkV1ImageWizard } from "@/components/image-wizard/link-v1-image-wizard";
import { redirect } from "@/i18n/navigation";
import { getActiveGarden } from "@/lib/gardens";
import { ForbiddenError, requireGardenAccess, type SessionUser } from "@/lib/guards";
import { getGarden } from "@/lib/queries/members";
import { listV1GridBeds } from "@/lib/queries/v1-beds";

/**
 * V1 link flow on a picture (IMG-09). Owner of a V1 garden only: everyone else
 * gets the same "not found" as a stranger, and an already linked garden goes
 * back to its plan. Needs no Google Maps key: nothing here reads the maps config.
 */
export default async function LinkPlanToImagePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const active = await getActiveGarden();
  if (!active) notFound();
  let user: SessionUser;
  try {
    ({ user } = await requireGardenAccess(active.id, "manageGarden"));
  } catch (error) {
    if (error instanceof ForbiddenError) notFound(); // includes GardenNotFoundError
    throw error;
  }

  const garden = await getGarden(active.id);
  if (!garden) notFound();
  if (garden.boundary) redirect({ href: "/plan", locale });

  const beds = await listV1GridBeds(garden.id);

  return (
    <LinkV1ImageWizard
      gardenId={garden.id}
      userId={user.id}
      grid={{ cols: garden.gridCols, rows: garden.gridRows }}
      beds={beds}
    />
  );
}
