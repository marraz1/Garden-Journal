/**
 * DB-backed suite for the whole-name catalogue lookup of `addPlantFromAssistant` (AI-17, #343):
 * the real query (translate-folded ILIKE, `escapeLike`) against real Postgres.
 *
 * NOT part of `npm test`: runs only with RUN_DB_TESTS=1 and a DATABASE_URL on the Neon DEV branch
 * (host contains `ep-round-dawn`). It never reads or changes the seeded catalogue: every catalogue
 * row it uses is synthetic, carries a unique tag in each name, and is deleted in afterAll.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/assistant-plants.db.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";

const h = vi.hoisted(() => ({ session: null as { user: { id: string } } | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => h.session }));

const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  (process.env.DATABASE_URL ?? "").includes(process.env.DB_TEST_HOST ?? "ep-round-dawn");
// Lower case and letters only after the prefix, so the folded form of the tag is itself.
const TAG = `qa343m${Date.now().toString(36)}`;

describe.skipIf(!enabled)("add_plant catalogue lookup (dev branch)", () => {
  let db: typeof import("@/db").db;
  let S: typeof import("@/db/schema");
  let add: typeof import("./assistant-plants").addPlantFromAssistant;
  let userId = "";
  let gardenId = "";
  let bedId = "";
  const ids: Record<string, string> = {};

  async function catalog(key: string, nameLt: string, nameEn: string, latinName: string | null) {
    const [row] = await db
      .insert(S.plantCatalog)
      .values({ nameLt, nameEn, latinName, family: "other", category: "vegetable" })
      .returning({ id: S.plantCatalog.id });
    ids[key] = row.id;
  }

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    S = await import("@/db/schema");
    ({ addPlantFromAssistant: add } = await import("./assistant-plants"));
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}@example.invalid`, name: TAG })
      .returning({ id: S.users.id });
    userId = u.id;
    h.session = { user: { id: userId } };
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: userId, name: `${TAG}-garden` })
      .returning({ id: S.gardens.id });
    gardenId = g.id;
    await db.insert(S.gardenMembers).values({ gardenId, userId, role: "owner" });
    const [b] = await db
      .insert(S.beds)
      .values({ gardenId, name: `${TAG}-bed` })
      .returning({ id: S.beds.id });
    bedId = b.id;

    await catalog("goose", `${TAG}Žąsis`, `${TAG} goose`, `${TAG} anser`);
    await catalog("abc", `${TAG}abc`, `${TAG}abc en`, null);
    await catalog("onion", `${TAG}Svogūnas`, `${TAG} onion`, null);
    await catalog("chive", `${TAG}Laiškas`, `${TAG} onion`, null);
    await catalog("special", `${TAG}100%_a\\b`, `${TAG} special`, null);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Plants first (they point at catalogue rows), then the synthetic catalogue rows, then the owner.
    if (gardenId) await db.delete(S.gardens).where(eq(S.gardens.id, gardenId));
    await db.delete(S.plantCatalog).where(like(S.plantCatalog.nameLt, `${TAG}%`));
    if (userId) await db.delete(S.users).where(eq(S.users.id, userId));
    const left = await db
      .select({ id: S.plantCatalog.id })
      .from(S.plantCatalog)
      .where(inArray(S.plantCatalog.id, Object.values(ids)));
    expect(left).toHaveLength(0);
  }, 60_000);

  async function link(name: string) {
    const r = await add(gardenId, { bedId, name });
    if (!r.ok) throw new Error(`add failed: ${r.error}`);
    const [row] = await db.select().from(S.plants).where(eq(S.plants.id, r.data.id));
    return { inCatalog: r.data.inCatalog, catalogId: row.catalogId, freeform: row.freeformName };
  }

  it("links a whole-name match and keeps no free-form name", async () => {
    expect(await link(`${TAG}Žąsis`)).toEqual({
      inCatalog: true,
      catalogId: ids.goose,
      freeform: null,
    });
  });

  it("ignores case and accents, and matches the English and Latin names", async () => {
    for (const name of [`${TAG}ZASIS`, `${TAG}zasis`, `${TAG} Goose`, `${TAG} ANSER`]) {
      expect((await link(name)).catalogId, name).toBe(ids.goose);
    }
  });

  it("a partial name, or a name with a wildcard, is not a link (saved as typed)", async () => {
    for (const name of [`${TAG}ab`, `${TAG}%`, `${TAG}ab_`, `${TAG}a%c`, `${TAG}\\`, "%"]) {
      expect(await link(name), name).toEqual({ inCatalog: false, catalogId: null, freeform: name });
    }
  });

  it("percent, underscore and backslash in a catalogue name match literally", async () => {
    expect((await link(`${TAG}100%_a\\b`)).catalogId).toBe(ids.special);
    // The same shape with other characters in place of the wildcards does not match.
    expect((await link(`${TAG}100xya\\b`)).catalogId).toBeNull();
  });

  it("a name shared by two entries is not linked unless the Lithuanian name settles it", async () => {
    expect(await link(`${TAG} onion`)).toMatchObject({ inCatalog: false, catalogId: null });
    expect((await link(`${TAG}Svogūnas`)).catalogId).toBe(ids.onion);
    expect((await link(`${TAG}Laiškas`)).catalogId).toBe(ids.chive);
  });
});
