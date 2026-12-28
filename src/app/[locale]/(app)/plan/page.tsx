import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getActiveGarden } from "@/lib/gardens";
import { ForbiddenError, requireGardenAccess } from "@/lib/guards";
import { notFound } from "next/navigation";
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
import { isJustCreated, shouldShowFirstRun } from "@/lib/plan/first-run";
import { countKinds } from "@/lib/plan/filters";
import { IMAGE_PLAN_ORIGIN, objectsReachM, resolvePlanSurface } from "@/lib/plan/image-garden";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default async function PlanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const active = await getActiveGarden();
  if (!active) return <NoGarden />;

  return (
    <Suspense
      fallback={
        <Skeleton className="h-[calc(100dvh-12rem)] w-full rounded-2xl md:h-[calc(100dvh-8.5rem)]" />
      }
    >
      <Plan gardenId={active.id} locale={locale} />
    </Suspense>
  );
}

async function Plan({ gardenId, locale }: { gardenId: string; locale: string }) {
  try {
    return await renderPlan(gardenId, locale);
  } catch (error) {
    // The guard below and every loader behind it authorise on their own; membership lost between
    // two of them (race window) is the same "not found" as a non-member, never a 500.
    if (error instanceof ForbiddenError) notFound(); // includes GardenNotFoundError
    throw error;
  }
}

async function renderPlan(gardenId: string, locale: string) {
  const { user, role } = await requireGardenAccess(gardenId, "view");
  const garden = await getGarden(gardenId);
  if (!garden) return null;

  // V2 gardens (outlined plot) get the full-screen plan; V1 gardens keep the grid.
  // The blank frame of a former map garden is sized from its objects too, so they load
  // before the surface is resolved (V1 gardens have no boundary and skip all of this).
  const [objects, facts, objectInfo] = garden.boundary
    ? await Promise.all([
        listPlanObjects(garden.id),
        listPlanObjectFacts(garden.id, locale),
        listPlanObjectInfo(garden.id, locale),
      ])
    : [[] as Awaited<ReturnType<typeof listPlanObjects>>, {}, {}];
  const surface = resolvePlanSurface(garden, objectsReachM(objects.map((o) => o.geometry)));
  if (surface) {
    // Local metres are relative to the garden origin, and the plan always sits on the 0/0 frame.
    return (
      <PlanShell
        // A new garden starts with a fresh list search, filters state and camera.
        key={garden.id}
        gardenId={garden.id}
        image={{ ...surface.image, blank: surface.blank }}
        gardenVeil={garden.mapVeil}
        kindCounts={countKinds(objects)}
        firstRun={shouldShowFirstRun(
          objects,
          can(role, "editContent"),
          isJustCreated(garden.createdAt, new Date()),
        )}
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
          origin={IMAGE_PLAN_ORIGIN}
          initialCamera={{ center: surface.center, zoom: surface.zoom, heading: 0 }}
          pictureM={{
            widthM: surface.image.widthPx * surface.image.mpp,
            heightM: surface.image.heightPx * surface.image.mpp,
          }}
        />
      </PlanShell>
    );
  }

  // V1 garden only: V2 gardens never need the grid beds, so they skip this query.
  const beds = await listBedsWithPlants(gardenId, locale);

  // V1 garden: the owner is invited to move the grid onto a picture (IMG-09).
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
