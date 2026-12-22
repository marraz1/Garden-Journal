"use client";

import { useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { LocateFixed, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { flyToPosition, locate, zoomBy } from "@/lib/maps/controls";
import type { PlanCamera } from "@/lib/plan/plan-camera";
import { cn } from "@/lib/utils";

export const mapControlButtonClass =
  "pointer-events-auto flex size-11 items-center justify-center rounded-[14px] border border-border/70 glass text-foreground transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50";

/**
 * Zoom and "My location" (R2.4). Dragging and pinching are Google's own
 * gestures (gestureHandling "greedy"). Buttons are inert while there is no map
 * (no key, load failure, background off), so nothing pretends to work.
 */
export function PlanMapControls({
  map,
  className,
  showLocate = true,
  children,
}: {
  map: PlanCamera | null;
  className?: string;
  /** False for an image plan: there is no real-world position to fly to. */
  showLocate?: boolean;
  /** Extra buttons appended to the group (e.g. "fit image"). */
  children?: ReactNode;
}) {
  const t = useTranslations("planShell");
  const [locating, setLocating] = useState(false);
  // A second tap while a lookup is pending must not start another one.
  const busy = useRef(false);

  async function onLocate() {
    if (!map || busy.current) return;
    busy.current = true;
    setLocating(true);
    try {
      const result = await locate(
        typeof navigator === "undefined" ? undefined : navigator.geolocation,
      );
      if (result.ok) flyToPosition(map, result.position);
      else {
        const key = {
          unsupported: "locateUnsupported",
          denied: "locateDenied",
          unavailable: "locateUnavailable",
          timeout: "locateTimeout",
        } as const;
        toast.error(t(key[result.error]));
      }
    } finally {
      busy.current = false;
      setLocating(false);
    }
  }

  return (
    <div
      role="group"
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
      {showLocate && (
        <button
          type="button"
          className={mapControlButtonClass}
          aria-label={t("myLocation")}
          aria-busy={locating}
          disabled={!map || locating}
          onClick={onLocate}
        >
          <LocateFixed className="size-5" aria-hidden />
        </button>
      )}
      {children}
    </div>
  );
}
