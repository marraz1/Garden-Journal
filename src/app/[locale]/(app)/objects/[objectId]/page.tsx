import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft, Map as MapIcon, Pencil } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { GardenNotFoundError, requireGardenAccess } from "@/lib/guards";
import { APP_TIME_ZONE } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { getObjectGardenId, getObjectPage } from "@/lib/queries/object-page";
import { listTaskTargets } from "@/lib/queries/tasks";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TaskCheckbox } from "@/components/tasks/task-checkbox";
import { ObjectMiniMap } from "@/components/object/object-mini-map";
import { ObjectNewTask } from "@/components/object/object-new-task";
import { BedPlantList } from "@/components/object/bed-plant-list";

export default async function ObjectPage({
  params,
}: {
  params: Promise<{ locale: string; objectId: string }>;
}) {
  const { locale, objectId } = await params;
  setRequestLocale(locale);

  // Authorise on the bare garden id before any geometry or history is read.
  // Unknown object and non-member are indistinguishable on purpose.
  const gardenId = await getObjectGardenId(objectId);
  if (!gardenId) notFound();
  let role;
  try {
    ({ role } = await requireGardenAccess(gardenId, "view"));
  } catch (error) {
    if (error instanceof GardenNotFoundError) notFound();
    throw error;
  }

  const data = await getObjectPage(objectId, locale);
  if (!data) notFound();

  const [t, tKinds, tBeds, tc] = await Promise.all([
    getTranslations("objectPage"),
    getTranslations("objectKinds"),
    getTranslations("beds"),
    getTranslations("common"),
  ]);

  const canEdit = can(role, "editContent");
  const targets = canEdit ? await listTaskTargets(gardenId, locale) : null;
  const def = OBJECT_CATALOG[data.kind];
  const Icon = def.icon;
  const title = data.name ?? data.catalogName ?? tKinds(data.kind);

  // Long month names: lt abbreviates to "05-04" in numeric-ish short form.
  const dayFormatter = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    timeZone: APP_TIME_ZONE,
  });
  const formatDay = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(
      new Date(`${iso}T12:00:00Z`),
    );
  const monthName = (m: number) => t(`months.${m}` as "months.1");
  const range = (w: { from: number; to: number }) =>
    t("monthRange", { from: monthName(w.from), to: monthName(w.to) });

  const sun = data.bed?.bed.sunExposure;
  const facts: { label: string; value: string }[] = [
    data.catalogName && data.name ? { label: t("species"), value: data.catalogName } : null,
    data.variety ? { label: t("variety"), value: data.variety } : null,
    data.plantedYear ? { label: t("planted"), value: String(data.plantedYear) } : null,
    data.crownDiameterM
      ? { label: t("crown"), value: t("crownValue", { m: data.crownDiameterM }) }
      : null,
    data.harvestWindow ? { label: t("harvestWindow"), value: range(data.harvestWindow) } : null,
    data.pruneWindow ? { label: t("pruneWindow"), value: range(data.pruneWindow) } : null,
    sun
      ? {
          label: t("sun"),
          value:
            sun === "full"
              ? tBeds("sunFull")
              : sun === "partial"
                ? tBeds("sunPartial")
                : tBeds("sunShade"),
        }
      : null,
    data.bed?.bed.soilType ? { label: tBeds("soilType"), value: data.bed.bed.soilType } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);

  const planHref = `/plan?object=${encodeURIComponent(data.id)}`;

  return (
    <article className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-3">
        <Button asChild variant="ghost" size="touch" className="self-start">
          <Link href="/plan">
            <ArrowLeft className="size-4" aria-hidden />
            {tc("back")}
          </Link>
        </Button>

        <div className="flex items-center gap-3">
          <span
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `color-mix(in oklab, ${def.colorVar} 20%, transparent)` }}
          >
            <Icon className="size-6" style={{ color: def.colorVar }} aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold">{title}</h1>
            <p className="truncate text-sm text-muted-foreground">
              {tKinds(data.kind)}
              {data.latinName && <span className="italic"> · {data.latinName}</span>}
            </p>
          </div>
        </div>
      </header>

      {data.sketch && (
        <ObjectMiniMap
          sketch={data.sketch}
          label={t("mapLabel", { name: title })}
          colorVar={def.colorVar}
        />
      )}

      <div className="flex gap-3">
        {canEdit && (
          <Button asChild variant="outline" size="touch" className="flex-1">
            <Link href={`/objects/${data.id}/edit`}>
              <Pencil className="size-4" aria-hidden />
              {t("edit")}
            </Link>
          </Button>
        )}
        <Button asChild size="touch" className="flex-1">
          <Link href={planHref}>
            <MapIcon className="size-4" aria-hidden />
            {t("showOnPlan")}
          </Link>
        </Button>
      </div>

      <Separator />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("facts")}</h2>
        {facts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noFacts")}</p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-border/70 bg-card p-4">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-col">
                <dt className="text-xs text-muted-foreground uppercase">{fact.label}</dt>
                <dd className="font-medium">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {data.bed && <BedPlantList plants={data.bed.plants} locale={locale} />}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("tasks")}</h2>
          {targets && <ObjectNewTask gardenId={gardenId} objectId={data.id} targets={targets} />}
        </div>
        {data.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("tasksEmpty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.tasks.map((task) => (
              <li
                key={task.id}
                className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3"
              >
                <TaskCheckbox taskId={task.id} readOnly={!canEdit} />
                <span className="min-w-0 flex-1 truncate text-[0.95rem]">{task.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatDay(task.dueDate)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.harvest.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("harvest")}</h2>
          <ul className="flex flex-col divide-y divide-border/70 rounded-2xl border border-border/70 bg-card">
            {data.harvest.map((h) => (
              <li key={h.year} className="flex items-center justify-between px-4 py-3">
                <span className="text-muted-foreground">{h.year}</span>
                <span className="font-semibold text-harvest">
                  {t("harvestKg", { kg: new Intl.NumberFormat(locale).format(h.kg) })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("entries")}</h2>
        {data.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("entriesEmpty")}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data.entries.map((entry) => (
              <li
                key={entry.id}
                className="overflow-hidden rounded-2xl border border-border/70 bg-card"
              >
                {entry.photoUrl && (
                  <div className="relative aspect-square">
                    <Image
                      src={entry.photoUrl}
                      alt={t("photoAlt", { date: dayFormatter.format(entry.occurredAt) })}
                      fill
                      sizes="(max-width: 640px) 45vw, 220px"
                      className="object-cover"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1 p-3">
                  <span className="text-xs text-muted-foreground">
                    {dayFormatter.format(entry.occurredAt)}
                  </span>
                  {entry.note && <p className="line-clamp-3 text-sm">{entry.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
