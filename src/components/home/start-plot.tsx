import { useTranslations } from "next-intl";
import { Sprout } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

/**
 * Home for a user with no garden at all: the wizard is the primary action,
 * and an invitation can only be opened from its own link, so that route is a
 * disclosure that explains it (there is no page to enter a token by hand).
 */
export function StartPlot() {
  const t = useTranslations("dashboard");

  return (
    <section className="mx-auto flex max-w-sm flex-col items-center gap-5 py-12 text-center">
      <span className="flex size-16 items-center justify-center rounded-3xl bg-primary/12 text-primary">
        <Sprout className="size-8" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold">{t("startTitle")}</h1>
      <p className="text-base text-balance text-muted-foreground">{t("startBody")}</p>
      <Button asChild size="touch">
        <Link href="/gardens/new">{t("startCta")}</Link>
      </Button>
      <details className="w-full text-base">
        <summary className="mx-auto flex min-h-11 w-fit cursor-pointer items-center rounded-lg px-3 text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          {t("haveInvitation")}
        </summary>
        <p className="pt-1 text-balance text-muted-foreground">{t("invitationHint")}</p>
      </details>
    </section>
  );
}
