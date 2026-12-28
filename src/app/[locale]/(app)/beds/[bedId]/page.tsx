import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft, Sun } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { GardenNotFoundError, requireGardenAccess } from "@/lib/guards";
import { getBed } from "@/lib/queries/beds";
import { getBedDetail } from "@/lib/queries/bed-detail";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TaskCheckbox } from "@/components/tasks/task-checkbox";
import { can } from "@/lib/permissions";
import { formatAppDate } from "@/lib/dates";
import { BedPlantList } from "@/components/object/bed-plant-list";
import { getBedObjectLink } from "@/lib/queries/object-page";
import { redirect } from "@/i18n/navigation";

export default async function BedPage({
  params,
}: {
  params: Promise<{ locale: string; bedId: string }>;
}) {
  const { locale, bedId } = await params;
  setRequestLocale(locale);

  // Resolve the garden first so access is checked before any bed data loads.
  const bedRow = await getBed(bedId);
  if (!bedRow) notFound();
  let role;
  try {
    ({ role } = await requireGardenAccess(bedRow.gardenId, "view"));
  } catch (error) {
    // A non-member must not learn the bed exists.
    if (error instanceof GardenNotFoundError) notFound();
    throw error;
  }

  // V2 beds live on the object page; only unlinked V1 beds keep this one.
  const link = await getBedObjectLink(bedId);
  if (link?.objectId) redirect({ href: `/objects/${link.objectId}`, locale });

  const detail = await getBedDetail(bedId, locale);
  if (!detail) notFound();

  const t = await getTranslations("beds");
  const tTasks = await getTranslations("tasks");
  const tProgress = await getTranslations("progress");
  const tc = await getTranslations("common");

  const canEdit = can(role, "editContent");
  const dayOptions: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  // Date-only values are anchored at noon UTC, which is the same calendar day in Vilnius.
  const formatDay = (iso: string) =>
    formatAppDate(new Date(`${iso}T12:00:00Z`), locale, dayOptions);
  // Log entries are instants: format them in the app zone, not the server's.
  const formatInstant = (at: Date) => formatAppDate(at, locale, dayOptions);

  const sunLabel =
    detail.bed.sunExposure === "full"
      ? t("sunFull")
      : detail.bed.sunExposure === "partial"
        ? t("sunPartial")
        : detail.bed.sunExposure === "shade"
          ? t("sunShade")
          : null;

  return (
    <article className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-3">
        <Button asChild variant="ghost" size="touch" className="self-start">
          <Link href="/plan">
            <ArrowLeft className="size-4" aria-hidden />
            {tc("back")}
          </Link>
        </Button>

        <h1 className="text-2xl font-semibold">{detail.bed.name}</h1>

        <p className="flex flex-wrap items-center gap-3 text-base text-muted-foreground">
          <span>
            {detail.bed.gridW} × {detail.bed.gridH}
          </span>
          {sunLabel && (
            <span className="flex items-center gap-1">
              <Sun className="size-4" aria-hidden />
              {sunLabel}
            </span>
          )}
          {detail.bed.soilType && <span>{detail.bed.soilType}</span>}
        </p>

        {detail.bed.notes && <p className="text-base">{detail.bed.notes}</p>}
      </header>

      <Separator />

      <BedPlantList plants={detail.plants} locale={locale} />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tTasks("title")}</h2>

        {detail.tasks.length === 0 ? (
          <p className="text-base text-muted-foreground">{tTasks("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {detail.tasks.map((task) => (
              <li
                key={task.id}
                className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3"
              >
                <TaskCheckbox taskId={task.id} readOnly={!canEdit} />
                <span className="min-w-0 flex-1 truncate text-base">{task.title}</span>
                <span className="shrink-0 text-base text-muted-foreground">
                  {formatDay(task.dueDate)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tProgress("title")}</h2>

        {detail.entries.length === 0 ? (
          <p className="text-base text-muted-foreground">{tProgress("empty")}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {detail.entries.map((entry) => (
              <li
                key={entry.id}
                className="overflow-hidden rounded-2xl border border-border/70 bg-card"
              >
                {entry.photoUrl && (
                  <div className="relative aspect-square">
                    <Image
                      src={entry.photoUrl}
                      alt=""
                      fill
                      sizes="(max-width: 640px) 45vw, 220px"
                      className="object-cover"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1 p-3">
                  <span className="text-base text-muted-foreground">
                    {formatInstant(entry.occurredAt)}
                  </span>
                  {entry.note && <p className="line-clamp-3 text-base">{entry.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
