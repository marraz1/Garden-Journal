import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { ForbiddenError, requireGardenAccess } from "@/lib/guards";
import { todayInAppZone } from "@/lib/dates";
import { plantedYearMax } from "@/lib/object-edit";
import { getObjectGardenId } from "@/lib/queries/object-page";
import { getObjectEditData } from "@/lib/queries/object-edit";
import { Button } from "@/components/ui/button";
import { ObjectEditForm } from "@/components/object/object-edit-form";

export default async function ObjectEditPage({
  params,
}: {
  params: Promise<{ locale: string; objectId: string }>;
}) {
  const { locale, objectId } = await params;
  setRequestLocale(locale);

  const gardenId = await getObjectGardenId(objectId);
  if (!gardenId) notFound();
  try {
    // Viewers get the same "not found" as strangers: the form does not exist for them.
    await requireGardenAccess(gardenId, "editContent");
  } catch (error) {
    if (error instanceof ForbiddenError) notFound(); // includes GardenNotFoundError
    throw error;
  }

  const data = await getObjectEditData(objectId, locale);
  if (!data) notFound();

  const [t, tc] = await Promise.all([getTranslations("objectEdit"), getTranslations("common")]);

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-2">
      <Button asChild variant="ghost" size="touch" className="self-start">
        <Link href={`/objects/${data.id}`}>
          <ArrowLeft className="size-4" aria-hidden />
          {tc("back")}
        </Link>
      </Button>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <ObjectEditForm
        gardenId={data.gardenId}
        data={data}
        maxYear={plantedYearMax(todayInAppZone())}
      />
    </section>
  );
}
