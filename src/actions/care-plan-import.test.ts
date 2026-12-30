import { beforeEach, describe, expect, it, vi } from "vitest";
import { fileText, task } from "@/lib/care/plan-export.testkit";

const h = vi.hoisted(() => ({
  order: [] as string[],
  role: "editor" as "owner" | "editor" | "viewer" | null,
  existing: [] as { seriesId: string }[],
  inserted: [] as Record<string, unknown>[][],
  locks: 0,
  transactions: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async (_id: string, action: string) => {
      h.order.push(`guard:${action}`);
      if (h.role === null) throw new GardenNotFoundError();
      if (h.role === "viewer" && action !== "view") throw new ForbiddenError();
      return { user: { id: "u1" }, role: h.role };
    }),
  };
});
vi.mock("@/db", () => ({
  db: {
    transaction: async (cb: (tx: unknown) => unknown) => {
      h.order.push("tx");
      h.transactions++;
      return cb({
        execute: async () => {
          h.locks++;
        },
        select: () => {
          const chain: Record<string, unknown> = {};
          for (const m of ["from", "where"]) chain[m] = () => chain;
          chain.then = (res: (v: unknown) => unknown) => Promise.resolve(h.existing).then(res);
          return chain;
        },
        insert: () => ({
          values: async (v: Record<string, unknown>[]) => {
            h.inserted.push(v);
          },
        }),
      });
    },
  },
}));

import { importCarePlan } from "@/actions/care-plan-import";
import { requireGardenAccess } from "@/lib/guards";
import { importKey } from "@/lib/care/plan-export";
import { readFileSync } from "node:fs";
import { join } from "node:path";

beforeEach(() => {
  h.order = [];
  h.role = "editor";
  h.existing = [];
  h.inserted = [];
  h.locks = 0;
  h.transactions = 0;
  vi.mocked(requireGardenAccess).mockClear();
});

describe("importCarePlan", () => {
  it("requires editContent first: a viewer is forbidden and nothing is validated or written", async () => {
    h.role = "viewer";
    expect(await importCarePlan("g1", await fileText())).toEqual({ ok: false, error: "forbidden" });
    expect(requireGardenAccess).toHaveBeenCalledWith("g1", "editContent");
    expect(h.order).toEqual(["guard:editContent"]);
  });

  it("gives a non-member 'notFound', even for garbage input", async () => {
    h.role = null;
    expect(await importCarePlan("g1", "garbage")).toEqual({ ok: false, error: "notFound" });
    expect(h.transactions).toBe(0);
  });

  it("creates tasks with date, recurrence, notes, source, type and an import: series id", async () => {
    const recurring = task({
      title: "Water tomatoes",
      type: "watering",
      ruleId: "tomato.water",
      plant: { name: "Tomato", variety: null },
      recurrence: { freq: "weekly", interval: 1, weekdays: [2] },
      recurrenceEndsAt: "2027-08-31",
      notes: null,
      sources: [{ title: "Guide", url: "https://example.org/t" }],
    });
    const r = await importCarePlan("g1", await fileText([task(), recurring]), "en");
    expect(r).toEqual({ ok: true, data: { created: 2, alreadyAdded: 0 } });
    expect(h.order[0]).toBe("guard:editContent");
    expect(h.locks).toBe(1);
    expect(h.inserted).toHaveLength(1);
    const [a, b] = h.inserted[0];
    expect(a).toMatchObject({
      gardenId: "g1",
      dueDate: "2027-03-10",
      type: "pruning",
      recurrence: null,
      createdBy: "u1",
      plantId: null,
      title: "Prune apple trees (Apple · Antonovka)",
    });
    expect(String(a.notes)).toContain("RHS");
    expect(String(a.seriesId)).toMatch(/^import:apple\.prune@/);
    expect(b).toMatchObject({
      recurrence: { freq: "weekly", interval: 1, weekdays: [2] },
      recurrenceEndsAt: "2027-08-31",
    });
    // Source is appended when the notes do not name it.
    expect(String(b.notes)).toBe("Source: Guide, https://example.org/t");
  });

  it("is idempotent: keys already in the garden are counted, not inserted again", async () => {
    const t = task();
    h.existing = [{ seriesId: await importKey(t) }];
    const r = await importCarePlan("g1", await fileText([t]));
    expect(r).toEqual({ ok: true, data: { created: 0, alreadyAdded: 1 } });
    expect(h.inserted).toHaveLength(0);
  });

  it("collapses duplicates inside one file", async () => {
    const r = await importCarePlan("g1", await fileText([task(), task({ dueDate: "2027-04-01" })]));
    expect(r).toEqual({ ok: true, data: { created: 1, alreadyAdded: 1 } });
  });

  it("refuses a tampered file with a translated key and writes nothing", async () => {
    const raw = (await fileText()).replace("2027-03-10", "2027-03-11");
    expect(await importCarePlan("g1", raw)).toEqual({ ok: false, error: "importChecksum" });
    expect(h.transactions).toBe(0);
  });

  it.each([
    ["not text", { not: "text" }, "importInvalid"],
    ["too large", "x".repeat(300_000), "importTooLarge"],
  ])("refuses %s", async (_n, payload, error) => {
    expect(await importCarePlan("g1", payload)).toEqual({ ok: false, error });
    expect(h.transactions).toBe(0);
  });

  it("never stores notes longer than editing accepts (1500): the source line shrinks, then drops", async () => {
    const src = { title: "Guide", url: `https://example.org/${"u".repeat(300)}` };
    const long = task({ notes: "n".repeat(1450), sources: [src] });
    const fits = task({
      ruleId: "pear.prune",
      plant: { name: "Pear", variety: null },
      notes: "n".repeat(1495),
      sources: [src],
    });
    const roomy = task({
      ruleId: "plum.prune",
      plant: { name: "Plum", variety: null },
      notes: "short",
      sources: [src],
    });
    await importCarePlan("g1", await fileText([long, fits, roomy]), "en");
    const [a, b, c] = h.inserted[0].map((r) => String(r.notes));
    expect(a).toBe(`${"n".repeat(1450)}\n\nSource: Guide`);
    expect(b).toBe("n".repeat(1495));
    expect(c).toContain(src.url);
    for (const n of [a, b, c]) expect(n.length).toBeLessThanOrEqual(1500);
  });

  it("every error key it can return exists in both catalogs", () => {
    const read = (l: string) =>
      JSON.parse(readFileSync(join(__dirname, `../../messages/${l}.json`), "utf8")).errors;
    for (const key of [
      "importTooLarge",
      "importInvalid",
      "importUnsupportedVersion",
      "importTooManyTasks",
      "importChecksum",
      "importEmpty",
    ]) {
      expect(read("en")[key]).toBeTruthy();
      expect(read("lt")[key]).toBeTruthy();
    }
  });
});
