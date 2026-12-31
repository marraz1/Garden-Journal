/**
 * DB-backed check for `listV1GridBeds` (#136 / #190): a garden WITHOUT a
 * boundary that also owns V2 beds (a bed linked to a map object) must list only
 * its V1 grid beds, so `linkV1Plan` never converts a bed twice. This is what
 * `isNull(beds.objectId)` guarantees.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on
 * the Neon DEV branch (host contains `ep-round-dawn`). Synthetic rows tagged
 * and deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/lib/queries/v1-beds.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("server-only", () => ({}));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
const TAG = `qa190-v1-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("listV1GridBeds against the Neon dev branch", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let list: typeof import("./v1-beds").listV1GridBeds;
  let userId = "";
  const gardenIds: string[] = [];

  async function garden(label: string) {
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userId, name: `${TAG}-${label}` }) // no boundary: a V1 garden
      .returning({ id: S.gardens.id });
    gardenIds.push(g.id);
    return g.id;
  }
  async function v1Bed(gardenId: string, name: string, gridX: number) {
    await db.insert(S.beds).values({ gardenId, name, gridX, gridY: 1, gridW: 3, gridH: 2 });
  }
  /** A V2 bed: a map object of kind bed plus its detail row pointing at it. */
  async function v2Bed(gardenId: string, name: string) {
    const [o] = await db
      .insert(S.gardenObjects)
      .values({
        gardenId,
        kind: "bed",
        name,
        geometry: { type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 },
      })
      .returning({ id: S.gardenObjects.id });
    await db
      .insert(S.beds)
      .values({ gardenId, name, objectId: o.id, objectKind: "bed", gridX: 99, gridY: 99 });
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    ({ listV1GridBeds: list } = await import("./v1-beds"));
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Deleting the gardens cascades beds and objects.
    for (const id of gardenIds) await db.delete(S.gardens).where(eq(S.gardens.id, id));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
  }, 60_000);

  it("a boundary-less garden with V1 and V2 beds lists only the V1 grid beds", async () => {
    const g = await garden("mixed");
    await v1Bed(g, "v1-a", 0);
    await v1Bed(g, "v1-b", 4);
    await v2Bed(g, "v2-x");
    await v2Bed(g, "v2-y");
    const rows = await list(g);
    expect(rows.map((r) => r.gridX).sort()).toEqual([0, 4]);
    expect(rows.every((r) => r.gridX !== 99)).toBe(true);
  }, 60_000);

  it("a garden with only V2 beds lists none", async () => {
    const g = await garden("v2only");
    await v2Bed(g, "v2-only");
    expect(await list(g)).toEqual([]);
  }, 60_000);

  it("never lists another garden's beds", async () => {
    const a = await garden("iso-a");
    const b = await garden("iso-b");
    await v1Bed(a, "a1", 1);
    await v1Bed(b, "b1", 2);
    expect((await list(a)).map((r) => r.gridX)).toEqual([1]);
  }, 60_000);
});
