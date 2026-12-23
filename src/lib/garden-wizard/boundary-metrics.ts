/**
 * Live metrics and validation of the boundary drawn in wizard step 1b
 * (R1.4, R1.5). Pure: no React, no Maps.
 *
 * It uses the same origin (`originFromRing`) and the same validator
 * (`validateBoundary`) as `computeBoundary`, which the server action runs, so
 * the area shown is the area that will be stored (the server rounds to 0.01 m²).
 */
import { MAX_BOUNDARY_VERTICES, originFromRing } from "@/lib/garden-boundary";
import { validateBoundary, type LngLat } from "@/lib/geo";

/** Corner cap shared with the server schema. */
export const MAX_CORNERS = MAX_BOUNDARY_VERTICES;

/** 1 are = 100 m². */
const M2_PER_ARE = 100;

export type BoundaryAssessment =
  | { status: "none" }
  /** Self-intersecting or otherwise unusable shape: `errors.boundaryInvalid`. */
  | { status: "invalid" }
  /** `errors.boundaryTooSmall`. */
  | { status: "tooSmall" }
  | {
      status: "ok";
      areaM2: number;
      perimeterM: number;
      corners: number;
      /** True when no further corner may be added. */
      atLimit: boolean;
    };

/** Single source of truth for "may the user continue with this ring". */
export function assessBoundary(ring: readonly LngLat[] | null): BoundaryAssessment {
  if (!ring || ring.length === 0) return { status: "none" };
  // The server rejects more than the cap; never let such a ring through.
  if (ring.length > MAX_CORNERS) return { status: "invalid" };
  const result = validateBoundary(ring, originFromRing(ring));
  if (!result.ok) return { status: result.error === "tooSmall" ? "tooSmall" : "invalid" };
  return {
    status: "ok",
    areaM2: result.areaM2,
    perimeterM: result.perimeterM,
    corners: result.corners,
    atLimit: result.corners >= MAX_CORNERS,
  };
}

/** True when the wizard may leave step 1b with this ring. */
export function canContinue(ring: readonly LngLat[] | null): boolean {
  return assessBoundary(ring).status === "ok";
}

export interface FormattedMetrics {
  /** Whole square metres, e.g. "3 420" (lt) / "3,420" (en). */
  areaM2: string;
  /** Ares with one decimal, e.g. "34,2" (lt) / "34.2" (en). */
  ares: string;
  /** Whole metres. */
  perimeterM: string;
  corners: number;
}

/**
 * Locale-aware display values (decimal comma in lt). Ares derive from the
 * same whole-m² figure that is shown, so the two cannot disagree through
 * rounding (9 994,9 m² reads "9 995 m² · 100,0 a", not "· 99,9 a").
 */
export function formatMetrics(
  m: { areaM2: number; perimeterM: number; corners: number },
  locale: string,
): FormattedMetrics {
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const wholeM2 = Math.round(m.areaM2);
  return {
    areaM2: whole.format(wholeM2),
    ares: one.format(wholeM2 / M2_PER_ARE),
    perimeterM: whole.format(m.perimeterM),
    corners: m.corners,
  };
}
