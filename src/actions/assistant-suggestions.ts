"use server";

import { and, asc, count, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, gardens, plantCatalog, plants, tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { todayInAppZone } from "@/lib/dates";
import { requireGardenAccess } from "@/lib/guards";
import type { SuggestionFacts } from "@/lib/assistant/suggestions";

const SAMPLE = 5;

/**
 * The facts behind the assistant's suggested questions (AI-11): garden name, how many open tasks
 * are overdue, and a few plant names. Much lighter than `getAssistantGardenState` (a count and
 * two small selects). Read-only, any member (`view`); a non-member gets `notFound`. It runs when
 * a new chat is shown and returns data to the browser only; nothing goes to a provider.
 */
export async function getAssistantSuggestionFacts(
  gardenId: string,
): Promise<ActionResult<SuggestionFacts>> {
  return withAction(async () => {
    await requireGardenAccess(gardenId, "view");
    const today = todayInAppZone();
    // Same ownership rule as the garden state: a plant belongs to the garden through its bed or,
    // bed-less, through its object. Removed plants do not count.
    const bedPlant = and(eq(beds.gardenId, gardenId), ne(plants.status, "removed"));
    const objectPlant = and(
      eq(gardenObjects.gardenId, gardenId),
      isNull(plants.bedId),
      ne(plants.status, "removed"),
    );
    const name = sql<string | null>`coalesce(${plantCatalog.nameLt}, ${plants.freeformName})`;

    const [[garden], [overdue], viaBeds, viaObjects, [bedCount], [objectCount]] = await Promise.all(
      [
        db.select({ name: gardens.name }).from(gardens).where(eq(gardens.id, gardenId)),
        db
          .select({ n: count() })
          .from(tasks)
          .where(
            and(eq(tasks.gardenId, gardenId), eq(tasks.status, "open"), lt(tasks.dueDate, today)),
          ),
        db
          .select({ name, nameEn: plantCatalog.nameEn })
          .from(plants)
          .innerJoin(beds, eq(beds.id, plants.bedId))
          .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
          .where(bedPlant)
          .orderBy(asc(plants.createdAt), asc(plants.id))
          .limit(SAMPLE),
        db
          .select({ name, nameEn: plantCatalog.nameEn })
          .from(plants)
          .innerJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
          .leftJoin(plantCatalog, eq(plantCatalog.id, plants.catalogId))
          .where(objectPlant)
          .orderBy(asc(plants.createdAt), asc(plants.id))
          .limit(SAMPLE),
        db
          .select({ n: count() })
          .from(plants)
          .innerJoin(beds, eq(beds.id, plants.bedId))
          .where(bedPlant),
        db
          .select({ n: count() })
          .from(plants)
          .innerJoin(gardenObjects, eq(gardenObjects.id, plants.objectId))
          .where(objectPlant),
      ],
    );
    if (!garden) return fail("notFound");
    return ok({
      gardenName: garden.name,
      overdueTasks: overdue?.n ?? 0,
      plants: [...viaBeds, ...viaObjects].slice(0, SAMPLE),
      plantCount: (bedCount?.n ?? 0) + (objectCount?.n ?? 0),
    });
  });
}
