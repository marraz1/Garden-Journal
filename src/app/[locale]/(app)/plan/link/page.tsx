import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { LinkV1Wizard } from "@/components/migrate/link-v1-wizard";
import { redirect } from "@/i18n/navigation";
import { getActiveGarden } from "@/lib/gardens";
import { ForbiddenError, requireGardenAccess } from "@/lib/guards";
import { getGarden } from "@/lib/queries/members";
import { listV1GridBeds } from "@/lib/queries/v1-beds";

/**
 * V1 link flow (V2-31). Owner of a V1 garden only: everyone else gets the same
 * "not found" as a stranger, and an already linked garden goes back to its plan.
 */
export default async function LinkPlanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const active = await getActiveGarden();
  if (!active) notFound();
  try {
    await requireGardenAccess(active.id, "manageGarden");
  } catch (error) {
    if (error instanceof ForbiddenError) notFound(); // includes GardenNotFoundError
    throw error;
  }

  const garden = await getGarden(active.id);
  if (!garden) notFound();
  if (garden.boundary) redirect({ href: "/plan", locale });

  const beds = await listV1GridBeds(garden.id);
  const origin =
    garden.originLat !== null && garden.originLng !== null
      ? { lat: garden.originLat, lng: garden.originLng }
      : null;

  return (
    <LinkV1Wizard
      gardenId={garden.id}
      grid={{ cols: garden.gridCols, rows: garden.gridRows }}
      beds={beds}
      existingOrigin={origin}
    />
  );
}
