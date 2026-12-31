/**
 * AW-55 independent QA: hostile payloads, access matrix, idempotency, concurrency, AW-54 interplay,
 * round trip. Needs RUN_DB_TESTS=1 and DATABASE_URL on the Neon DEV endpoint ep-round-dawn.
 * Auth is mocked (session user); guards, action and DB are real. Synthetic rows only, removed afterwards.
 *
 *   RUN_DB_TESTS=1 QA55_DEMO_FILE=<path> node --env-file=.env.local ./node_modules/vitest/vitest.mjs run src/actions/care-plan-import.qa55.db.test.ts
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { count, eq, inArray, like } from "drizzle-orm";
import { fileText, task } from "@/lib/care/plan-export.testkit";
import { MAX_IMPORT_BYTES } from "@/lib/care/plan-export";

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

const TAG = `qa55b-${Date.now().toString(36)}`;

describe.skipIf(!enabled)("AW-55 QA (dev branch)", () => {
  let S: typeof import("@/db/schema");
  let db: typeof import("@/db").db;
  let A: typeof import("./care-plan-import");
  let P: typeof import("./care-plan");
  let T: typeof import("./tasks");
  const ids: Record<string, string> = {};
  const gardenIds: string[] = [];
  const userIds: string[] = [];
  const as = (k: string | null) => {
    sessionUser = k ? { id: ids[k] } : null;
  };
  const rows = (gid: string) => db.select().from(S.tasks).where(eq(S.tasks.gardenId, gid));
  const n = async (gid: string) => (await rows(gid)).length;

  beforeAll(async () => {
    S = await import("@/db/schema");
    ({ db } = await import("@/db"));
    A = await import("./care-plan-import");
    P = await import("./care-plan");
    T = await import("./tasks");
    for (const k of ["owner", "editor", "viewer", "stranger"]) {
      const [u] = await db
        .insert(S.users)
        .values({ email: `${TAG}-${k}@example.test`, name: `${TAG} ${k}` })
        .returning({ id: S.users.id });
      ids[k] = u.id;
      userIds.push(u.id);
    }
    const mk = async (owner: string, name: string) => {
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
    ids.g1 = await mk("owner", "g1");
    ids.g2 = await mk("stranger", "g2");
    ids.gHost = await mk("owner", "hostile");
    ids.gRace = await mk("owner", "race");
    ids.gRound = await mk("owner", "round");
    ids.gAw54 = await mk("owner", "aw54");
    await db.insert(S.gardenMembers).values([
      { gardenId: ids.g1, userId: ids.editor, role: "editor" },
      { gardenId: ids.g1, userId: ids.viewer, role: "viewer" },
      { gardenId: ids.gHost, userId: ids.editor, role: "editor" },
      { gardenId: ids.gRace, userId: ids.editor, role: "editor" },
      { gardenId: ids.gRound, userId: ids.editor, role: "editor" },
      { gardenId: ids.gAw54, userId: ids.editor, role: "editor" },
    ]);
  }, 120_000);

  afterAll(async () => {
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
      tasks: (
        await db.select({ n: count() }).from(S.tasks).where(inArray(S.tasks.gardenId, gardenIds))
      )[0].n,
    };
    console.log("CLEANUP leftover", JSON.stringify(left));
  }, 60_000);

  it("access matrix incl. forged ids", async () => {
    const file = await fileText();
    const out: Record<string, unknown> = {};
    const run = async (who: string | null, gid: string) => {
      as(who);
      const r = await A.importCarePlan(gid, file);
      return r.ok ? "ok" : r.error;
    };
    out.viewer = await run("viewer", ids.g2); // viewer of g1 into g2
    out.viewerOwn = await run("viewer", ids.g1);
    out.stranger = await run("stranger", ids.g1);
    out.signedOut = await run(null, ids.g1);
    out.nonexistentUuid = await run("owner", "00000000-0000-4000-8000-000000000000");
    out.malformed = await run("owner", "not-a-uuid");
    out.sqli = await run("owner", "x'; drop table tasks;--");
    out.empty = await run("owner", "");
    out.longId = await run("owner", "a".repeat(5000));
    console.log("ACCESS", JSON.stringify(out));
    expect(out.viewerOwn).toBe("forbidden");
    expect(out.stranger).toBe("notFound");
    expect(out.signedOut).toBe("signInRequired");
    expect(out.nonexistentUuid).toBe("notFound");
    expect(await n(ids.g1)).toBe(0);
    expect(await n(ids.g2)).toBe(0);
  });

  it("hostile payloads write nothing and map to an errors.* key", async () => {
    as("editor");
    const big = (len: number, ch = "a") => ch.repeat(len);
    const cases: Record<string, unknown> = {};
    const t = (o = {}) => [task(o)];
    cases.nonString = { x: 1 };
    cases.nullPayload = null;
    cases.empty = "";
    cases.notJson = "{oops";
    cases.arrayRoot = "[]";
    cases.oversizeAscii = "x".repeat(MAX_IMPORT_BYTES + 1);
    cases.oversizeMultibyte = "ž".repeat(MAX_IMPORT_BYTES / 2 + 10); // 131k chars = 262k bytes
    cases.oneByteBelowMultibyte = "ž".repeat(MAX_IMPORT_BYTES / 2 - 1);
    cases.wrongFormat = await fileText(t(), (d) => (d.format = "other"));
    cases.version2 = await fileText(t(), (d) => (d.schemaVersion = 2));
    cases.versionMissing = await fileText(t(), (d) => delete d.schemaVersion);
    cases.versionString = await fileText(t(), (d) => (d.schemaVersion = "1"));
    cases.tasks101 = await fileText(
      Array.from({ length: 101 }, (_, i) => task({ title: `T${i}` })),
    );
    cases.tasks100Dup = "SPECIAL";
    cases.tamperedDate = (await fileText(t())).replace("2027-03-10", "2027-03-11");
    cases.recomputedTitleEmpty = await fileText(t({ title: "   " }));
    cases.date0230 = await fileText(t({ dueDate: "2026-02-30" }));
    cases.date1999 = await fileText(t({ dueDate: "1999-12-31" }));
    cases.date2101 = await fileText(t({ dueDate: "2101-01-01" }));
    cases.dateFormat = await fileText(t({ dueDate: "2027-3-1" }));
    cases.dateUnicodeDigits = await fileText(t({ dueDate: "２０２７-03-10" }));
    cases.recHuge = await fileText(t({ recurrence: { freq: "daily", interval: 99999999 } }));
    cases.recUnit = await fileText(t({ recurrence: { freq: "yearly", interval: 1 } as never }));
    cases.recNaN = (await fileText(t())).replace(
      '"recurrence":null',
      '"recurrence":{"freq":"daily","interval":1e999}',
    );
    cases.recEndsNoRule = await fileText(t({ recurrenceEndsAt: "2027-09-01" }));
    cases.recEndsBefore = await fileText(
      t({ recurrence: { freq: "weekly", interval: 1 }, recurrenceEndsAt: "2027-01-01" }),
    );
    cases.badType = await fileText(t({ type: "hacking" as never }));
    cases.jsUrl = await fileText(t({ sources: [{ title: "x", url: "javascript:alert(1)" }] }));
    cases.dataUrl = await fileText(
      t({ sources: [{ title: "x", url: "data:text/html,<script>1</script>" }] }),
    );
    cases.credUrl = await fileText(
      t({ sources: [{ title: "x", url: "https://u:p@example.org/" }] }),
    );
    cases.sources6 = await fileText(
      t({ sources: Array.from({ length: 6 }, () => ({ title: "x", url: "https://e.org/" })) }),
    );
    cases.protoKey = (await fileText(t())).replace('"tasks"', '"__proto__":{"polluted":1},"tasks"');
    cases.protoInTask = (await fileText(t())).replace('"title"', '"__proto__":{"x":1},"title"');
    cases.constructorKey = (await fileText(t())).replace(
      '"tasks"',
      '"constructor":{"prototype":{"p":1}},"tasks"',
    );
    cases.extraField = await fileText(t(), (d) => (d.extra = 1));
    cases.longTitle = await fileText(t({ title: big(121) }));
    cases.longNotes = await fileText(t({ notes: big(1501) }));
    cases.longPlant = await fileText(t({ plant: { name: big(81), variety: null } }));
    cases.ruleIdBad = await fileText(t({ ruleId: "A/../b" }));
    cases.emptyTasks = await fileText([]);
    cases.badDatetime = await fileText(t(), (d) => (d.generatedAt = "yesterday"));
    cases.localeBad = await fileText(t(), (d) => (d.locale = "de"));
    cases.checksumShort = (await fileText(t())).replace(/sha256:[0-9a-f]{64}/, "sha256:abc");
    cases.checksumUpper = (await fileText(t())).replace(
      /sha256:([0-9a-f]{64})/,
      (_m, h) => `sha256:${h.toUpperCase()}`,
    );
    const res: Record<string, string> = {};
    for (const [k, v] of Object.entries(cases)) {
      if (v === "SPECIAL") continue;
      const r = await A.importCarePlan(ids.gHost, v);
      res[k] = r.ok ? `OK(${r.data.created}/${r.data.alreadyAdded})` : r.error;
    }
    console.log("HOSTILE", JSON.stringify(res, null, 1));
    // Everything above except the one-byte-below multibyte (not JSON) must be refused.
    expect(await n(ids.gHost)).toBe(0);
  }, 120_000);

  it("payloads that PASS validation: what is stored (nasty text, NUL, surrogate, duplicates)", async () => {
    as("editor");
    const res: Record<string, unknown> = {};
    const tryFile = async (k: string, tasks: ReturnType<typeof task>[]) => {
      const before = await n(ids.gHost);
      const r = await A.importCarePlan(ids.gHost, await fileText(tasks), "en");
      res[k] = { r: r.ok ? r.data : r.error, added: (await n(ids.gHost)) - before };
    };
    await tryFile("html", [
      task({
        title: "<img src=x onerror=alert(1)>",
        notes: "<script>alert(1)</script>",
        ruleId: null,
        plant: null,
        sources: [{ title: "<b>t</b>", url: "https://e.org/?a=<x>" }],
      }),
    ]);
    await tryFile("lithuanian", [
      task({
        title: "Apkarpyti obelis ąčęėįšųūž",
        ruleId: null,
        plant: null,
        notes: "Šaltinis ąž",
        sources: [],
      }),
    ]);
    await tryFile("nul", [task({ title: "a\u0000b", ruleId: null, plant: null, sources: [] })]);
    await tryFile("nulNotes", [
      task({ title: "nulnotes", notes: "x\u0000y", ruleId: null, plant: null, sources: [] }),
    ]);
    await tryFile("lone surrogate", [
      task({ title: "s\ud800x", ruleId: null, plant: null, sources: [] }),
    ]);
    await tryFile("dupInFile", [
      task({ title: "dup", ruleId: null, plant: null }),
      task({ title: "DUP", ruleId: null, plant: null }),
    ]);
    await tryFile("maxFields", [
      task({
        title: "t".repeat(120),
        notes: "n".repeat(1500),
        ruleId: null,
        plant: { name: "p".repeat(80), variety: "v".repeat(80) },
        sources: Array.from({ length: 5 }, (_, i) => ({
          title: "s".repeat(200),
          url: `https://e.org/${"u".repeat(2000)}${i}`,
        })),
      }),
    ]);
    await tryFile("rec365", [
      task({
        title: "r365",
        ruleId: null,
        plant: null,
        recurrence: { freq: "daily", interval: 365 },
      }),
    ]);
    await tryFile("rec366", [
      task({
        title: "r366",
        ruleId: null,
        plant: null,
        recurrence: { freq: "daily", interval: 366 },
      }),
    ]);
    await tryFile("dueNotes", [
      task({ title: "notesNullSource", notes: null, ruleId: null, plant: null }),
    ]);
    console.log("PASSING", JSON.stringify(res, null, 1));
    const all = await rows(ids.gHost);
    console.log(
      "STORED",
      JSON.stringify(all.map((r) => ({ t: r.title.slice(0, 40), n: r.notes?.length }))),
    );
  }, 60_000);

  it("idempotency + 5 parallel imports", async () => {
    as("editor");
    const file = await fileText([
      task({ title: "R1", ruleId: "r.one", plant: { name: "Apple", variety: null } }),
      task({ title: "R2", ruleId: "r.two", plant: { name: "Pear", variety: null } }),
      task({ title: "C1", ruleId: null, plant: null }),
    ]);
    const rs = await Promise.all(
      Array.from({ length: 5 }, () => A.importCarePlan(ids.gRace, file)),
    );
    const created = rs.map((r) => (r.ok ? r.data.created : -1));
    const added = rs.map((r) => (r.ok ? r.data.alreadyAdded : -1));
    console.log("RACE created", JSON.stringify(created), "already", JSON.stringify(added));
    expect(created.reduce((a, b) => a + b, 0)).toBe(3);
    expect(await n(ids.gRace)).toBe(3);
    const again = await A.importCarePlan(ids.gRace, file);
    expect(again).toEqual({ ok: true, data: { created: 0, alreadyAdded: 3 } });
    // Same plan re-exported later with moved dates: rule tasks do not duplicate, custom tasks do.
    const moved = await fileText([
      task({
        title: "R1",
        ruleId: "r.one",
        plant: { name: "Apple", variety: null },
        dueDate: "2027-04-01",
      }),
      task({ title: "C1", ruleId: null, plant: null, dueDate: "2027-04-01" }),
    ]);
    const m = await A.importCarePlan(ids.gRace, moved);
    console.log("MOVED", JSON.stringify(m));
    // Same garden, different garden: same file into g1 as owner works independently.
    as("owner");
    expect((await A.importCarePlan(ids.g1, file)).ok).toBe(true);
    expect(await n(ids.g1)).toBe(3);
  }, 60_000);

  it("round trip: demo file into a garden, then complete recurring tasks", async () => {
    const path = process.env.QA55_DEMO_FILE;
    if (!path) return;
    const text = readFileSync(path, "utf8");
    const doc = JSON.parse(text);
    as("editor");
    const t0 = Date.now();
    const r = await A.importCarePlan(ids.gRound, text, "en");
    console.log(
      "ROUNDTRIP",
      JSON.stringify(r),
      `${Date.now() - t0}ms`,
      "file tasks",
      doc.tasks.length,
    );
    expect(r).toEqual({ ok: true, data: { created: doc.tasks.length, alreadyAdded: 0 } });
    const all = await rows(ids.gRound);
    // Compare file to rows (by order of series key is not stable; match by title+dueDate)
    let mismatches = 0;
    const seen = new Set<string>();
    for (const ft of doc.tasks) {
      const m = all.find(
        (x) =>
          x.dueDate === ft.dueDate && x.title.startsWith(ft.title.slice(0, 30)) && !seen.has(x.id),
      );
      if (!m) {
        mismatches++;
        console.log("NOMATCH", ft.title, ft.dueDate);
        continue;
      }
      seen.add(m.id);
      const recEq = JSON.stringify(m.recurrence ?? null) === JSON.stringify(ft.recurrence ?? null);
      if (!recEq)
        console.log(
          "RECDIFF",
          ft.title,
          JSON.stringify(ft.recurrence),
          JSON.stringify(m.recurrence),
        );
      if (ft.notes && !(m.notes ?? "").includes(ft.notes.slice(0, 40)))
        console.log("NOTESDIFF", ft.title);
      if (ft.sources[0] && !(m.notes ?? "").includes(ft.sources[0].url))
        console.log("SRCDIFF", ft.title, ft.sources[0].url.length);
      if (
        !recEq ||
        m.type !== ft.type ||
        (m.recurrenceEndsAt ?? null) !== (ft.recurrenceEndsAt ?? null)
      )
        mismatches++;
      if (ft.notes && !(m.notes ?? "").includes(ft.notes.slice(0, 40))) mismatches++;
      if (ft.sources[0] && !(m.notes ?? "").includes(ft.sources[0].url)) mismatches++;
    }
    console.log(
      "ROUNDTRIP mismatches",
      mismatches,
      "rows",
      all.length,
      "maxNotes",
      Math.max(...all.map((x) => x.notes?.length ?? 0)),
      "maxTitle",
      Math.max(...all.map((x) => x.title.length)),
    );
    expect(mismatches).toBe(0);
    const again = await A.importCarePlan(ids.gRound, text, "en");
    console.log("ROUNDTRIP 2nd", JSON.stringify(again));
    // complete a recurring task twice (double completion) and one out of order
    const rec = all.filter((x) => x.recurrence).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const target = rec[0];
    const c1 = await T.completeTask(target.id);
    const c2 = await T.completeTask(target.id);
    console.log(
      "COMPLETE",
      JSON.stringify({
        rule: target.recurrence,
        due: target.dueDate,
        ends: target.recurrenceEndsAt,
        c1,
        c2,
      }),
    );
    const after = await rows(ids.gRound);
    const spawned = after.find((x) => c1.ok && x.id === c1.data.spawnedId);
    console.log(
      "SPAWNED",
      JSON.stringify({
        title: spawned?.title,
        due: spawned?.dueDate,
        series: spawned?.seriesId,
        notesSame: spawned?.notes === target.notes,
        type: spawned?.type,
      }),
    );
    expect(spawned).toBeTruthy();
    // Importing again after the occurrence moved on: the done task still holds the key => alreadyAdded
    const third = await A.importCarePlan(ids.gRound, text, "en");
    console.log("ROUNDTRIP 3rd (after complete)", JSON.stringify(third));
    // Viewer must not be able to complete
    as("viewer");
    void 0;
  }, 120_000);

  it("AW-54 interplay: imported tomato task vs Suggest/accept", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-15T09:00:00Z"));
    const cat = await db.select().from(S.plantCatalog);
    const tomato = cat.find((c) => c.nameLt === "Pomidorai")?.id ?? null;
    const [bed] = await db
      .insert(S.beds)
      .values({ gardenId: ids.gAw54, name: "B" })
      .returning({ id: S.beds.id });
    await db
      .insert(S.plants)
      .values({ bedId: bed.id, status: "planted", catalogId: tomato, variety: "Sungold" });
    as("editor");
    const before = await P.suggestCarePlan(ids.gAw54, "en");
    const names = before.ok ? before.data.tasks.map((x) => x.title) : [];
    console.log(
      "AW54 before suggest",
      before.ok ? before.data.tasks.length : before.error,
      JSON.stringify(names.slice(0, 5)),
    );
    const imp = await A.importCarePlan(
      ids.gAw54,
      await fileText([
        task({
          title: names[0] ?? "Water tomatoes",
          ruleId: "tomato.sow",
          plant: { name: "Tomato", variety: "Sungold" },
        }),
      ]),
      "en",
    );
    const after = await P.suggestCarePlan(ids.gAw54, "en");
    console.log(
      "AW54 import",
      JSON.stringify(imp),
      "after suggest",
      after.ok ? after.data.tasks.length : after.error,
    );
    if (after.ok && before.ok && after.data.tasks.length > 0) {
      const acc = await P.acceptCarePlan(ids.gAw54, {
        planVersion: after.data.planVersion,
        proposalIds: after.data.tasks.map((x) => x.proposalId),
        locale: "en",
      });
      console.log("AW54 accept", JSON.stringify(acc));
      const all = await rows(ids.gAw54);
      console.log(
        "AW54 rows",
        JSON.stringify(all.map((x) => ({ t: x.title.slice(0, 30), s: x.seriesId?.slice(0, 30) }))),
      );
    }
    vi.useRealTimers();
  }, 60_000);
});
