/**
 * Pure mapping from the progress form's field state to the `createProgressLog`
 * payload. Kept out of the component so the rules (one linked object, metrics
 * only when valid) are unit-tested without a DOM.
 */
import { MAX_HARVEST_KG, MAX_HEIGHT_CM, type ProgressLogInput } from "@/lib/validation";

export interface ProgressFormState {
  note: string;
  occurredAt: string;
  objectId: string | null;
  harvestKg: string;
  heightCm: string;
  photos: ProgressLogInput["photos"];
}

/** A non-negative finite number from a text field, or null when blank or invalid. */
export function parseMetric(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (text === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** True when a measurement field holds text `parseMetric` would drop, or a value the server rejects (same bounds). */
export function hasInvalidMetric(
  state: Pick<ProgressFormState, "harvestKg" | "heightCm">,
): boolean {
  const bad = (raw: string, max: number) => {
    if (raw.trim() === "") return false;
    const value = parseMetric(raw);
    return value === null || value > max;
  };
  return bad(state.harvestKg, MAX_HARVEST_KG) || bad(state.heightCm, MAX_HEIGHT_CM);
}

export function buildProgressInput(state: ProgressFormState): ProgressLogInput {
  const metrics: Record<string, number> = {};
  const harvestKg = parseMetric(state.harvestKg);
  const heightCm = parseMetric(state.heightCm);
  if (harvestKg !== null) metrics.harvestKg = harvestKg;
  if (heightCm !== null) metrics.heightCm = heightCm;

  return {
    note: state.note,
    occurredAt: state.occurredAt,
    // The Object field is the only link; bed/plant ids are legacy and no longer written.
    objectId: state.objectId,
    metrics: Object.keys(metrics).length > 0 ? metrics : undefined,
    photos: state.photos,
  };
}
