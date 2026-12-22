import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getActiveGarden } from "@/lib/gardens";
import { requireGardenAccess } from "@/lib/guards";
import { getGarden } from "@/lib/queries/members";
import { listBedsWithPlants } from "@/lib/queries/beds";
import { can } from "@/lib/permissions";
import { PlanEditor } from "@/components/garden/plan-editor";
import { V1LinkBanner } from "@/components/migrate/v1-link-banner";
import { PlanObjects } from "@/components/plan/plan-objects";
import { PlanPendingAdd } from "@/components/plan/plan-pending-add";
import { PlanList } from "@/components/plan/plan-list";
import { PlanShell } from "@/components/plan/plan-shell";
import {
  listPlanObjectFacts,
  listPlanObjectInfo,
  listPlanObjects,
} from "@/lib/queries/plan-objects";
import { shouldShowFirstRun } from "@/lib/plan/first-run";
import { countKinds } from "@/lib/plan/filters";
import { resolvePlanCamera } from "@/lib/plan/camera";
import { IMAGE_PLAN_ORIGIN, resolveImagePlan } from "@/lib/plan/image-garden";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default async function PlanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const active = await getActiveGarden();
  if (!active) return <NoGarden />;

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <Plan gardenId={active.id} locale={locale} />
    </Suspense>
  );
}

async function Plan({ gardenId, locale }: { gardenId: string; locale: string }) {
  const { user, role } = await requireGardenAccess(gardenId, "view");
  const [garden, beds] = await Promise.all([
    getGarden(gardenId),
    listBedsWithPlants(gardenId, locale),
  ]);
  if (!garden) return null;

  // V2 gardens (drawn boundary) get the full-screen map; V1 gardens keep the grid.
  const camera = resolvePlanCamera(garden);
  if (camera) {
    const [objects, facts, objectInfo] = await Promise.all([
      listPlanObjects(garden.id),
      listPlanObjectFacts(garden.id, locale),
      listPlanObjectInfo(garden.id, locale),
    ]);
    // An image garden (uploaded background) never rotates and always sits on the 0/0 origin.
    const image = resolveImagePlan(garden);
    const bearing = image ? 0 : (garden.bearingDeg ?? 0);
    const origin = image
      ? IMAGE_PLAN_ORIGIN
      : garden.originLat !== null && garden.originLng !== null
        ? { lat: garden.originLat, lng: garden.originLng }
        : camera.center;
    return (
      <PlanShell
        gardenId={garden.id}
        center={camera.center}
        zoom={camera.zoom}
        bearing={bearing}
        image={image ?? undefined}
        gardenVeil={garden.mapVeil}
        kindCounts={countKinds(objects)}
        firstRun={shouldShowFirstRun(objects, can(role, "editContent"))}
        list={
          <PlanList
            objects={objects}
            info={objectInfo}
            gardenAreaM2={garden.areaM2 === null ? null : Number(garden.areaM2)}
          />
        }
      >
        <PlanPendingAdd canEdit={can(role, "editContent")} />
        <PlanObjects
          gardenId={garden.id}
          objects={objects}
          facts={facts}
          canEdit={can(role, "editContent")}
          origin={origin}
          initialCamera={{ center: camera.center, zoom: camera.zoom, heading: bearing }}
        />
      </PlanShell>
    );
  }

  // V1 garden: the owner is invited to move the grid onto the map (V2-31).
  return (
    <div className="flex flex-col gap-4">
      <V1LinkBanner gardenId={garden.id} userId={user.id} role={role} bedCount={beds.length} />
      <PlanEditor
        gardenId={garden.id}
        cols={garden.gridCols}
        rows={garden.gridRows}
        beds={beds}
        canEdit={can(role, "editContent")}
      />
    </div>
  );
}

async function NoGarden() {
  const t = await getTranslations("dashboard");
  return (
    <section className="flex flex-col items-center gap-4 py-16 text-center">
      <p className="text-balance text-muted-foreground">{t("emptyBody")}</p>
      <Button asChild size="touch">
        <Link href="/gardens/new">{t("createGarden")}</Link>
      </Button>
    </section>
  );
}
