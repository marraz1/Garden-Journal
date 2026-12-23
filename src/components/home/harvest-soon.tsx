import { useLocale, useTranslations } from "next-intl";
import { Leaf } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import type { HarvestItem } from "@/lib/home";

/**
 * "Harvest soon": dated plants plus trees and shrubs (by their season month).
 * Dates are date-only strings formatted in UTC so the device zone cannot shift
 * the day.
 */
export function HarvestSoon({ items, today }: { items: HarvestItem[]; today: string }) {
  const t = useTranslations("dashboard");
  const tKinds = useTranslations("objectKinds");
  const locale = useLocale();
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });

  const when = (h: HarvestItem) => {
    if (h.precision === "day") return day.format(new Date(`${h.sortDate}T12:00:00Z`));
    if (h.sortDate === today) return t("harvestInSeason");
    return month.format(new Date(Date.UTC(2000, h.month - 1, 15)));
  };

  return (
    <Link
      href="/plan"
      className="col-span-2 flex flex-col gap-1.5 rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-colors hover:border-primary/40 sm:col-span-2"
    >
      <Leaf className="size-4 text-muted-foreground" aria-hidden />
      <h2 className="text-base font-semibold tracking-wide text-muted-foreground uppercase">
        {t("upcomingHarvest")}
      </h2>
      {items.length === 0 ? (
        <p className="text-base text-muted-foreground">—</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((h) => {
            const Icon = h.kind ? OBJECT_CATALOG[h.kind].icon : null;
            return (
              <li key={h.id} className="flex items-baseline justify-between gap-2 text-base">
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  {Icon && h.kind && (
                    <Icon
                      className="size-4 shrink-0 self-center"
                      style={{ color: OBJECT_CATALOG[h.kind].colorVar }}
                      aria-hidden
                    />
                  )}
                  <span className="truncate">{h.name ?? (h.kind ? tKinds(h.kind) : "")}</span>
                </span>
                <span className="shrink-0 text-base font-semibold text-harvest">{when(h)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Link>
  );
}
