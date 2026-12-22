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
