import "server-only";
import { cache } from "react";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { gardenMembers, gardens, users, type MemberRole } from "@/db/schema";
import { requireGardenAccess } from "@/lib/guards";

export interface MemberRow {
  userId: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: MemberRole;
}

export async function listMembers(gardenId: string): Promise<MemberRow[]> {
  return db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      image: users.image,
      role: gardenMembers.role,
    })
    .from(gardenMembers)
    .innerJoin(users, eq(users.id, gardenMembers.userId))
    .where(eq(gardenMembers.gardenId, gardenId))
    .orderBy(asc(gardenMembers.joinedAt));
}

/**
 * The garden row. Wrapped in React `cache()` so the layout and the page of one render
 * pass share a single query. The memo lives only for that request's render, so a mutation
 * (its own request) and the revalidated re-render always read fresh data. Authorises
 * itself (view); a non-member gets the guard's not-found error, never the row.
 */
export const getGarden = cache(async (gardenId: string) => {
  await requireGardenAccess(gardenId, "view");
  const [garden] = await db.select().from(gardens).where(eq(gardens.id, gardenId)).limit(1);
  return garden ?? null;
});
