import { setRequestLocale } from "next-intl/server";
import { NewGardenWizard } from "@/components/garden-wizard/new-garden-wizard";

export default async function NewGardenPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <NewGardenWizard />;
}
