import { getTranslations, setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";
import { getActiveGarden } from "@/lib/gardens";
import { requireGardenAccess } from "@/lib/guards";
import { getGarden, listMembers } from "@/lib/queries/members";
import { listInvites } from "@/lib/queries/invites";
import { GardenForm } from "@/components/garden/garden-form";
import { MembersPanel } from "@/components/garden/members-panel";
import { DeleteGardenButton } from "@/components/garden/delete-garden-button";
import { ImagePlotSection } from "@/components/settings/image-plot-section";
import { PlotSection } from "@/components/settings/plot-section";
import { GeneralSettingsForm } from "@/components/settings/general-settings-form";
import { ringFromStoredBoundary, settingsPlotKind } from "@/lib/garden-settings";
import { backgroundPathnameOf } from "@/lib/image-settings";
import { resolveImagePlan } from "@/lib/plan/image-garden";
import { can } from "@/lib/permissions";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

async function baseUrl(): Promise<string> {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const protocol = host.startsWith("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("garden");
  const tDash = await getTranslations("dashboard");
  const tSettings = await getTranslations("gardenSettings");

  const active = await getActiveGarden();
  if (!active) {
    return (
      <section className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-muted-foreground">{t("noGardens")}</p>
        <Button asChild size="touch">
          <Link href="/gardens/new">{tDash("createGarden")}</Link>
        </Button>
      </section>
    );
  }

  const { user, role } = await requireGardenAccess(active.id, "view");
  const [garden, members, invites] = await Promise.all([
    getGarden(active.id),
    listMembers(active.id),
    role === "owner" ? listInvites(active.id) : Promise.resolve([]),
  ]);

  if (!garden) return null;

  // V2 gardens carry a boundary; V1 gardens keep the grid/area form until migrated.
  const ring = ringFromStoredBoundary(garden.boundary);
  const canManage = can(role, "manageGarden");
  const origin =
    garden.originLat !== null && garden.originLng !== null
      ? { lat: garden.originLat, lng: garden.originLng }
      : null;

  // An image garden edits its outline over the picture; it never loads Google Maps.
  const plan = resolveImagePlan(garden);
  const image = plan
    ? { ...plan, pathname: backgroundPathnameOf(plan.src, garden.backgroundPathname) }
    : null;

  const kind = settingsPlotKind({
    hasImagePlan: image !== null,
    hasBackgroundUrl: garden.backgroundUrl != null,
    ring,
  });
  const areaM2 = garden.areaM2 === null ? null : Number(garden.areaM2);
  // Name/address/veil apply to every V2 garden; only a V1 garden lacks them.
  const showGeneral = kind === "image" || kind === "map";

  return (
    <section className="flex flex-col gap-8 py-2">
      <h1 className="text-2xl font-semibold">{t("settings")}</h1>

      {kind === "image" && image && (
        <ImagePlotSection
          gardenId={garden.id}
          userId={user.id}
          ring={ring}
          areaM2={areaM2}
          address={garden.address}
          image={image}
          canManage={canManage}
        />
      )}
      {kind === "map" && ring && (
        <PlotSection
          gardenId={garden.id}
          ring={ring}
          areaM2={areaM2}
          address={garden.address}
          origin={origin}
          bearingDeg={garden.bearingDeg ?? 0}
          canManage={canManage}
        />
      )}
      {showGeneral && (
        <>
          <Separator />
          {canManage && (
            <>
              <GeneralSettingsForm
                gardenId={garden.id}
                defaults={{
                  name: garden.name,
                  address: garden.address,
                  mapVeil: garden.mapVeil ?? 55,
                }}
              />
              <Separator />
            </>
          )}
        </>
      )}

      {kind === "v1" && role === "owner" && (
        <>
          <div className="max-w-md">
            <GardenForm
              gardenId={garden.id}
              defaults={{
                name: garden.name,
                location: garden.location,
                sizeM2: garden.sizeM2,
                gridCols: garden.gridCols,
                gridRows: garden.gridRows,
              }}
            />
          </div>
          <Separator />
        </>
      )}

      <MembersPanel
        gardenId={garden.id}
        members={members}
        invites={invites}
        viewerId={user.id}
        viewerRole={role}
        appUrl={await baseUrl()}
      />

      {role === "owner" && (
        <>
          <Separator />
          <section aria-labelledby="danger-title" className="flex flex-col gap-3">
            <h2 id="danger-title" className="text-xl font-semibold text-destructive">
              {tSettings("dangerTitle")}
            </h2>
            <DeleteGardenButton gardenId={garden.id} />
          </section>
        </>
      )}
    </section>
  );
}
