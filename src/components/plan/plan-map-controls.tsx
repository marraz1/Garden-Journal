"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Minus, Plus } from "lucide-react";
import { zoomBy } from "@/lib/maps/controls";
import type { PlanCamera } from "@/lib/plan/plan-camera";
import { cn } from "@/lib/utils";

export const mapControlButtonClass =
  "pointer-events-auto flex size-11 items-center justify-center rounded-[14px] border border-border/70 glass text-foreground transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50";

/**
 * Zoom buttons (R2.4). Dragging and pinching are the viewport's own gestures.
 * The buttons are inert while there is no camera yet, so nothing pretends to work.
 */
export function PlanMapControls({
  map,
  className,
  children,
}: {
  map: PlanCamera | null;
  className?: string;
  /** Extra buttons appended to the group (e.g. "fit image"). */
  children?: ReactNode;
}) {
  const t = useTranslations("planShell");
  return (
    <div
      role="group"
      data-testid="plan-map-controls"
      aria-label={t("mapControls")}
      className={cn("flex flex-col gap-2", className)}
    >
      <button
        type="button"
        className={mapControlButtonClass}
        aria-label={t("zoomIn")}
        disabled={!map}
        onClick={() => map && zoomBy(map, 1)}
      >
        <Plus className="size-5" aria-hidden />
      </button>
      <button
        type="button"
        className={mapControlButtonClass}
        aria-label={t("zoomOut")}
        disabled={!map}
        onClick={() => map && zoomBy(map, -1)}
      >
        <Minus className="size-5" aria-hidden />
      </button>
      {children}
    </div>
  );
}
