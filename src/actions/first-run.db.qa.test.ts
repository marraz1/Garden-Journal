/**
 * DB-backed QA for V2-23 first-run. Runs only with RUN_DB_TESTS=1 on the Neon DEV branch.
 * RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/first-run.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa30-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("V2-23 first run on a real new garden (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  const userIds: Record<string, string> = {};
  let gardenId = "";
  const baseline: Record<string, number> = {};
  const count = async (t: string) =>
    ((await db.execute(sql.raw(`select count(*)::int c from "${t}"`))).rows[0] as { c: number }).c;

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    for (const t of ["user", "garden", "garden_member", "garden_object", "bed"])
      baseline[t] = await count(t);
    for (const who of ["owner", "editor", "viewer"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${who}@example.invalid`, name: `${TAG}-${who}` })
        .returning({ id: S.users.id });
      userIds[who] = u.id;
    }
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    await db.delete(S.users).where(inArray(S.users.id, Object.values(userIds)));
    for (const t of Object.keys(baseline)) {
      const now = await count(t);
      console.log(`[cleanup] ${t}: baseline ${baseline[t]}, now ${now}`);
      expect(now).toBe(baseline[t]);
    }
  }, 60_000);

  it("fresh garden -> bed -> delete bed", async () => {
    const { syncLawn } = await import("@/lib/lawn-sync");
    const { createObject, deleteObject } = await import("@/actions/objects");
    const { listPlanObjects } = await import("@/lib/queries/plan-objects");
    const { shouldShowFirstRun, isEmptyPlan } = await import("@/lib/plan/first-run");
    const { can } = await import("@/lib/permissions");

    h.session = { user: { id: userIds.owner } };
    // A map-era garden (outline, no picture): the plan page still opens it.
    const [garden] = await db
      .insert(S.gardens)
      .values({
        ownerId: userIds.owner,
        name: `${TAG}-g`,
        boundary: {
          type: "Polygon",
          coordinates: [
            [
              [25.28, 54.68],
              [25.2801, 54.68],
              [25.2801, 54.6801],
              [25.28, 54.6801],
              [25.28, 54.68],
            ],
          ],
        },
        areaM2: "50",
        originLat: 54.68005,
        originLng: 25.28005,
      })
      .returning({ id: S.gardens.id });
    gardenId = garden.id;
    await db.insert(S.gardenMembers).values({ gardenId, userId: userIds.owner, role: "owner" });
    await db.transaction((tx) => syncLawn(tx, gardenId));
    await db.insert(S.gardenMembers).values([
      { gardenId, userId: userIds.editor, role: "editor" },
      { gardenId, userId: userIds.viewer, role: "viewer" },
    ]);

    const roles = { owner: "owner", editor: "editor", viewer: "viewer" } as const;
    const show = async (who: keyof typeof roles) => {
      h.session = { user: { id: userIds[who] } };
      const objs = await listPlanObjects(gardenId);
      return {
        kinds: objs.map((o) => o.kind),
        show: shouldShowFirstRun(objs, can(roles[who], "editContent"), true),
      };
    };

    const o1 = await show("owner");
    console.log("fresh garden kinds:", o1.kinds);
    expect(o1.kinds).toEqual(["lawn"]);
    h.session = { user: { id: userIds.owner } };
    expect(isEmptyPlan(await listPlanObjects(gardenId))).toBe(true);
    expect(o1.show).toBe(true);
    expect((await show("editor")).show).toBe(true);
    expect((await show("viewer")).show).toBe(false);

    h.session = { user: { id: userIds.owner } };
    const c = await createObject(gardenId, {
      kind: "bed",
      name: "b",
      geometry: { type: "rect", x: 0, y: 0, w: 2, h: 2, rot: 0 },
    });
    expect(c.ok).toBe(true);
    const o2 = await show("owner");
    console.log("after bed kinds:", o2.kinds);
    expect(o2.show).toBe(false);
    expect((await show("editor")).show).toBe(false);

    h.session = { user: { id: userIds.owner } };
    const d = await deleteObject(gardenId, (c as { data: { id: string } }).data.id);
    expect(d.ok).toBe(true);
    const o3 = await show("owner");
    console.log("after delete kinds:", o3.kinds);
    expect(o3.show).toBe(true);
  }, 120_000);
});
