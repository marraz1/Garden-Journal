import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

// Renders inside the locale layout, so theme, fonts and the intl provider apply.
export default async function LocaleNotFound() {
  const t = await getTranslations("notFoundPage");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-base text-muted-foreground">{t("body")}</p>
      <Button asChild size="touch">
        <Link href="/">{t("home")}</Link>
      </Button>
    </main>
  );
}
