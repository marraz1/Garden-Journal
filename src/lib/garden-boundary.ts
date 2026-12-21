/**
 * Pure (no I/O) parts of the map-garden server actions: input schemas and the
 * boundary -> {origin, area} computation. Kept out of `src/actions/gardens.ts`
 * so they can be unit-tested without a database or a session.
 *
 * Lives next to (not inside) `validation.ts` to keep that shared file free of
 * merge conflicts; it follows the same conventions (Zod, message keys as
 * issue messages).
 */
import { z } from "zod";
import { validateBoundary, type GeoOrigin, type LngLat } from "@/lib/geo";

/** Same limits as the V1 garden form (`gardenSchema`). */
export const GARDEN_NAME_MAX = 80;
export const GARDEN_ADDRESS_MAX = 200;
/** Distinct corners. Hand-drawn plots have tens; this only rejects garbage/DoS. */
export const MAX_BOUNDARY_VERTICES = 200;

const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);
/** `[lng, lat]` only. Altitude or extra members are rejected, not silently kept. */
const position = z.tuple([lng, lat]);

/**
 * GeoJSON Polygon with exactly one (outer) ring; holes are rejected. The ring
 * may be open or closed, the closing point does not count towards the cap.
 * Unknown keys (e.g. a client-sent `area`) are stripped by Zod.
 */
export const boundarySchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z
    .tuple([
      z
        .array(position)
        .min(1)
        .max(MAX_BOUNDARY_VERTICES + 1),
    ])
    .refine(([ring]) => distinctCorners(ring).length <= MAX_BOUNDARY_VERTICES),
});
export type BoundaryInput = z.infer<typeof boundarySchema>;

/** Any C0/C1 control character (incl. NUL, which Postgres text rejects). */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;
/** Zero-width/format characters and NBSP render as nothing. */
const INVISIBLE_CHARS = /[\s\u00a0\u200b-\u200d\u2060\ufeff]/g;
const hasVisibleChar = (v: string) => v.replace(INVISIBLE_CHARS, "").length > 0;
const singleLine = (v: string) => !CONTROL_CHARS.test(v);

/**
 * Garden name rules, shared with the wizard form so the inline error and the
 * server verdict can never disagree. Issue messages are `errors.*` keys.
 */
export const gardenNameSchema = z
  .string()
  .trim()
  .min(1, "required")
  .max(GARDEN_NAME_MAX, "tooLong")
  .refine(singleLine, "required")
  .refine(hasVisibleChar, "required");

export const createGardenFromMapSchema = z.object({
  name: gardenNameSchema,
  // null/undefined/blank/invisible-only all mean "no address" and store null.
  address: z
    .string()
    .trim()
    .max(GARDEN_ADDRESS_MAX, "tooLong")
    .refine(singleLine, "required")
    .nullish()
    .transform((v) => (v && hasVisibleChar(v) ? v : null)),
  boundary: boundarySchema,
});

function distinctCorners(ring: readonly (readonly [number, number])[]) {
  const first = ring[0];
  const last = ring[ring.length - 1];
  const closed = ring.length > 1 && first[0] === last[0] && first[1] === last[1];
  return closed ? ring.slice(0, -1) : ring;
}

/**
 * Origin of the local metre frame: centre of the boundary's bounding box.
 * Longitudes are unwrapped relative to the first corner so a plot straddling
 * the antimeridian is centred correctly. Deterministic and always inside the
 * plot's extent, which keeps projection distortion minimal.
 */
export function originFromRing(ring: readonly LngLat[]): GeoOrigin {
  const base = ring[0][0];
  const unwrap = (x: number) => base + ((((x - base + 180) % 360) + 360) % 360) - 180;
  const lngs = ring.map((p) => unwrap(p[0]));
  const lats = ring.map((p) => p[1]);
  const centreLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const wrapped = ((((centreLng + 180) % 360) + 360) % 360) - 180;
  return { lng: wrapped, lat: (Math.min(...lats) + Math.max(...lats)) / 2 };
}

export type BoundaryComputation =
  | {
      ok: true;
      /** Normalised, closed GeoJSON Polygon, safe to persist. */
      boundary: { type: "Polygon"; coordinates: number[][][] };
      origin: GeoOrigin;
      /** Server-computed geodesic area, as the string Postgres `numeric` takes. */
      areaM2: string;
    }
  | { ok: false; error: "boundaryInvalid" | "boundaryTooSmall" };

/**
 * Validates a parsed boundary and derives everything persisted from it. The
 * area is ALWAYS computed here. `keepOrigin` is the garden's existing origin:
 * plan objects are stored in metres from it, so it must not move once set.
 */
export function computeBoundary(
  input: BoundaryInput,
  keepOrigin?: GeoOrigin | null,
): BoundaryComputation {
  const ring = distinctCorners(input.coordinates[0]) as LngLat[];
  const origin = keepOrigin ?? originFromRing(ring);
  const result = validateBoundary(ring, origin);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error === "tooSmall" ? "boundaryTooSmall" : "boundaryInvalid",
    };
  }
  return {
    ok: true,
    boundary: {
      type: "Polygon",
      coordinates: [[...ring.map((p) => [p[0], p[1]]), [ring[0][0], ring[0][1]]]],
    },
    origin,
    areaM2: result.areaM2.toFixed(2),
  };
}
