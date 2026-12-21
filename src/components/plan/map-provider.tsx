"use client";

import { APIProvider, useApiLoadingStatus } from "@vis.gl/react-google-maps";
import { useEffect, useState, type ReactNode } from "react";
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
 * There is deliberately no automatic retry: after a failure the library has
 * already bootstrapped and cannot recover in-session, so the user reloads the
 * page (see docs/google-maps.md).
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

  return (
    <APIProvider apiKey={apiKey} libraries={NO_EXTRA_LIBRARIES}>
      <StatusBridge authFailed={authFailed} onStatusChange={onStatusChange} />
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
