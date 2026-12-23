"use client";

import { MapIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { dismissV1Banner } from "@/actions/migrate";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";

/**
 * "New: plan on map" card (R7.1). Rendered by the server only for the owner of
 * a V1 garden that has not dismissed it; "Later" hides it for this user and
 * garden (a cookie, see `dismissV1Banner`).
 */
export function V1BannerCard({ gardenId, bedCount }: { gardenId: string; bedCount: number }) {
  const t = useTranslations("migrate");
  const tErr = useTranslations("errors");
  const router = useRouter();
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();

  if (hidden) return null;

  function later() {
    startTransition(async () => {
      const result = await dismissV1Banner(gardenId);
      if (!result.ok) {
        toast.error(tErr(result.error));
        return;
      }
      setHidden(true);
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="v1-banner-title"
      className="flex flex-col gap-3 rounded-3xl border border-primary/30 bg-primary/10 p-4"
    >
      <div className="flex items-start gap-3">
        <MapIcon className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
        <div className="flex flex-col gap-1">
          <h2 id="v1-banner-title" className="text-lg font-semibold">
            {t("bannerTitle")}
          </h2>
          <p className="text-base text-muted-foreground">{t("bannerBody", { count: bedCount })}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button asChild size="touch" className="flex-1">
          <Link href="/plan/link">{t("link")}</Link>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="flex-1"
          onClick={later}
          disabled={pending}
        >
          {t("later")}
        </Button>
      </div>
      <Button asChild variant="outline" size="touch">
        <Link href="/plan/link/image">{t("linkWithPicture")}</Link>
      </Button>
    </section>
  );
}
