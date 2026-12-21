"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Shown when the map background cannot load (v2-plan-NoMap). Floating layer, so glass is allowed. */
export function NoMapNotice({ className }: { className?: string }) {
  const t = useTranslations("map");
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-auto flex items-center gap-2 rounded-2xl border border-border/70 glass px-3 py-2.5 text-base font-medium",
        className,
      )}
    >
      <Info className="size-4 shrink-0 text-primary" aria-hidden />
      <span>{t("unavailableNotice")}</span>
    </div>
  );
}
