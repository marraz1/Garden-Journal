"use client";

import { Map, useMap } from "@vis.gl/react-google-maps";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { BoundaryEditor, type LoupeRenderProps } from "@/components/boundary/boundary-editor";
import { GoogleMapBackground } from "@/components/plan/google-map-background";
import { MapProvider } from "@/components/plan/map-provider";
import type { WizardView } from "@/lib/garden-wizard/locate";
import type { LngLat } from "@/lib/geo";
import type { MapsConfig } from "@/lib/maps/config";
import type { MapStatusState } from "@/lib/maps/status";

const MAP_ID = "plan-background";
const LOUPE_MAP_ID = "boundary-loupe";

/** The only entry point to Maps code for step 1b; BoundaryStep imports it lazily. */
export default function BoundaryScene({
  config,
  initialView,
  ring,
  onRingChange,
  onStatusChange,
  tone,
  maxCorners,
}: {
  config: MapsConfig;
  initialView: WizardView;
  ring: LngLat[] | null;
  onRingChange: (ring: LngLat[]) => void;
  onStatusChange: (state: MapStatusState) => void;
  tone?: "default" | "invalid";
  maxCorners?: number;
}) {
  const [camera, setCamera] = useState<WizardView>(initialView);

  return (
    <MapProvider apiKey={config.apiKey} onStatusChange={onStatusChange}>
      <div className="absolute inset-0">
        <GoogleMapBackground
          center={initialView.center}
          zoom={initialView.zoom}
          mapId={config.mapId}
          fixedOrientation
        />
      </div>
      <CameraSync onCamera={setCamera} />
      <BoundaryEditor
        ring={ring}
        onChange={onRingChange}
        camera={camera}
        tone={tone}
        maxCorners={maxCorners}
        renderLoupe={(p) => <LoupeMap {...p} />}
      />
      <ZoomControls />
    </MapProvider>
  );
}

/**
 * Mirrors the map's centre and zoom into React state so the overlay can
 * re-project the boundary while the map is panned or zoomed. `bounds_changed`
 * fires continuously during a gesture; updates are coalesced per frame.
 */
export function CameraSync({ onCamera }: { onCamera: (view: WizardView) => void }) {
  const map = useMap(MAP_ID);

  useEffect(() => {
    if (!map) return;
    // The overlay's projection assumes north-up and untilted imagery.
    const pin = () => {
      if (map.getTilt()) map.setTilt(0);
      if (map.getHeading()) map.setHeading(0);
    };
    map.setTilt(0);
    map.setHeading(0);
    // Safeguard in case a gesture or imagery change still tilts or rotates it.
    const pinTilt = map.addListener("tilt_changed", pin);
    const pinHeading = map.addListener("heading_changed", pin);
    let frame = 0;
    const read = () => {
      frame = 0;
      const c = map.getCenter();
      const zoom = map.getZoom();
      if (!c || zoom === undefined) return;
      onCamera({ center: { lat: c.lat(), lng: c.lng() }, zoom });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const listener = map.addListener("bounds_changed", schedule);
    schedule();
    return () => {
      listener.remove();
      pinTilt.remove();
      pinHeading.remove();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [map, onCamera]);

  return null;
}

/**
 * Second, non-interactive map a few zoom levels in, shown inside the loupe.
 * It is a separate Maps instance because a rendered map cannot be magnified
 * with CSS. Google draws its own logo inside it, which is fine: only our
 * overlays must not cover the main map's attribution.
 */
export function LoupeMap({ center, zoom }: LoupeRenderProps) {
  const [initial] = useState({ center, zoom });
  return (
    <div className="absolute inset-0">
      <Map
        id={LOUPE_MAP_ID}
        mapTypeId="satellite"
        defaultCenter={initial.center}
        defaultZoom={initial.zoom}
        defaultTilt={0}
        defaultHeading={0}
        headingInteractionEnabled={false}
        tiltInteractionEnabled={false}
        gestureHandling="none"
        keyboardShortcuts={false}
        disableDefaultUI
        clickableIcons={false}
        style={{ width: "100%", height: "100%" }}
      />
      <LoupeCamera center={center} zoom={zoom} />
    </div>
  );
}

function LoupeCamera({ center, zoom }: Pick<LoupeRenderProps, "center" | "zoom">) {
  const map = useMap(LOUPE_MAP_ID);
  useEffect(() => {
    map?.moveCamera({ center, zoom, tilt: 0, heading: 0 });
  }, [map, center, zoom]);
  return null;
}

export function ZoomControls() {
  const map = useMap(MAP_ID);
  const t = useTranslations("gardenWizard");
  const zoomBy = useCallback((d: number) => map?.setZoom((map.getZoom() ?? 0) + d), [map]);
  const btn =
    "pointer-events-auto flex size-11 items-center justify-center rounded-2xl border border-border/70 glass";
  return (
    <div className="absolute top-3 right-3 z-10 flex flex-col gap-2">
      <button type="button" className={btn} aria-label={t("zoomIn")} onClick={() => zoomBy(1)}>
        <PlusIcon className="size-5" aria-hidden />
      </button>
      <button type="button" className={btn} aria-label={t("zoomOut")} onClick={() => zoomBy(-1)}>
        <MinusIcon className="size-5" aria-hidden />
      </button>
    </div>
  );
}
