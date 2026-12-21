/**
 * Step 1a of the new-garden wizard: find the plot. Pure logic (no React, no
 * Maps JS) so it can be unit-tested with mocked `fetch` / `geolocation`.
 *
 * Places data is read through the Places API (New) REST endpoints with the
 * same browser key as the map (referrer-restricted, see docs/google-maps.md).
 * Nothing returned by Google is persisted.
 */

import type { LngLat } from "@/lib/geo";
import { canContinue, MAX_CORNERS } from "./boundary-metrics";

export interface LatLng {
  lat: number;
  lng: number;
}

/** Geographic centre of Lithuania (near Panevezys), shown when the device location is unknown. */
export const LITHUANIA_CENTER: LatLng = { lat: 55.1694, lng: 23.8813 };
/** Whole country in view on a phone-sized map. */
export const LITHUANIA_ZOOM = 7;
/** Zoom after a device fix: street level. */
export const DEVICE_ZOOM = 17;
/** Zoom after choosing an address: plot level. */
export const PLACE_ZOOM = 19;

export const MIN_QUERY_LENGTH = 3;
export const SUGGESTION_LIMIT = 5;

export interface PlaceSuggestion {
  placeId: string;
  /** Full text, e.g. "Sodu g. 12, Pavyzdziu k., Lietuva". */
  text: string;
  main: string;
  secondary: string;
}

export interface PlaceLocation {
  location: LatLng;
  address: string | null;
}

export type SearchFailure = "unavailable";

export type SearchResult =
  { ok: true; suggestions: PlaceSuggestion[] } | { ok: false; error: SearchFailure };

export type PlaceResult = { ok: true; place: PlaceLocation } | { ok: false; error: SearchFailure };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const PLACES_BASE = "https://places.googleapis.com/v1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function validLatLng(lat: unknown, lng: unknown): LatLng | null {
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Defensive: keeps only well-formed predictions, caps the list. */
export function parseAutocomplete(body: unknown): PlaceSuggestion[] {
  if (!isRecord(body) || !Array.isArray(body.suggestions)) return [];
  const out: PlaceSuggestion[] = [];
  for (const s of body.suggestions) {
    if (!isRecord(s) || !isRecord(s.placePrediction)) continue;
    const p = s.placePrediction;
    const placeId = str(p.placeId);
    const text = isRecord(p.text) ? str(p.text.text) : null;
    if (!placeId || !text) continue;
    const sf = isRecord(p.structuredFormat) ? p.structuredFormat : {};
    const main = (isRecord(sf.mainText) ? str(sf.mainText.text) : null) ?? text;
    const secondary = (isRecord(sf.secondaryText) ? str(sf.secondaryText.text) : null) ?? "";
    out.push({ placeId, text, main, secondary });
    if (out.length >= SUGGESTION_LIMIT) break;
  }
  return out;
}

export function parsePlace(body: unknown): PlaceLocation | null {
  if (!isRecord(body) || !isRecord(body.location)) return null;
  const location = validLatLng(body.location.latitude, body.location.longitude);
  if (!location) return null;
  return { location, address: str(body.formattedAddress) };
}

/**
 * Autocomplete. An empty list is a legitimate "address not found"; a network
 * or HTTP failure (bad key, API disabled, offline) is `unavailable`.
 */
export async function searchPlaces(
  input: {
    query: string;
    apiKey: string;
    sessionToken: string;
    languageCode?: string;
    signal?: AbortSignal;
  },
  fetchImpl: FetchLike = fetch,
): Promise<SearchResult> {
  const query = input.query.trim();
  if (query.length < MIN_QUERY_LENGTH) return { ok: true, suggestions: [] };
  try {
    const res = await fetchImpl(`${PLACES_BASE}/places:autocomplete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": input.apiKey },
      body: JSON.stringify({
        input: query,
        sessionToken: input.sessionToken,
        languageCode: input.languageCode,
        regionCode: "LT",
      }),
      signal: input.signal,
    });
    if (!res.ok) return { ok: false, error: "unavailable" };
    return { ok: true, suggestions: parseAutocomplete(await res.json()) };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return { ok: false, error: "unavailable" };
  }
}

/** Resolves a chosen suggestion to coordinates; closes the billing session. */
export async function fetchPlaceLocation(
  input: { placeId: string; apiKey: string; sessionToken: string; languageCode?: string },
  fetchImpl: FetchLike = fetch,
): Promise<PlaceResult> {
  const params = new URLSearchParams({ sessionToken: input.sessionToken });
  if (input.languageCode) params.set("languageCode", input.languageCode);
  try {
    const res = await fetchImpl(
      `${PLACES_BASE}/places/${encodeURIComponent(input.placeId)}?${params}`,
      {
        headers: {
          "X-Goog-Api-Key": input.apiKey,
          "X-Goog-FieldMask": "location,formattedAddress",
        },
      },
    );
    if (!res.ok) return { ok: false, error: "unavailable" };
    const place = parsePlace(await res.json());
    return place ? { ok: true, place } : { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

export type DeviceLocationResult =
  { ok: true; location: LatLng } | { ok: false; reason: "denied" | "unavailable" };

interface GeolocationLike {
  getCurrentPosition(
    success: (pos: { coords: { latitude: number; longitude: number } }) => void,
    error: (err: { code: number }) => void,
    options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
  ): void;
}

const PERMISSION_DENIED = 1;

/**
 * Device location, never throws. `denied` = the user (or browser policy)
 * refused; everything else (no API, timeout, no fix, bad coordinates) is
 * `unavailable`. Both leave the flow usable: the user pans the map by hand.
 */
export function requestDeviceLocation(
  geo: GeolocationLike | undefined | null,
): Promise<DeviceLocationResult> {
  if (!geo) return Promise.resolve({ ok: false, reason: "unavailable" });
  return new Promise((resolve) => {
    try {
      geo.getCurrentPosition(
        (pos) => {
          const location = validLatLng(pos.coords.latitude, pos.coords.longitude);
          resolve(location ? { ok: true, location } : { ok: false, reason: "unavailable" });
        },
        (err) =>
          resolve({
            ok: false,
            reason: err.code === PERMISSION_DENIED ? "denied" : "unavailable",
          }),
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
      );
    } catch {
      resolve({ ok: false, reason: "unavailable" });
    }
  });
}

/** Wizard state. Lives on the client only; nothing is persisted before step 2 submits. */
export interface WizardView {
  center: LatLng;
  zoom: number;
}

export interface WizardState {
  step: 1 | 2;
  /**
   * Sub-step of step 1: 1a `locate` (find the plot), 1b `boundary` (outline
   * it). Meaningless on step 2, where it stays `boundary` so Back lands there.
   */
  part: "locate" | "boundary";
  /** Latest camera of the step 1a map; step 1b starts from it when there is no boundary yet. */
  view: WizardView;
  /** Address picked in search, used later to suggest a garden name. */
  address: string | null;
  /**
   * Outline of the plot, open ring of `[lng, lat]` (no repeated closing
   * point). `null` until the boundary editor seeds its default rectangle;
   * kept when the user steps Back so nothing drawn is lost.
   */
  boundary: LngLat[] | null;
  /**
   * Name the user typed in step 2; `null` until they edit it, so the
   * suggestion keeps following the address. Kept across Back/Next.
   */
  name: string | null;
}

export type WizardAction =
  | { type: "view"; view: WizardView }
  | { type: "address"; address: string | null }
  | { type: "boundary"; ring: LngLat[] | null }
  | { type: "name"; name: string }
  | { type: "next" }
  | { type: "back" };

/** True while the camera is still the untouched Lithuania default. */
export function isDefaultView(view: WizardView): boolean {
  return (
    view.zoom === LITHUANIA_ZOOM &&
    view.center.lat === LITHUANIA_CENTER.lat &&
    view.center.lng === LITHUANIA_CENTER.lng
  );
}

export const initialWizardState: WizardState = {
  step: 1,
  part: "locate",
  view: { center: LITHUANIA_CENTER, zoom: LITHUANIA_ZOOM },
  address: null,
  boundary: null,
  name: null,
};

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "view":
      return { ...state, view: action.view };
    case "address":
      return { ...state, address: action.address };
    case "boundary":
      // Beyond the server cap there is nothing valid to keep; the editor never produces it.
      if (action.ring && action.ring.length > MAX_CORNERS) return state;
      return { ...state, boundary: action.ring };
    case "name":
      return { ...state, name: action.name };
    case "next":
      if (state.step === 2) return state;
      if (state.part === "locate") return { ...state, part: "boundary" };
      // Leaving the boundary step needs a valid boundary (R1.5), checked on the
      // state itself so a stale or crossing ring can never reach step 2.
      return canContinue(state.boundary) ? { ...state, step: 2 } : state;
    case "back":
      if (state.step === 2) return { ...state, step: 1, part: "boundary" };
      return state.part === "boundary" ? { ...state, part: "locate" } : state;
  }
}
