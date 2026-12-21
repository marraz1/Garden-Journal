/** Mirrors `APILoadingStatus` of @vis.gl/react-google-maps without importing it (keeps this file Maps-free). */
export type ApiLoadingStatus = "NOT_LOADED" | "LOADING" | "LOADED" | "FAILED" | "AUTH_FAILURE";

export type MapStatus = "loading" | "ready" | "unavailable";

export type MapUnavailableReason = "no-key" | "offline" | "load-failed" | "auth-failed";

export interface MapStatusState {
  status: MapStatus;
  reason?: MapUnavailableReason;
}

/**
 * Collapses key presence, connectivity and the script loader state into the
 * three states the UI cares about. Once the API has loaded we stay `ready`
 * even if the device goes offline: the map object exists and Google renders
 * cached tiles; tearing it down would only cost another billed load.
 */
export function resolveMapStatus(input: {
  hasKey: boolean;
  online: boolean;
  apiStatus: ApiLoadingStatus;
  /** Set by window.gm_authFailure (bad key, referrer denied, API not enabled). The library never reports this itself. */
  authFailed?: boolean;
}): MapStatusState {
  if (!input.hasKey) return { status: "unavailable", reason: "no-key" };
  if (input.authFailed) return { status: "unavailable", reason: "auth-failed" };
  switch (input.apiStatus) {
    case "LOADED":
      return { status: "ready" };
    case "FAILED":
      return { status: "unavailable", reason: "load-failed" };
    case "AUTH_FAILURE":
      return { status: "unavailable", reason: "auth-failed" };
    default:
      return input.online ? { status: "loading" } : { status: "unavailable", reason: "offline" };
  }
}

export interface LayerStatus extends Omit<MapStatusState, "reason"> {
  /** `disabled` = background switched off on purpose; not an error, no notice. */
  reason?: MapUnavailableReason | "disabled";
  showNotice: boolean;
}

/**
 * What PlanMapLayer exposes. `scene` is whatever the lazily loaded map scene
 * last reported (null until it mounted, e.g. while its chunk is downloading).
 */
export function resolveLayerStatus(input: {
  showBackground: boolean;
  hasKey: boolean;
  scene: MapStatusState | null;
}): LayerStatus {
  if (!input.showBackground)
    return { status: "unavailable", reason: "disabled", showNotice: false };
  if (!input.hasKey) return { status: "unavailable", reason: "no-key", showNotice: true };
  const s = input.scene ?? { status: "loading" as const };
  return { ...s, showNotice: s.status === "unavailable" };
}
