import "server-only";
import { and, asc, count, desc, eq, gte, isNull, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import { beds, plants, progressLogs, progressPhotos, tasks } from "@/db/schema";
import { todayInAppZone, weekBounds } from "@/lib/dates";

export interface DashboardData {
  today: string;
  overdueCount: number;
  weekTaskCount: number;
  latestPhoto: { url: string; logId: string; note: string | null } | null;
  counts: { beds: number; plants: number };
}

export async function getDashboardData(gardenId: string): Promise<DashboardData> {
  const today = todayInAppZone();
  const { end: weekEnd } = weekBounds(today);

  const [overdue, weekTasks, latestPhoto, bedCount, plantCount] = await Promise.all([
    db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.gardenId, gardenId),
          eq(tasks.status, "open"),
          lte(tasks.dueDate, addOneDayBefore(today)),
        ),
      ),

    db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.gardenId, gardenId),
          eq(tasks.status, "open"),
          gte(tasks.dueDate, today),
          lte(tasks.dueDate, weekEnd),
        ),
      ),

    db
      .select({ url: progressPhotos.url, logId: progressLogs.id, note: progressLogs.note })
      .from(progressPhotos)
      .innerJoin(progressLogs, eq(progressLogs.id, progressPhotos.logId))
      .where(eq(progressLogs.gardenId, gardenId))
      .orderBy(
        desc(progressLogs.occurredAt),
        desc(progressLogs.createdAt),
        desc(progressLogs.id),
        asc(progressPhotos.sortOrder),
      )
      .limit(1),

    // The V1 list only: a V2 bed detail row (object_id set) is a map object, counted by the plan summary.
    db
      .select({ value: count() })
      .from(beds)
      .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId))),

    db
      .select({ value: count() })
      .from(plants)
      .innerJoin(beds, eq(beds.id, plants.bedId))
      .where(and(eq(beds.gardenId, gardenId), isNull(beds.objectId), ne(plants.status, "removed"))),
  ]);

  return {
    today,
    overdueCount: overdue[0]?.value ?? 0,
    weekTaskCount: weekTasks[0]?.value ?? 0,
    latestPhoto: latestPhoto[0] ?? null,
    counts: { beds: bedCount[0]?.value ?? 0, plants: plantCount[0]?.value ?? 0 },
  };
}

/** The day before `isoDate` — used to count strictly overdue tasks. */
function addOneDayBefore(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
