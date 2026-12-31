/**
 * AW-55 QA: DB-backed run of `importCarePlan` against the Neon DEV branch.
 * NOT part of `npm test`: needs RUN_DB_TESTS=1 and DATABASE_URL on ep-round-dawn.
 * Auth is mocked (a session user); guards, action and DB are real. All rows are
 * tagged and removed afterwards.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/care-plan-import.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { count, eq, inArray } from "drizzle-orm";
import { fileText, task } from "@/lib/care/plan-export.testkit";

const url = process.env.DATABASE_URL ?? "";
const enabled =
  process.env.RUN_DB_TESTS === "1" &&
  url.includes(process.env.DB_TEST_HOST ?? "ep-round-dawn") &&
  !url.includes("ep-broad-poetry");

let sessionUser: { id: string } | null = null;
vi.mock("@/lib/auth", () => ({
  auth: async () => (sessionUser ? { user: sessionUser } : null),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const TAG = `qa55-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("AW-55 importCarePlan (dev branch)", () => {
  let S: typeof import("@/db/schema");
  let db: typeof import("@/db").db;
  let A: typeof import("./care-plan-import");
  let P: typeof import("./care-plan");
  const ids: Record<string, string> = {};
  const gardenIds: string[] = [];
  const userIds: string[] = [];
  const as = (k: string | null) => {
    sessionUser = k ? { id: ids[k] } : null;
  };
  const rows = (gid: string) => db.select().from(S.tasks).where(eq(S.tasks.gardenId, gid));

  beforeAll(async () => {
    S = await import("@/db/schema");
    ({ db } = await import("@/db"));
    A = await import("./care-plan-import");
    P = await import("./care-plan");
    for (const k of ["owner", "editor", "viewer", "stranger"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${k}@example.test`, name: `${TAG} ${k}` })
        .returning({ id: S.users.id });
      ids[k] = u.id;
      userIds.push(u.id);
    }
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: ids.owner, name: `${TAG} g1` })
      .returning({ id: S.gardens.id });
    ids.g1 = g.id;
    gardenIds.push(g.id);
    await db.insert(S.gardenMembers).values([
      { gardenId: g.id, userId: ids.owner, role: "owner" },
      { gardenId: g.id, userId: ids.editor, role: "editor" },
      { gardenId: g.id, userId: ids.viewer, role: "viewer" },
    ]);
  });

  afterAll(async () => {
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    if (userIds.length) await db.delete(S.users).where(inArray(S.users.id, userIds));
    const left = await db
      .select({ n: count() })
      .from(S.gardens)
      .where(inArray(S.gardens.id, gardenIds.length ? gardenIds : ["-"]));
    console.log(`[${TAG}] synthetic gardens left: ${left[0].n}`);
  });

  it("viewer is forbidden, a stranger gets notFound, signed out gets signInRequired", async () => {
    const file = await fileText();
    as("viewer");
    expect(await A.importCarePlan(ids.g1, file)).toEqual({ ok: false, error: "forbidden" });
    as("stranger");
    expect(await A.importCarePlan(ids.g1, file)).toEqual({ ok: false, error: "notFound" });
    as(null);
    expect(await A.importCarePlan(ids.g1, file)).toEqual({ ok: false, error: "signInRequired" });
    expect(await rows(ids.g1)).toHaveLength(0);
  });

  it("an editor imports once; a repeat adds nothing; recurrence, notes and dates survive", async () => {
    const recurring = task({
      title: "Water tomatoes",
      type: "watering",
      ruleId: "tomato.water",
      plant: { name: "Tomato", variety: null },
      recurrence: { freq: "weekly", interval: 1, weekdays: [2] },
      recurrenceEndsAt: "2027-08-31",
    });
    const file = await fileText([task(), recurring]);
    as("editor");
    expect(await A.importCarePlan(ids.g1, file, "en")).toEqual({
      ok: true,
      data: { created: 2, alreadyAdded: 0 },
    });
    expect(await A.importCarePlan(ids.g1, file, "en")).toEqual({
      ok: true,
      data: { created: 0, alreadyAdded: 2 },
    });
    // Two concurrent imports of a new file still create each task once (advisory lock).
    const other = await fileText([
      task({ ruleId: "pear.prune", plant: { name: "Pear", variety: null } }),
    ]);
    await Promise.all([A.importCarePlan(ids.g1, other), A.importCarePlan(ids.g1, other)]);
    const all = await rows(ids.g1);
    expect(all).toHaveLength(3);
    const water = all.find((r) => r.type === "watering")!;
    expect(water).toMatchObject({
      dueDate: "2027-03-10",
      recurrence: { freq: "weekly", interval: 1, weekdays: [2] },
      recurrenceEndsAt: "2027-08-31",
      createdBy: ids.editor,
    });
    expect(water.seriesId).toMatch(/^import:tomato\.water@/);
    expect(all.every((r) => r.status === "open")).toBe(true);
  });

  it("a tampered file writes nothing", async () => {
    as("owner");
    const before = (await rows(ids.g1)).length;
    const bad = (await fileText([task({ ruleId: "x.y" })])).replace("2027-03-10", "2027-03-12");
    expect(await A.importCarePlan(ids.g1, bad)).toEqual({ ok: false, error: "importChecksum" });
    expect(await rows(ids.g1)).toHaveLength(before);
  });

  it("AW-54 interplay: an imported rule is not suggested again and accept adds nothing twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-15T09:00:00Z"));
    try {
      const [g] = await db
        .insert(S.gardens)
        .values({ ownerId: ids.owner, name: `${TAG} interplay` })
        .returning({ id: S.gardens.id });
      gardenIds.push(g.id);
      await db
        .insert(S.gardenMembers)
        .values({ gardenId: g.id, userId: ids.editor, role: "editor" });
      const cat = await db.select().from(S.plantCatalog);
      const tomato = cat.find((c) => c.nameLt === "Pomidorai")?.id ?? null;
      expect(tomato).not.toBeNull();
      const [bed] = await db
        .insert(S.beds)
        .values({ gardenId: g.id, name: "B" })
        .returning({ id: S.beds.id });
      await db
        .insert(S.plants)
        .values({ bedId: bed.id, status: "planted", catalogId: tomato, variety: "Sungold" });
      as("editor");
      const before = await P.suggestCarePlan(g.id, "en");
      if (!before.ok) throw new Error(before.error);
      const rule = before.data.tasks[0].proposalId.split("@")[0];
      const imp = await A.importCarePlan(
        g.id,
        await fileText([task({ ruleId: rule, plant: { name: "Tomato", variety: "Sungold" } })]),
        "en",
      );
      expect(imp).toEqual({ ok: true, data: { created: 1, alreadyAdded: 0 } });
      const after = await P.suggestCarePlan(g.id, "en");
      if (!after.ok) throw new Error(after.error);
      expect(after.data.tasks.some((t) => t.proposalId.startsWith(`${rule}@`))).toBe(false);
      // Accepting the old proposal ids does not duplicate the imported task.
      const stale = before.data.tasks.filter((t) => t.proposalId.startsWith(`${rule}@`));
      const acc = await P.acceptCarePlan(g.id, {
        planVersion: before.data.planVersion,
        proposalIds: stale.map((t) => t.proposalId),
      });
      expect(acc).toEqual({ ok: true, data: { created: 0, alreadyAdded: stale.length } });
      expect((await rows(g.id)).filter((r) => r.title.length > 0)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  }, 60_000);
});
