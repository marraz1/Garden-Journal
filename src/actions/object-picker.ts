"use server";

import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import {
  IMAGE_PLAN_ORIGIN,
  objectsReachM,
  resolvePlanSurface,
  type ImagePlan,
} from "@/lib/plan/image-garden";
import type { PlanListInfo } from "@/lib/plan/list-view";
import type { PlanObject } from "@/lib/plan/object-layer";
import { getGarden } from "@/lib/queries/members";
import { listPlanObjectInfo, listPlanObjects } from "@/lib/queries/plan-objects";

export interface ObjectPickerData {
  objects: PlanObject[];
  info: Record<string, PlanListInfo>;
  /** Null for a V1 garden (no plan surface): "Pick on map" is not offered. */
  map: {
    origin: { lat: number; lng: number };
    center: { lat: number; lng: number };
    zoom: number;
    heading: number;
    /** What the picker draws under the objects. */
    image: ImagePlan;
    /** No picture (a garden that began on the old satellite map): no background is drawn. */
    blank: boolean;
  } | null;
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

    // Same inputs as the plan page, so the picker frames the plan identically.
    const surface = resolvePlanSurface(garden, objectsReachM(objects.map((o) => o.geometry)));
    const map = surface
      ? {
          origin: IMAGE_PLAN_ORIGIN,
          center: surface.center,
          zoom: surface.zoom,
          heading: 0,
          image: surface.image,
          blank: surface.blank,
        }
      : null;
    return ok({ objects, info, map });
  });
}
