"use client";

import { APIProvider, useApiLoadingStatus } from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { resolveMapStatus, type MapStatusState } from "@/lib/maps/status";
import { useOnline } from "./use-online";

declare global {
  interface Window {
    /** Called by the Maps JS API when the key is rejected (invalid, referrer denied, API not enabled). */
    gm_authFailure?: () => void;
  }
}

// Module-level: a fresh array per render would re-run the loader effect and
// silently re-attempt a failed load.
const NO_EXTRA_LIBRARIES: string[] = [];

/** A failed/offline load is retried once when the browser comes back online. */
const MAX_RETRIES = 1;

/**
 * Loads the Maps JavaScript API. This module imports @vis.gl/react-google-maps
 * and must only be reached through the lazy import in PlanMapLayer, so pages
 * that never need a map never download or execute Maps code.
 *
 * The library injects the <script> once per page (module-level singleton), so
 * remounting this provider within a session does not trigger another script
 * load. Folded into the status: no key, script failure, offline before load,
 * and auth failure.
 *
 * Auth failure: @vis.gl/react-google-maps (1.10.x) never reports it, so we
 * install `window.gm_authFailure` ourselves. Quota exhaustion
 * (OverQuotaMapError) is NOT known to invoke it and is therefore not detected.
 *
 * Retry: after a `load-failed` / `offline` status, the first `online` event
 * re-runs the loader once (the library's effect re-runs when `onLoad` changes
 * identity, which `attempt` drives). No further automatic retries; reload the
 * page to try again. Retrying never creates a Map by itself.
 */
export function MapProvider({
  apiKey,
  onStatusChange,
  children,
}: {
  apiKey: string;
  onStatusChange: (state: MapStatusState) => void;
  children: ReactNode;
}) {
  const [authFailed, setAuthFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lastReason = useRef<MapStatusState["reason"]>(undefined);

  // Changing identity per attempt is what makes the library re-run its loader.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const onLoad = useCallback(() => {}, [attempt]);

  const report = useCallback(
    (state: MapStatusState) => {
      lastReason.current = state.reason;
      onStatusChange(state);
    },
    [onStatusChange],
  );

  // gm_authFailure: chain to any previous handler, restore on cleanup. Safe
  // under StrictMode (effect runs twice, each pair restores) and with several
  // providers (each chains to the one before it; a stale handler only forwards).
  useEffect(() => {
    const previous = window.gm_authFailure;
    let active = true;
    const handler = () => {
      if (active) setAuthFailed(true);
      previous?.();
    };
    window.gm_authFailure = handler;
    return () => {
      active = false;
      if (window.gm_authFailure === handler) window.gm_authFailure = previous;
    };
  }, []);

  useEffect(() => {
    if (attempt >= MAX_RETRIES) return;
    const retry = () => {
      if (lastReason.current === "load-failed" || lastReason.current === "offline") {
        setAttempt((n) => (n < MAX_RETRIES ? n + 1 : n));
      }
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [attempt]);

  return (
    <APIProvider apiKey={apiKey} libraries={NO_EXTRA_LIBRARIES} onLoad={onLoad}>
      <StatusBridge authFailed={authFailed} onStatusChange={report} />
      {children}
    </APIProvider>
  );
}

function StatusBridge({
  authFailed,
  onStatusChange,
}: {
  authFailed: boolean;
  onStatusChange: (state: MapStatusState) => void;
}) {
  const apiStatus = useApiLoadingStatus();
  const online = useOnline();
  const { status, reason } = resolveMapStatus({ hasKey: true, online, apiStatus, authFailed });

  useEffect(() => {
    onStatusChange({ status, reason });
  }, [status, reason, onStatusChange]);

  return null;
}
