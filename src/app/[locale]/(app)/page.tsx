import { Suspense } from "react";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarCheck, Images } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveGarden, listGardensForUser } from "@/lib/gardens";
import { requireGardenAccess, requireUser } from "@/lib/guards";
import { getDashboardData } from "@/lib/queries/dashboard";
import { getHomeData } from "@/lib/queries/home";
import { CarePlanImportSheet } from "@/components/garden/care-plan-import-sheet";
import { CarePlanSheet } from "@/components/garden/care-plan-sheet";
import { GardenOverview } from "@/components/home/garden-overview";
import { HarvestSoon } from "@/components/home/harvest-soon";
import { StartPlot } from "@/components/home/start-plot";
import { TodayTasks } from "@/components/home/today-tasks";

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const garden = await getActiveGarden();
  if (!garden) return <StartPlot />;

  const t = await getTranslations("dashboard");
  return (
    <section className="flex flex-col gap-4 py-2">
      <h1 className="sr-only">{t("title")}</h1>
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardGrid gardenId={garden.id} locale={locale} />
      </Suspense>
    </section>
  );
}

async function DashboardGrid({ gardenId, locale }: { gardenId: string; locale: string }) {
  const t = await getTranslations("dashboard");
  const tTasks = await getTranslations("tasks");
  // Authorise first: both loaders below are garden-scoped, this is the explicit gate.
  await requireGardenAccess(gardenId, "view");
  const user = await requireUser();
  const [data, home, memberships] = await Promise.all([
    getDashboardData(gardenId),
    getHomeData(gardenId, locale),
    listGardensForUser(user.id),
  ]);
  // Gardens the user may import into (editor or owner); the server action re-checks.
  const importTargets = memberships
    .filter((g) => g.role !== "viewer")
    .map((g) => ({ id: g.id, name: g.name }));

  return (
    // Bento grid: overview first (map + counts), then the day's work, then glances.
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <GardenOverview
        summary={home.summary}
        sketch={home.sketch}
        areaM2={home.areaM2}
        isV2={home.isV2}
        legacyCounts={data.counts}
        canEdit={home.canEdit}
      />

      <TodayTasks tasks={home.todayTasks} today={home.today} canEdit={home.canEdit} />

      <div className="col-span-2 sm:col-span-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <CarePlanSheet gardenId={gardenId} canEdit={home.canEdit} />
          <CarePlanImportSheet gardens={importTargets} defaultGardenId={gardenId} />
        </div>
      </div>

      <Tile href="/tasks" icon={CalendarCheck}>
        <TileTitle>{t("weekTasks")}</TileTitle>
        <TileNumber>{data.weekTaskCount}</TileNumber>
        {data.overdueCount > 0 && (
          <span className="text-base font-medium text-destructive">
            {tTasks("overdue")}: {data.overdueCount}
          </span>
        )}
      </Tile>

      <Tile href="/progress" icon={Images}>
        <TileTitle>{t("latestPhoto")}</TileTitle>
        {data.latestPhoto ? (
          <div className="relative mt-1 aspect-square overflow-hidden rounded-xl">
            <Image
              src={data.latestPhoto.url}
              alt={data.latestPhoto.note ?? ""}
              fill
              sizes="(max-width: 640px) 45vw, 200px"
              className="object-cover"
            />
          </div>
        ) : (
          <p className="text-base text-muted-foreground">—</p>
        )}
      </Tile>

      <HarvestSoon items={home.harvest} today={home.today} />
    </div>
  );
}

function Tile({
  href,
  icon: Icon,
  className,
  children,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1.5 rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-colors hover:border-primary/40 ${className ?? ""}`}
    >
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      {children}
    </Link>
  );
}

function TileTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-base font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </h2>
  );
}

function TileNumber({ children }: { children: React.ReactNode }) {
  return <span className="text-3xl font-semibold tabular-nums">{children}</span>;
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Skeleton className="col-span-2 h-56 rounded-2xl sm:col-span-4" />
      <Skeleton className="col-span-2 h-44 rounded-2xl sm:col-span-4" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="col-span-2 h-28 rounded-2xl" />
    </div>
  );
}
