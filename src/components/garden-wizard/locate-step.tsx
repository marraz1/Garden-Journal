"use client";

import { ArrowLeftIcon, CrosshairIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import {
  DEVICE_ZOOM,
  isDefaultView,
  PLACE_ZOOM,
  requestDeviceLocation,
  type PlaceLocation,
  type WizardView,
} from "@/lib/garden-wizard/locate";
import { readMapsConfigFromEnv, type MapsConfig } from "@/lib/maps/config";
import { resolveMapStatus, type MapStatusState } from "@/lib/maps/status";
import { PlaceSearch } from "./place-search";
import type { CameraTarget } from "./locate-scene";

// The only reference to Maps code; not downloaded unless a key exists.
const LocateScene = lazy(() => import("./locate-scene"));

/** Error boundary around a lazily loaded Maps scene; shared with the boundary step. */
export class SceneBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type DeviceState = "idle" | "pending" | "granted" | "denied" | "unavailable";

/**
 * Wizard step 1a (R1.1, R1.6): one map with the address search on top. The
 * map starts on the device location when permitted, else on Lithuania; a
 * denied permission or an unfound address never blocks the flow because the
 * map can always be moved by hand.
 */
export function LocateStep({
  view,
  onViewChange,
  onAddress,
  onNext,
  config: configProp,
}: {
  view: WizardView;
  onViewChange: (view: WizardView) => void;
  onAddress: (address: string | null) => void;
  onNext: () => void;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  config?: MapsConfig | null;
}) {
  const t = useTranslations("gardenWizard");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const envConfig = useMemo(() => readMapsConfigFromEnv(), []);
  const config = configProp === undefined ? envConfig : configProp;

  const [scene, setScene] = useState<MapStatusState | null>(null);
  const [crashed, setCrashed] = useState(false);
  const [device, setDevice] = useState<DeviceState>("idle");
  const [problem, setProblem] = useState<"notFound" | "unavailable" | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // The automatic device fix must never override what the user already did.
  const interactedRef = useRef(false);
  const markInteracted = useCallback(() => {
    interactedRef.current = true;
  }, []);
  const [target, setTarget] = useState<CameraTarget | null>(null);
  const [initialView] = useState(view);

  const moveTo = useCallback(
    (v: WizardView) => setTarget((prev) => ({ view: v, seq: (prev?.seq ?? 0) + 1 })),
    [],
  );

  const locateDevice = useCallback(
    async (auto: boolean) => {
      setDevice("pending");
      const res = await requestDeviceLocation(
        typeof navigator === "undefined" ? null : navigator.geolocation,
      );
      if (res.ok) {
        setDevice("granted");
        // Automatic fix: only if the user has not searched or panned meanwhile.
        if (!auto || !interactedRef.current) {
          interactedRef.current = true;
          moveTo({ center: res.location, zoom: DEVICE_ZOOM });
        }
      } else {
        setDevice(res.reason);
      }
    },
    [moveTo],
  );

  // Asked once when the step opens, unless a view was already chosen (coming
  // back from step 2 keeps it); a refusal only shows a hint.
  useEffect(() => {
    if (!isDefaultView(initialView)) {
      interactedRef.current = true;
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- geolocation is an external system; state is set on its async result
    void locateDevice(true);
  }, [locateDevice, initialView]);

  const mapState: MapStatusState = !config
    ? resolveMapStatus({ hasKey: false, online: true, apiStatus: "NOT_LOADED" })
    : crashed
      ? { status: "unavailable", reason: "load-failed" }
      : (scene ?? { status: "loading" });
  const mapUnavailable = mapState.status === "unavailable";

  function onPlace(place: PlaceLocation) {
    interactedRef.current = true;
    onAddress(place.address);
    moveTo({ center: place.location, zoom: PLACE_ZOOM });
  }

  return (
    <div className="relative h-[calc(100dvh-9rem)] min-h-[30rem] overflow-hidden rounded-3xl bg-muted">
      {config && !mapUnavailable && (
        <SceneBoundary onError={() => setCrashed(true)}>
          <Suspense fallback={null}>
            <LocateScene
              config={config}
              initialView={initialView}
              target={target}
              onStatusChange={setScene}
              onViewChange={onViewChange}
              onUserMove={markInteracted}
              controlsHidden={searchOpen || problem !== null}
            />
          </Suspense>
        </SceneBoundary>
      )}
      {config && mapState.status === "loading" && (
        <div className="absolute inset-0 animate-pulse bg-muted" aria-hidden />
      )}

      <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <Button
            asChild
            variant="outline"
            size="icon"
            className="pointer-events-auto size-11 shrink-0 rounded-2xl glass"
          >
            <Link href="/" aria-label={t("exit")}>
              <ArrowLeftIcon className="size-5" aria-hidden />
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <PlaceSearch
              apiKey={config?.apiKey ?? null}
              languageCode={locale}
              onSelect={onPlace}
              onProblem={setProblem}
              onOpenChange={setSearchOpen}
              showUnavailable={!mapUnavailable}
            />
          </div>
        </div>
        {mapUnavailable && (
          <div
            role="alert"
            className="pointer-events-auto rounded-2xl border border-border/70 glass p-3 text-base font-medium"
          >
            {tErr("mapUnavailable")}
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-3 bottom-4 z-20 flex flex-col gap-3">
        <div className="pointer-events-auto flex flex-col gap-3 rounded-3xl border border-border/70 bg-card p-4 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <span className="text-base text-muted-foreground">
              {t("stepOf", { n: 1, total: 2 })}
            </span>
            <div className="grid w-16 grid-cols-2 gap-1" aria-hidden>
              <span className="h-1 rounded-full bg-primary" />
              <span className="h-1 rounded-full bg-border" />
            </div>
          </div>

          {(device === "denied" || device === "unavailable") && (
            <div role="status" className="flex items-start gap-2">
              <CrosshairIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div className="flex flex-col">
                <p className="text-base font-medium">
                  {device === "denied" ? t("locationOffTitle") : t("locationUnavailableTitle")}
                </p>
                <p className="text-base text-muted-foreground">{t("locationOffHint")}</p>
              </div>
            </div>
          )}
          {device === "granted" || device === "pending" || device === "idle" ? (
            <p className="text-base text-muted-foreground">{t("locateHint")}</p>
          ) : null}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 text-base"
              onClick={() => void locateDevice(false)}
              disabled={device === "pending"}
            >
              <CrosshairIcon className="size-4" aria-hidden />
              {device === "denied" || device === "unavailable"
                ? t("retryLocation")
                : t("myLocation")}
            </Button>
            <Button
              type="button"
              className="h-11 flex-1 text-base"
              onClick={onNext}
              disabled={mapUnavailable}
            >
              {t("next")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
