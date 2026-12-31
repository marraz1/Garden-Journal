"use server";

import { and, eq, ilike, or, sql, type SQLWrapper } from "drizzle-orm";
import { isValid, parseISO, format } from "date-fns";
import { z } from "zod";
import { db } from "@/db";
import { beds, plantCatalog } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { FOLD_FROM, FOLD_TO, escapeLike, foldText } from "@/lib/catalog-search";
import { requireGardenAccess } from "@/lib/guards";
import { pickCatalogMatch } from "@/lib/assistant/plant-match";
import { createPlant } from "@/actions/plants";

/**
 * Backs the assistant tool `add_plant` (AI-17, #343): puts one plant into an existing bed.
 *
 * The garden comes from the app (the chat's active garden), never from the model. The model names a
 * bed id from `get_garden_state`; the bed must belong to that garden, otherwise the answer is the
 * same `notFound` as for an unknown id. The catalogue is never chosen by id by the model either:
 * the server looks the typed name up, so a plant that is in the catalogue is linked to its entry
 * and any other name is saved as the user wrote it.
 */
const NAME_MAX = 80;

const addPlantSchema = z
  .object({
    bedId: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(NAME_MAX),
    variety: z.string().trim().max(NAME_MAX).optional(),
    quantity: z.number().int().min(1).max(10_000).optional(),
    plantedDate: z.string().optional(),
    status: z.enum(["planned", "planted"]).optional(),
  })
  .strict();

function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseISO(value);
  return isValid(parsed) && format(parsed, "yyyy-MM-dd") === value;
}

export interface AssistantAddedPlant {
  id: string;
  bedId: string;
  bedName: string;
  /** What was saved: the catalogue's Lithuanian name when linked, otherwise the user's own words. */
  name: string;
  /** True when the plant is linked to its catalogue entry. */
  inCatalog: boolean;
}

async function findCatalogEntry(name: string) {
  const folded = (column: SQLWrapper) => sql`translate(${column}, ${FOLD_FROM}, ${FOLD_TO})`;
  // No wildcards: ILIKE without % is a case-insensitive whole-name comparison.
  const term = escapeLike(foldText(name));
  const rows = await db
    .select({
      id: plantCatalog.id,
      nameLt: plantCatalog.nameLt,
      nameEn: plantCatalog.nameEn,
      latinName: plantCatalog.latinName,
    })
    .from(plantCatalog)
    .where(
      or(
        ilike(folded(plantCatalog.nameLt), term),
        ilike(folded(plantCatalog.nameEn), term),
        ilike(folded(plantCatalog.latinName), term),
      ),
    )
    .limit(5);
  return pickCatalogMatch(name, rows);
}

export async function addPlantFromAssistant(
  gardenId: string,
  input: unknown,
): Promise<ActionResult<AssistantAddedPlant>> {
  return withAction(async () => {
    if (typeof gardenId !== "string" || gardenId.length === 0) return fail("notFound");
    // First, before any argument is looked at: a non-member learns nothing, a viewer is refused.
    await requireGardenAccess(gardenId, "editContent");

    const parsed = addPlantSchema.safeParse(input);
    if (!parsed.success) {
      return fail("required", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    }
    const data = parsed.data;
    if (data.plantedDate !== undefined && !isRealIsoDate(data.plantedDate)) {
      return fail("invalidDate");
    }

    // The bed has to be in this garden: an id from another garden is simply not found.
    const [bed] = await db
      .select({ id: beds.id, name: beds.name })
      .from(beds)
      .where(and(eq(beds.id, data.bedId), eq(beds.gardenId, gardenId)))
      .limit(1);
    if (!bed) return fail("notFound");

    const entry = await findCatalogEntry(data.name);
    const created = await createPlant({
      bedId: bed.id,
      catalogId: entry?.id ?? null,
      freeformName: entry ? "" : data.name,
      variety: data.variety ?? "",
      quantity: data.quantity,
      plantedDate: data.plantedDate ?? "",
      status: data.status ?? "planned",
    });
    if (!created.ok) return created;

    return ok({
      id: created.data.id,
      bedId: bed.id,
      bedName: bed.name,
      name: entry ? entry.nameLt : data.name,
      inCatalog: entry !== null,
    });
  });
}
