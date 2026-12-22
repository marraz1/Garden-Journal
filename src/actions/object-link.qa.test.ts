import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ inserted: null as unknown, inGarden: true, order: [] as string[] }));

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
    requireGardenAccess: vi.fn(async () => {
      h.order.push("guard");
      return { user: { id: "u1" }, role: "editor" };
    }),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => {
    h.order.push("objectInGarden");
    return h.inGarden;
  },
  taskLinksInGarden: async () => true,
}));
vi.mock("@/db", () => ({
  db: {
    insert: () => ({
      values: (v: unknown) => {
        h.inserted = v;
        return { returning: async () => [{ id: "new" }] };
      },
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  },
}));

import { createTask } from "@/actions/tasks";

const task = { title: "T", dueDate: "2026-05-01", type: "other" };

beforeEach(() => {
  h.inserted = null;
  h.inGarden = true;
  h.order = [];
});

describe("createTask object link", () => {
  it("rejects a foreign object and inserts nothing", async () => {
    h.inGarden = false;
    expect(await createTask("g1", { ...task, objectId: "foreign" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.inserted).toBeNull();
  });

  it("runs the access guard before the object lookup", async () => {
    await createTask("g1", { ...task, objectId: "o1" });
    expect(h.order).toEqual(["guard", "objectInGarden"]);
    expect(h.inserted).toMatchObject({ objectId: "o1", gardenId: "g1" });
  });

  it("stores no object when none is sent", async () => {
    await createTask("g1", task);
    expect(h.inserted).toMatchObject({ objectId: null });
  });
});
