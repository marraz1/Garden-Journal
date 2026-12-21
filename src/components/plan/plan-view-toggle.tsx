"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type PlanView = "map" | "list";

/** "Map / List" switch (R2.5). Floating layer, so glass is allowed. */
export function PlanViewToggle({
  view,
  onChange,
}: {
  view: PlanView;
  onChange: (view: PlanView) => void;
}) {
  const t = useTranslations("planShell");
  const options: { value: PlanView; label: string }[] = [
    { value: "map", label: t("viewMap") },
    { value: "list", label: t("viewList") },
  ];
  return (
    <div
      role="group"
      aria-label={t("viewSwitch")}
      className="pointer-events-auto flex gap-0.5 rounded-2xl border border-border/70 glass p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={view === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "tap-target rounded-[14px] px-4 text-base font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            view === o.value ? "bg-primary text-primary-foreground" : "text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
