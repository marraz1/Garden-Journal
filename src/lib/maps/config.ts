/**
 * Google Maps configuration. Pure so it can be unit-tested; the caller passes
 * the env values. NEXT_PUBLIC_* vars are inlined by Next.js only for literal
 * `process.env.NEXT_PUBLIC_X` reads, so the single read lives in
 * `readMapsConfigFromEnv` below and nowhere else.
 */
export interface MapsConfig {
  apiKey: string;
  /** Cloud-based map style id. Optional: Advanced Markers need one, plain imagery does not. */
  mapId?: string;
}

export function resolveMapsConfig(raw: { apiKey?: string; mapId?: string }): MapsConfig | null {
  const apiKey = raw.apiKey?.trim();
  if (!apiKey) return null;
  const mapId = raw.mapId?.trim();
  return { apiKey, ...(mapId ? { mapId } : {}) };
}

export function readMapsConfigFromEnv(): MapsConfig | null {
  return resolveMapsConfig({
    apiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
    mapId: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID,
  });
}
