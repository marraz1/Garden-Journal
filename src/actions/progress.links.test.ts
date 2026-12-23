import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  order: [] as string[],
  linksOk: true,
  linkArgs: null as unknown,
  inserted: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async () => {
      h.order.push("guard");
      return { user: { id: "u1" }, role: "editor" };
    }),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async (...args: unknown[]) => {
    h.order.push("links");
    h.linkArgs = args;
    return h.linksOk;
  },
}));
vi.mock("@/db", () => ({
  db: {
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        insert: () => ({
          values: (v: unknown) => {
            h.inserted = v;
            return { returning: async () => [{ id: "log1" }] };
          },
        }),
      }),
  },
}));

import { createProgressLog } from "@/actions/progress";

beforeEach(() => {
  h.order = [];
  h.linksOk = true;
  h.linkArgs = null;
  h.inserted = null;
});

describe("createProgressLog bed/plant links", () => {
  it("rejects a foreign bed or plant with notFound and inserts nothing", async () => {
    h.linksOk = false;
    expect(await createProgressLog("g1", { note: "n", bedId: "x", plantId: "y" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.inserted).toBeNull();
  });

  it("runs the guard before the link lookup and stores own ids", async () => {
    const res = await createProgressLog("g1", { note: "n", bedId: "b1", plantId: "p1" });
    expect(res.ok).toBe(true);
    expect(h.order).toEqual(["guard", "links"]);
    expect(h.linkArgs).toEqual(["g1", expect.objectContaining({ bedId: "b1", plantId: "p1" })]);
    expect(h.inserted).toMatchObject({ bedId: "b1", plantId: "p1" });
  });
});

// #193: a bad metric used to come back as a generic "required".
describe("createProgressLog metric range errors", () => {
  it.each([
    ["200000 kg", { harvestKg: 200000 }, "metrics.harvestKg"],
    ["1e3", { harvestKg: "1e3" }, "metrics.harvestKg"],
    ["negative", { heightCm: -1 }, "metrics.heightCm"],
    ["10001 cm", { heightCm: 10001 }, "metrics.heightCm"],
    ["text", { heightCm: "abc" }, "metrics.heightCm"],
  ])(
    "%s returns a field-level metricOutOfRange and inserts nothing",
    async (_n, metrics, field) => {
      const res = await createProgressLog("g1", { note: "n", metrics });
      expect(res).toMatchObject({
        ok: false,
        error: "metricOutOfRange",
        fieldErrors: { [field]: ["metricOutOfRange"] },
      });
      expect(h.inserted).toBeNull();
    },
  );

  it("a missing note stays a plain required, and in-range metrics are stored", async () => {
    expect(await createProgressLog("g1", { metrics: { harvestKg: 1 } })).toMatchObject({
      ok: false,
      error: "required",
    });
    const res = await createProgressLog("g1", { note: "n", metrics: { harvestKg: "2,5" } });
    expect(res.ok).toBe(true);
    expect(h.inserted).toMatchObject({ metrics: { harvestKg: 2.5 } });
  });
});
