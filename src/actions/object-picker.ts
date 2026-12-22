"use server";

import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import { resolvePlanCamera } from "@/lib/plan/camera";
import { IMAGE_PLAN_ORIGIN, resolveImagePlan, type ImagePlan } from "@/lib/plan/image-garden";
import type { PlanListInfo } from "@/lib/plan/list-view";
import type { PlanObject } from "@/lib/plan/object-layer";
import { getGarden } from "@/lib/queries/members";
import { listPlanObjectInfo, listPlanObjects } from "@/lib/queries/plan-objects";

export interface ObjectPickerData {
  objects: PlanObject[];
  info: Record<string, PlanListInfo>;
  /** Null for a V1 garden (no map): "Pick on map" is not offered. */
  map: {
    origin: { lat: number; lng: number };
    center: { lat: number; lng: number };
    zoom: number;
    heading: number;
  } | null;
  /** Set for an image garden: the picker shows the image instead of Google (no Maps code runs). */
  image?: ImagePlan | null;
}

/**
 * Everything the ObjectPicker needs for ONE garden, loaded when the picker is
 * first used rather than with every form. Both queries authorise themselves
 * (view) and are scoped by garden; the explicit guard here also covers the
 * garden lookup, so a non-member only ever sees "not found".
 */
export async function loadObjectPickerData(
  gardenId: string,
  locale: string,
): Promise<ActionResult<ObjectPickerData>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "view");
    const garden = await getGarden(gardenId);
    if (!garden) return fail("notFound");

    const lang = locale === "en" ? "en" : "lt";
    const [objects, info] = await Promise.all([
      listPlanObjects(gardenId),
      listPlanObjectInfo(gardenId, lang),
    ]);

    const camera = resolvePlanCamera(garden);
    const image = resolveImagePlan(garden);
    const map = camera
      ? {
          origin: image
            ? IMAGE_PLAN_ORIGIN
            : garden.originLat !== null && garden.originLng !== null
              ? { lat: garden.originLat, lng: garden.originLng }
              : camera.center,
          center: camera.center,
          zoom: camera.zoom,
          heading: image ? 0 : (garden.bearingDeg ?? 0),
        }
      : null;
    return ok({ objects, info, map, image });
  });
}
