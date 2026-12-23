import { useLocale, useTranslations } from "next-intl";
import { Map as MapIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { countedKinds, type ObjectSummary, type OverviewSketch } from "@/lib/home";
import { HomeMiniMap } from "./home-mini-map";

export interface GardenOverviewProps {
  summary: ObjectSummary;
  /** Null for V1 gardens (and unusable boundaries): no map is drawn. */
  sketch: OverviewSketch | null;
  areaM2: number | null;
  isV2: boolean;
  /** V1 gardens: the bed and plant counts that were the whole overview before V2. */
  legacyCounts: { beds: number; plants: number };
  canEdit: boolean;
}

/**
 * "Garden overview" tile: mini map, area, object counts per type, lawn area.
 * V1 gardens (no drawn plot) get the bed/plant summary and no map. The tile is
 * a link to the plan; the "add first object" button sits outside that link so
 * no interactive element is nested in another.
 */
export function GardenOverview({
  summary,
  sketch,
  areaM2,
  isV2,
  legacyCounts,
  canEdit,
}: GardenOverviewProps) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

  const empty = isV2 ? summary.total === 0 : legacyCounts.beds === 0 && legacyCounts.plants === 0;

  const counts = countedKinds(summary.counts).map((kind) =>
    t(`kindCount.${kind}`, { count: summary.counts[kind] ?? 0 }),
  );
  const area =
    areaM2 !== null && areaM2 > 0 ? t("areaValue", { area: number.format(areaM2) }) : null;
  const lawn =
    summary.lawnAreaM2 !== null ? t("lawnArea", { area: number.format(summary.lawnAreaM2) }) : null;
  // First line: size and the biggest groups; the rest wraps to the second line with the lawn.
  const first = [area, ...counts.slice(0, 3)].filter(Boolean).join(" · ");
  const second = [lawn, ...counts.slice(3)].filter(Boolean).join(" · ");

  const mapLabel = t("mapLabel");

  return (
    <section
      aria-labelledby="home-overview-title"
      className="col-span-2 flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm sm:col-span-4"
    >
      <Link
        href="/plan"
        className="flex flex-col transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        {sketch && <HomeMiniMap sketch={sketch} label={mapLabel} />}
        <div className="flex flex-col gap-1 p-4">
          <div className="flex items-center gap-2 text-muted-foreground">
            <MapIcon className="size-4" aria-hidden />
            <h2
              id="home-overview-title"
              className="text-base font-semibold tracking-wide uppercase"
            >
              {t("overviewTitle")}
            </h2>
          </div>
          {isV2 ? (
            <>
              {first && <span className="text-base font-medium">{first}</span>}
              {second && <span className="text-base text-muted-foreground">{second}</span>}
            </>
          ) : (
            <>
              <span className="text-base font-medium">
                {t("bedsCount", { count: legacyCounts.beds })}
              </span>
              <span className="text-base text-muted-foreground">
                {t("plantsCount", { count: legacyCounts.plants })}
              </span>
            </>
          )}
        </div>
      </Link>
      {empty && (
        <div
          data-testid="home-no-objects"
          className="flex flex-col items-start gap-3 border-t border-border/70 p-4"
        >
          <p className="text-base font-medium">{t("noObjectsTitle")}</p>
          <p className="text-base text-muted-foreground">{t("noObjectsBody")}</p>
          <Button asChild size="touch" variant={canEdit ? "default" : "outline"}>
            <Link href="/plan">{canEdit ? t("addFirstObject") : t("openPlan")}</Link>
          </Button>
        </div>
      )}
    </section>
  );
}
