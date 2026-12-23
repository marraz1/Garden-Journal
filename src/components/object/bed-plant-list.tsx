import { getTranslations } from "next-intl/server";
import { FAMILY_COLOR_VAR, FAMILY_MESSAGE_KEY } from "@/lib/plant-families";
import { Badge } from "@/components/ui/badge";
import type { BedDetail } from "@/lib/queries/bed-detail";

/** The bed's plant list, shared by the object page and the legacy V1 bed page. */
export async function BedPlantList({
  plants,
  locale,
}: {
  plants: BedDetail["plants"];
  locale: string;
}) {
  const tPlants = await getTranslations("plants");

  const dateFormatter = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const formatDay = (iso: string) => dateFormatter.format(new Date(`${iso}T12:00:00Z`));

  const statusLabel = {
    planned: tPlants("statusPlanned"),
    planted: tPlants("statusPlanted"),
    harvesting: tPlants("statusHarvesting"),
    removed: tPlants("statusRemoved"),
  } as const;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{tPlants("title")}</h2>

      {plants.length === 0 ? (
        <p className="text-base text-muted-foreground">{tPlants("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {plants.map((plant) => (
            <li
              key={plant.id}
              className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4"
            >
              <div className="flex items-center gap-2">
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: FAMILY_COLOR_VAR[plant.family] }}
                />
                <span className="flex-1 font-medium">
                  {plant.name}
                  {plant.variety && (
                    <span className="font-normal text-muted-foreground"> · {plant.variety}</span>
                  )}
                </span>
                <Badge variant="secondary">{statusLabel[plant.status]}</Badge>
              </div>

              {plant.latinName && (
                <p className="text-base text-muted-foreground italic">{plant.latinName}</p>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-base text-muted-foreground">
                {plant.plantedDate && (
                  <Fact label={tPlants("plantedDate")} value={formatDay(plant.plantedDate)} />
                )}
                {plant.expectedHarvestDate && (
                  <Fact
                    label={tPlants("expectedHarvest")}
                    value={formatDay(plant.expectedHarvestDate)}
                    highlight
                  />
                )}
              </dl>

              {/* Catalog facts already read as full sentences, so they render
                  as chips rather than label/value pairs. */}
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-base text-muted-foreground">
                <span>{tPlants(FAMILY_MESSAGE_KEY[plant.family] as "familyOther")}</span>
                {plant.spacingCm && <span>{tPlants("spacing", { cm: plant.spacingCm })}</span>}
                {plant.daysToMaturity && (
                  <span>{tPlants("daysToMaturity", { days: plant.daysToMaturity })}</span>
                )}
              </p>

              {plant.careNotes && (
                <p className="rounded-xl bg-muted/60 p-3 text-base">{plant.careNotes}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Fact({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex flex-col">
      <dt className="uppercase">{label}</dt>
      <dd className={highlight ? "font-semibold text-harvest" : "font-medium text-foreground"}>
        {value}
      </dd>
    </div>
  );
}
