import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  access: "editor" as "editor" | "viewer" | "none",
  guardCalls: [] as unknown[][],
  bedRows: [] as Array<{ id: string; name: string }>,
  bedWhere: null as unknown,
  catalogWhere: null as unknown,
  catalogRows: [] as Array<Record<string, unknown>>,
  created: [] as unknown[],
  createResult: { ok: true as const, data: { id: "p1" } } as unknown,
}));

vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  and: (...conds: unknown[]) => ({ and: conds }),
  eq: (col: { name?: string }, val: unknown) => ({ eq: [col?.name ?? "?", val] }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", async () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  const { can } = await import("@/lib/permissions");
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async (...args: unknown[]) => {
      h.guardCalls.push(args);
      if (h.access === "none") throw new GardenNotFoundError();
      if (!can(h.access, args[1] as "editContent")) throw new ForbiddenError();
      return { user: { id: "u1" }, role: h.access };
    }),
  };
});
vi.mock("@/actions/plants", () => ({
  createPlant: vi.fn(async (input: unknown) => {
    h.created.push(input);
    return h.createResult;
  }),
}));
vi.mock("@/db", async () => {
  const { beds } = await import("@/db/schema");
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: (w: unknown) => {
            if (table === beds) h.bedWhere = w;
            else h.catalogWhere = w;
            return { limit: async () => (table === beds ? h.bedRows : h.catalogRows) };
          },
        }),
      }),
    },
  };
});

import { PgDialect } from "drizzle-orm/pg-core";
import { addPlantFromAssistant } from "@/actions/assistant-plants";

const BED = { id: "b1", name: "Lysvė 1" };
const APPLE = { id: "c1", nameLt: "Obuolys", nameEn: "Apple", latinName: "Malus domestica" };

beforeEach(() => {
  h.access = "editor";
  h.guardCalls = [];
  h.bedRows = [BED];
  h.bedWhere = null;
  h.catalogWhere = null;
  h.catalogRows = [];
  h.created = [];
  h.createResult = { ok: true, data: { id: "p1" } };
});

describe("addPlantFromAssistant (AI-17)", () => {
  it("links a plant that is in the catalogue to its entry and saves no free-form name", async () => {
    h.catalogRows = [APPLE];
    const r = await addPlantFromAssistant("g1", { bedId: "b1", name: "obuolys" });
    expect(r).toEqual({
      ok: true,
      data: { id: "p1", bedId: "b1", bedName: "Lysvė 1", name: "Obuolys", inCatalog: true },
    });
    expect(h.created[0]).toMatchObject({ bedId: "b1", catalogId: "c1", freeformName: "" });
  });

  it("saves a plant that is not in the catalogue under the name the user gave", async () => {
    h.catalogRows = [];
    const r = await addPlantFromAssistant("g1", { bedId: "b1", name: "  Mano senelės rožė " });
    expect(r).toMatchObject({ ok: true, data: { name: "Mano senelės rožė", inCatalog: false } });
    expect(h.created[0]).toMatchObject({
      bedId: "b1",
      catalogId: null,
      freeformName: "Mano senelės rožė",
    });
  });

  it("a partial catalogue hit is not a link", async () => {
    h.catalogRows = [APPLE];
    await addPlantFromAssistant("g1", { bedId: "b1", name: "Obuolys antaninis" });
    expect(h.created[0]).toMatchObject({ catalogId: null, freeformName: "Obuolys antaninis" });
  });

  it("passes variety, quantity, date and status; status defaults to planned", async () => {
    await addPlantFromAssistant("g1", {
      bedId: "b1",
      name: "Pomidoras",
      variety: "Žagrė",
      quantity: 6,
      plantedDate: "2026-05-10",
    });
    expect(h.created[0]).toMatchObject({
      variety: "Žagrė",
      quantity: 6,
      plantedDate: "2026-05-10",
      status: "planned",
    });
    await addPlantFromAssistant("g1", { bedId: "b1", name: "X", status: "planted" });
    expect(h.created[1]).toMatchObject({ status: "planted" });
  });

  it("checks editContent on the app's garden first: a viewer is forbidden, a non-member gets not found", async () => {
    h.access = "viewer";
    expect(await addPlantFromAssistant("g1", { bedId: "b1", name: "X" })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    h.access = "none";
    expect(await addPlantFromAssistant("g1", { bedId: "b1", name: "X" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.guardCalls.every((c) => c[0] === "g1" && c[1] === "editContent")).toBe(true);
    expect(h.created).toEqual([]);
  });

  it("a bed of another garden (or an unknown bed) is not found and nothing is written", async () => {
    h.bedRows = [];
    expect(await addPlantFromAssistant("g1", { bedId: "foreign", name: "X" })).toEqual({
      ok: false,
      error: "notFound",
      fieldErrors: undefined,
    });
    // The bed is looked up inside this garden only.
    expect(JSON.stringify(h.bedWhere)).toContain("g1");
    expect(JSON.stringify(h.bedWhere)).toContain("foreign");
    expect(h.created).toEqual([]);
  });

  it("rejects bad input before anything is written", async () => {
    for (const bad of [
      null,
      {},
      { bedId: "b1" },
      { bedId: "b1", name: "   " },
      { bedId: "b1", name: "x".repeat(81) },
      { bedId: "b1", name: "X", quantity: 0 },
      { bedId: "b1", name: "X", quantity: 1.5 },
      { bedId: "b1", name: "X", status: "removed" },
      // The model must not smuggle a garden or a catalogue id.
      { bedId: "b1", name: "X", gardenId: "g2" },
      { bedId: "b1", name: "X", catalogId: "c9" },
    ]) {
      expect((await addPlantFromAssistant("g1", bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(
      await addPlantFromAssistant("g1", { bedId: "b1", name: "X", plantedDate: "2026-02-30" }),
    ).toMatchObject({ ok: false, error: "invalidDate" });
    expect(h.created).toEqual([]);
  });

  it("looks the name up as a whole, folded and LIKE-escaped, in all three name columns", async () => {
    await addPlantFromAssistant("g1", { bedId: "b1", name: "Ąžuolas 100%_x\\" });
    const q = new PgDialect().sqlToQuery(h.catalogWhere as never);
    // `%`, `_` and the backslash are escaped, so the name cannot act as a wildcard; no wildcard is added.
    const term = "azuolas 100\\%\\_x\\\\";
    expect(q.params.filter((x) => x === term)).toHaveLength(3);
    expect(q.sql.match(/ilike/gi)).toHaveLength(3);
    expect(q.sql).toContain("translate(");
  });

  it("passes a failed save through", async () => {
    h.createResult = { ok: false, error: "generic" };
    expect(await addPlantFromAssistant("g1", { bedId: "b1", name: "X" })).toEqual({
      ok: false,
      error: "generic",
    });
  });
});
