"use server";

import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, gardens, tasks } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { agentTrialEnabled } from "@/lib/agent-trial/config";
import { requireGardenAccess } from "@/lib/guards";

export interface GardenSummary {
  name: string;
  role: string;
  beds: number;
  objects: number;
  openTasks: number;
}

/**
 * AI-01 trial tool: a small read-only garden summary. Same guard as every garden
 * loader; a non-member gets `notFound`. Counts only, no free text from other members.
 */
export async function getGardenSummary(gardenId: string): Promise<ActionResult<GardenSummary>> {
  if (!agentTrialEnabled()) return fail("notFound");
  return withAction(async () => {
    if (typeof gardenId !== "string" || gardenId.length === 0 || gardenId.length > 64) {
      return fail("notFound");
    }
    const { role } = await requireGardenAccess(gardenId, "view");
    const [garden] = await db
      .select({ name: gardens.name })
      .from(gardens)
      .where(eq(gardens.id, gardenId));
    if (!garden) return fail("notFound");
    const [[bedRow], [objectRow], [taskRow]] = await Promise.all([
      db.select({ n: count() }).from(beds).where(eq(beds.gardenId, gardenId)),
      db.select({ n: count() }).from(gardenObjects).where(eq(gardenObjects.gardenId, gardenId)),
      db
        .select({ n: count() })
        .from(tasks)
        .where(and(eq(tasks.gardenId, gardenId), eq(tasks.status, "open"))),
    ]);
    return ok({
      name: garden.name,
      role,
      beds: bedRow?.n ?? 0,
      objects: objectRow?.n ?? 0,
      openTasks: taskRow?.n ?? 0,
    });
  });
}
