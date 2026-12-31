/**
 * AW-54 QA: DB-backed run of the care-plan actions against the Neon DEV branch.
 * NOT part of `npm test`: needs RUN_DB_TESTS=1 and DATABASE_URL on ep-round-dawn.
 * Auth is mocked (a session user), guards/actions/DB are real. Date is pinned.
 *
 *   RUN_DB_TESTS=1 node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/care-plan.db.qa.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, count, eq, inArray, like } from "drizzle-orm";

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

const TAG = `qa54-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("AW-54 care plan actions (dev branch)", () => {
  let S: typeof import("@/db/schema");
  let db: typeof import("@/db").db;
  let A: typeof import("./care-plan");
  let T: typeof import("./tasks");
  const ids: Record<string, string> = {};
  const plantIds: Record<string, string> = {};
  const gardenIds: string[] = [];
  const userIds: string[] = [];

  const as = (key: string | null) => {
    sessionUser = key ? { id: ids[key] } : null;
  };
  const pin = (iso: string) => vi.setSystemTime(new Date(`${iso}T09:00:00Z`));
  const taskCount = async (gid: string) =>
    (await db.select({ n: count() }).from(S.tasks).where(eq(S.tasks.gardenId, gid)))[0].n;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    pin("2027-01-15");
    S = await import("@/db/schema");
    ({ db } = await import("@/db"));
    A = await import("./care-plan");
    T = await import("./tasks");

    for (const k of ["owner", "editor", "viewer", "stranger", "other"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${k}@example.test`, name: `${TAG} ${k}` })
        .returning({ id: S.users.id });
      ids[k] = u.id;
      userIds.push(u.id);
    }
    const mkGarden = async (owner: string, name: string) => {
      const [g] = await db
        .insert(S.gardens)
        .values({ ownerId: ids[owner], name: `${TAG} ${name}` })
        .returning({ id: S.gardens.id });
      await db
        .insert(S.gardenMembers)
        .values({ gardenId: g.id, userId: ids[owner], role: "owner" });
      gardenIds.push(g.id);
      return g.id;
    };
    ids.g1 = await mkGarden("owner", "g1");
    ids.g2 = await mkGarden("other", "g2");
    ids.gEmpty = await mkGarden("owner", "empty");
    await db.insert(S.gardenMembers).values([
      { gardenId: ids.g1, userId: ids.editor, role: "editor" },
      { gardenId: ids.g1, userId: ids.viewer, role: "viewer" },
    ]);

    const cat = await db.select().from(S.plantCatalog);
    const byName = (n: string) => cat.find((c) => c.nameLt === n)?.id ?? null;
    console.log(
      "catalog hit",
      JSON.stringify(
        Object.fromEntries(
          ["Pomidorai", "Obelis", "Avietės", "Bulvės"].map((n) => [n, !!byName(n)]),
        ),
      ),
    );

    const mkBed = async (gid: string, name: string) =>
      (await db.insert(S.beds).values({ gardenId: gid, name }).returning({ id: S.beds.id }))[0].id;
    const bed1 = await mkBed(ids.g1, "Bed 1");
    const bed2 = await mkBed(ids.g2, "Other bed");
    const mkPlant = async (key: string, bedId: string, v: Record<string, unknown>) => {
      const [p] = await db
        .insert(S.plants)
        .values({ bedId, status: "planted", ...v })
        .returning({ id: S.plants.id });
      plantIds[key] = p.id;
    };
    await mkPlant("tomato", bed1, { catalogId: byName("Pomidorai"), variety: "Sungold" });
    await mkPlant("apple", bed1, { catalogId: byName("Obelis"), plantedDate: "2024-04-10" });
    await mkPlant("raspberry", bed1, { catalogId: byName("Avietės") });
    await mkPlant("potato", bed1, { catalogId: byName("Bulvės") });
    await mkPlant("free", bed1, { freeformName: "Cherry" });
    await mkPlant("orchid", bed1, { freeformName: "Orchid" });
    await mkPlant("g2tomato", bed2, { catalogId: byName("Pomidorai") });
  }, 120_000);

  afterAll(async () => {
    vi.useRealTimers();
    if (!enabled) return;
    if (gardenIds.length) await db.delete(S.gardens).where(inArray(S.gardens.id, gardenIds));
    if (userIds.length) await db.delete(S.users).where(inArray(S.users.id, userIds));
    const left = {
      users: (
        await db
          .select({ n: count() })
          .from(S.users)
          .where(like(S.users.email, `${TAG}%`))
      )[0].n,
      gardens: (
        await db
          .select({ n: count() })
          .from(S.gardens)
          .where(like(S.gardens.name, `${TAG}%`))
      )[0].n,
    };
    console.log("CLEANUP leftover", JSON.stringify(left));
  }, 60_000);

  it("access: suggest", async () => {
    const out: Record<string, unknown> = {};
    for (const who of ["owner", "editor", "viewer"]) {
      as(who);
      const r = await A.suggestCarePlan(ids.g1, "en");
      out[who] = r.ok ? `ok:${r.data.tasks.length}` : r.error;
    }
    for (const [label, gid] of [
      ["g2", ids.g2],
      ["nonexistent", "does-not-exist"],
      ["empty", ""],
      ["sqlish", "x' or '1'='1"],
      ["long", "a".repeat(5000)],
    ] as const) {
      as("stranger");
      const r = await A.suggestCarePlan(gid);
      out[`stranger->${label}`] = r.ok ? "ok" : r.error;
    }
    as("owner");
    const r2 = await A.suggestCarePlan(ids.g2);
    out["owner->otherGarden"] = r2.ok ? "ok" : r2.error;
    as(null);
    const r3 = await A.suggestCarePlan(ids.g1);
    out.signedOut = r3.ok ? "ok" : r3.error;
    console.log("SUGGEST ACCESS", JSON.stringify(out));
    expect(out.owner).toMatch(/^ok/);
    expect(out.viewer).toMatch(/^ok/);
    expect(out["stranger->g2"]).toBe("notFound");
    expect(out["stranger->nonexistent"]).toBe("notFound");
    expect(out.signedOut).toBe("signInRequired");
  });

  let version = "";
  let proposals: import("@/lib/care/app-plan").SuggestedTask[] = [];

  it("plan content at 2027-01-15", async () => {
    as("owner");
    const r = await A.suggestCarePlan(ids.g1, "en");
    if (!r.ok) throw new Error(r.error);
    version = r.data.planVersion;
    proposals = r.data.tasks;
    const rev = Object.fromEntries(Object.entries(plantIds).map(([k, v]) => [v, k]));
    console.log(
      "PLAN",
      r.data.tasks.length,
      "matched",
      r.data.matchedPlants,
      "\n" +
        r.data.tasks
          .map(
            (t) =>
              `${rev[t.plantId]} | ${t.type} | ${t.dueDate}..${t.windowEnd} | rec=${JSON.stringify(t.recurrence)} | ends=${t.recurrenceEndsAt} | notice=${t.notice ? "Y" : "-"} | ${t.title} | ${t.source.url}`,
          )
          .join("\n"),
    );
    expect(r.data.matchedPlants).toBe(5);
    expect(proposals.some((t) => t.plantId === plantIds.orchid)).toBe(false);
    expect(proposals.some((t) => t.plantId === plantIds.g2tomato)).toBe(false);
    for (const t of proposals.filter((x) => x.type === "spraying")) expect(t.notice).toBeTruthy();
    for (const t of proposals.filter((x) => x.type !== "spraying")) expect(t.notice).toBeNull();
    expect(await taskCount(ids.g1)).toBe(0); // suggest writes nothing
  });

  it("dormant season returns ok + empty", async () => {
    pin("2026-12-30");
    as("owner");
    const r = await A.suggestCarePlan(ids.g1, "lt");
    const e = await A.suggestCarePlan(ids.gEmpty, "en");
    pin("2027-01-15");
    console.log(
      "DORMANT",
      JSON.stringify(r.ok ? [r.data.tasks.length, r.data.matchedPlants] : r),
      JSON.stringify(e.ok ? [e.data.tasks.length, e.data.matchedPlants] : e),
    );
  });

  it("access: accept", async () => {
    const sel = {
      planVersion: version,
      proposalIds: proposals.slice(0, 2).map((p) => p.proposalId),
      locale: "en",
    };
    const out: Record<string, unknown> = {};
    for (const who of ["viewer", "stranger", "other"]) {
      as(who);
      const r = await A.acceptCarePlan(ids.g1, sel);
      out[who] = r.ok ? "ok!!" : r.error;
    }
    as("stranger");
    const ne = await A.acceptCarePlan("nope", sel);
    out.nonexistent = ne.ok ? "ok!!" : ne.error;
    as(null);
    const so = await A.acceptCarePlan(ids.g1, sel);
    out.signedOut = so.ok ? "ok!!" : so.error;
    as("owner");
    const cross = await A.acceptCarePlan(ids.g2, sel);
    out.ownerIntoG2 = cross.ok ? "ok!!" : cross.error;
    console.log("ACCEPT ACCESS", JSON.stringify(out));
    expect(await taskCount(ids.g1)).toBe(0);
    expect(await taskCount(ids.g2)).toBe(0);
    expect(out.viewer).toBe("forbidden");
    expect(out.stranger).toBe("notFound");
    expect(out.signedOut).toBe("signInRequired");
  });

  it("forged selections write nothing", async () => {
    as("editor");
    const good = proposals[0].proposalId;
    const [r0, p0] = good.split("@");
    const many = Array.from({ length: 101 }, (_, i) => `${r0}${i}@${p0}@2027-01-01`);
    const cases: Record<string, unknown> = {
      null: null,
      string: "x",
      empty: { planVersion: version, proposalIds: [] },
      noVersion: { proposalIds: [good] },
      forgedVersion: { planVersion: "forged", proposalIds: [good] },
      numbers: { planVersion: version, proposalIds: [1, 2] },
      negative: { planVersion: version, proposalIds: ["-1"] },
      weird: { planVersion: version, proposalIds: ["a@b@c"] },
      weird2: { planVersion: version, proposalIds: ["a@b@2027-01-01@x"] },
      g2plant: {
        planVersion: version,
        proposalIds: [`tomato.harvest@${plantIds.g2tomato}@2027-08-01`],
      },
      forgedDate: {
        planVersion: version,
        proposalIds: [good.replace(/\d{4}-\d{2}-\d{2}$/, "2099-01-01")],
      },
      over100: { planVersion: version, proposalIds: many },
      over1000: {
        planVersion: version,
        proposalIds: Array.from({ length: 1001 }, (_, i) => `a@b@2027-01-01${i}`),
      },
      longId: { planVersion: version, proposalIds: ["x".repeat(301)] },
      locBad: { planVersion: version, proposalIds: ["a@b@2027-01-01"], locale: "xx" },
      proto: { planVersion: version, proposalIds: ["__proto__@x@2027-01-01"] },
    };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(cases)) {
      const r = await A.acceptCarePlan(ids.g1, v);
      out[k] = r.ok ? `ok:${JSON.stringify(r.data)}` : r.error;
    }
    console.log("FORGED", JSON.stringify(out));
    expect(await taskCount(ids.g1)).toBe(0);
    expect(await taskCount(ids.g2)).toBe(0);
  }, 60_000);

  it("accept subset end to end, locale lt, notes/series", async () => {
    as("editor");
    const subset = proposals.filter((p, i) => i % 2 === 0 || p.type === "spraying");
    const r = await A.acceptCarePlan(ids.g1, {
      planVersion: version,
      proposalIds: subset.map((p) => p.proposalId),
      locale: "lt",
    });
    console.log("ACCEPT subset", subset.length, JSON.stringify(r));
    expect(r).toEqual({ ok: true, data: { created: subset.length, alreadyAdded: 0 } });
    const rows = await db.select().from(S.tasks).where(eq(S.tasks.gardenId, ids.g1));
    expect(rows.length).toBe(subset.length);
    for (const row of rows) {
      const p = subset.find(
        (x) => `care:${x.proposalId.split("@").slice(0, 2).join("@")}` === row.seriesId,
      );
      expect(p, `row ${row.title}`).toBeTruthy();
      expect(row.dueDate).toBe(p!.dueDate);
      expect(row.type).toBe(p!.type);
      expect(row.recurrence ?? null).toEqual(p!.recurrence);
      expect(row.createdBy).toBe(ids.editor);
      expect(row.status).toBe("open");
    }
    console.log(
      "ROWS\n" +
        rows
          .map(
            (x) =>
              `${x.type}|${x.dueDate}|${JSON.stringify(x.recurrence)}|${x.recurrenceEndsAt}|${x.seriesId}|obj=${x.objectId}|${x.title}|notes=${(x.notes ?? "").slice(0, 160).replace(/\n/g, "/")}`,
          )
          .join("\n"),
    );
    const keys = proposals.map((p) => p.proposalId.split("@").slice(0, 2).join("@"));
    console.log("DUP KEYS IN PLAN", keys.length - new Set(keys).size);
  });

  it("second accept: alreadyAdded, no duplicates", async () => {
    as("owner");
    const again = await A.acceptCarePlan(ids.g1, {
      planVersion: version,
      proposalIds: proposals.map((p) => p.proposalId),
    });
    console.log("ACCEPT again (all, old version)", JSON.stringify(again), await taskCount(ids.g1));
    const fresh = await A.suggestCarePlan(ids.g1, "en");
    if (fresh.ok) {
      console.log(
        "FRESH after accept",
        fresh.data.tasks.length,
        "version changed",
        fresh.data.planVersion !== version,
      );
      const ids2 = fresh.data.tasks.map((p) => p.proposalId);
      const dup = await A.acceptCarePlan(ids.g1, {
        planVersion: fresh.data.planVersion,
        proposalIds: ids2,
        locale: "en",
      });
      console.log("ACCEPT rest", JSON.stringify(dup), await taskCount(ids.g1));
      const dup2 = await A.acceptCarePlan(ids.g1, {
        planVersion: fresh.data.planVersion,
        proposalIds: ids2,
      });
      console.log("ACCEPT rest again", JSON.stringify(dup2), await taskCount(ids.g1));
    }
  });

  it("recurring completion materialises next", async () => {
    as("editor");
    const rows = await db.select().from(S.tasks).where(eq(S.tasks.gardenId, ids.g1));
    const rec = rows.filter((r) => r.recurrence);
    console.log("RECURRING rows", rec.length);
    const target = rec[0];
    if (!target) return;
    const res = await T.completeTask(target.id);
    const same = await db.select().from(S.tasks).where(eq(S.tasks.seriesId, target.seriesId!));
    console.log(
      "COMPLETE",
      JSON.stringify(res),
      same
        .map(
          (s) => `${s.dueDate}:${s.status}:${s.title.slice(0, 30)}:${s.plantId === target.plantId}`,
        )
        .join(" ; "),
    );
    await T.completeTask(target.id);
    console.log(
      "COMPLETE twice rows",
      (await db.select().from(S.tasks).where(eq(S.tasks.seriesId, target.seriesId!))).length,
    );
    as("owner");
    const f = await A.suggestCarePlan(ids.g1, "en");
    console.log("AFTER COMPLETE fresh plan size", f.ok ? f.data.tasks.length : f.error);
  });

  it("side effect: updateTask on a one-off clears care: series", async () => {
    as("editor");
    const rows = await db
      .select()
      .from(S.tasks)
      .where(and(eq(S.tasks.gardenId, ids.g1)));
    const one = rows.find(
      (r) => r.status === "open" && r.seriesId?.startsWith("care:") && r.type === "other",
    );
    if (!one) return console.log("no one-off");
    const r = await T.updateTask(one.id, {
      plantId: one.plantId ?? "",
      bedId: one.bedId ?? "",
      title: one.title + " edited",
      notes: one.notes ?? "",
      type: one.type,
      dueDate: one.dueDate,
      recurrence: null,
      recurrenceEndsAt: "",
    } as never);
    const [after] = await db.select().from(S.tasks).where(eq(S.tasks.id, one.id));
    console.log("UPDATE", JSON.stringify(r), "seriesId now", after.seriesId);
    as("owner");
    const f = await A.suggestCarePlan(ids.g1, "en");
    const key = one.seriesId!.replace("care:", "");
    if (f.ok) {
      const hit = f.data.tasks.filter((t) => t.proposalId.startsWith(key + "@"));
      console.log("RESUGGESTED same proposal?", JSON.stringify(hit.map((h) => h.title)));
      if (hit.length) {
        const r2 = await A.acceptCarePlan(ids.g1, {
          planVersion: f.data.planVersion,
          proposalIds: hit.map((h) => h.proposalId),
        });
        console.log("RE-ACCEPT", JSON.stringify(r2));
      }
    }
  });
});

describe.skipIf(!enabled)("AW-54 concurrency + stale (dev branch)", () => {
  it("5 parallel accepts -> one set of rows; stale plan detection", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-15T09:00:00Z"));
    const S = await import("@/db/schema");
    const { db } = await import("@/db");
    const A = await import("./care-plan");
    const cnt = async (gid: string) =>
      (await db.select({ n: count() }).from(S.tasks).where(eq(S.tasks.gardenId, gid)))[0].n;
    const [u] = await db
      .insert(S.users)
      .values({ email: `${TAG}-conc@example.test` })
      .returning({ id: S.users.id });
    const [g] = await db
      .insert(S.gardens)
      .values({ ownerId: u.id, name: `${TAG} conc` })
      .returning({ id: S.gardens.id });
    await db.insert(S.gardenMembers).values({ gardenId: g.id, userId: u.id, role: "owner" });
    const [bed] = await db
      .insert(S.beds)
      .values({ gardenId: g.id, name: "b" })
      .returning({ id: S.beds.id });
    await db.insert(S.plants).values({ bedId: bed.id, freeformName: "Cherry", status: "planted" });
    sessionUser = { id: u.id };
    try {
      const s = await A.suggestCarePlan(g.id, "en");
      if (!s.ok) throw new Error(s.error);
      const sel = {
        planVersion: s.data.planVersion,
        proposalIds: s.data.tasks.map((t) => t.proposalId),
        locale: "en",
      };
      const res = await Promise.all(Array.from({ length: 5 }, () => A.acceptCarePlan(g.id, sel)));
      const n = await cnt(g.id);
      console.log(
        "CONCURRENT",
        JSON.stringify(res.map((r) => (r.ok ? r.data : r.error))),
        "rows",
        n,
        "expected",
        s.data.tasks.length,
      );
      expect(n).toBe(s.data.tasks.length);

      // Stale: add a plant with new proposals after the suggestion.
      const [plum] = await db
        .insert(S.plants)
        .values({ bedId: bed.id, freeformName: "Plum", status: "planted" })
        .returning({ id: S.plants.id });
      const s2 = await A.suggestCarePlan(g.id, "en");
      if (!s2.ok) throw new Error(s2.error);
      const newOnes = s2.data.tasks.filter((t) => t.plantId === plum.id);
      await db.insert(S.plants).values({ bedId: bed.id, freeformName: "Pear", status: "planted" });
      const before = await cnt(g.id);
      const stale = await A.acceptCarePlan(g.id, {
        planVersion: s2.data.planVersion,
        proposalIds: newOnes.map((t) => t.proposalId),
      });
      console.log(
        "STALE (plant added after suggest)",
        JSON.stringify(stale),
        newOnes.length,
        before,
        await cnt(g.id),
      );

      // Stale: plant removed after suggest.
      const s3 = await A.suggestCarePlan(g.id, "en");
      if (!s3.ok) throw new Error(s3.error);
      await db.update(S.plants).set({ status: "removed" }).where(eq(S.plants.id, plum.id));
      const plumIds = s3.data.tasks.filter((t) => t.plantId === plum.id).map((t) => t.proposalId);
      const st3 = await A.acceptCarePlan(g.id, {
        planVersion: s3.data.planVersion,
        proposalIds: plumIds,
      });
      console.log(
        "STALE (plant removed after suggest)",
        JSON.stringify(st3),
        plumIds.length,
        await cnt(g.id),
      );
    } finally {
      await db.delete(S.gardens).where(eq(S.gardens.id, g.id));
      await db.delete(S.users).where(eq(S.users.id, u.id));
      vi.useRealTimers();
    }
  }, 120_000);
});
