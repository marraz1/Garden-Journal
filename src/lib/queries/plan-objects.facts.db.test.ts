/**
 * DB-backed check of the `>= 0` guard in the harvest sum of `listPlanObjectFacts`.
 * NOT part of `npm test`: it only runs when RUN_DB_TESTS=1 and DATABASE_URL points at the
 * Neon DEV branch (host contains `ep-round-dawn`). Synthetic rows with a unique tag,
 * deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/plan-objects.facts.db.test.ts
 *
 * The server schema refuses a negative metric, so a negative can only be stored by older
 * rows or by raw SQL; the read path must still ignore it rather than subtract it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !(process.env.DATABASE_URL ?? "").includes("ep-broad-poetry");
const TAG = `qa193-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("listPlanObjectFacts harvest guard against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let facts: typeof import("@/lib/queries/plan-objects");
  let userId = "";
  let gardenId = "";

  const rect = { type: "rect", x: 3, y: 3, w: 2, h: 1, rot: 0 };
  const bed = async (name: string) => {
    const [o] = await db
      .insert(S.gardenObjects)
      .values({ gardenId, kind: "bed", name: `${TAG}-${name}`, geometry: rect })
      .returning({ id: S.gardenObjects.id });
    return o.id;
  };
  const log = (objectId: string, metrics: Record<string, unknown> | null) =>
    db.insert(S.progressLogs).values({
      gardenId,
      objectId,
      authorId: userId,
      occurredAt: new Date("2026-06-15T09:00:00Z"),
      note: `${TAG}-log`,
      metrics: metrics as never,
    });

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    facts = await import("@/lib/queries/plan-objects");
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userId, name: `${TAG}-garden` })
      .returning({ id: S.gardens.id });
    gardenId = g.id;
    await db.insert(S.gardenMembers).values({ gardenId, userId, role: "owner" });
    h.session = { user: { id: userId } };
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Cascades remove members, objects and logs.
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
  }, 60_000);

  it("ignores a stored negative harvestKg in the sum (number and string forms)", async () => {
    const mixed = await bed("mixed");
    await log(mixed, { harvestKg: 3 });
    await log(mixed, { harvestKg: -5 }); // raw-SQL / legacy negative number
    await log(mixed, { harvestKg: "-2" }); // legacy negative string
    await log(mixed, { harvestKg: "1,5" });
    const onlyNegative = await bed("negative");
    await log(onlyNegative, { harvestKg: -7 });

    const out = await facts.listPlanObjectFacts(gardenId, "en");
    // Without the guard the number branch would add -5 and give -0.5 kg.
    expect(out[mixed].harvest).toEqual({ year: 2026, kg: 4.5 });
    expect(out[mixed].entries).toBe(4);
    // Only a negative: nothing to sum, so no harvest at all rather than a negative one.
    expect(out[onlyNegative].harvest).toBeNull();
    expect(out[onlyNegative].entries).toBe(1);
  }, 60_000);
});
