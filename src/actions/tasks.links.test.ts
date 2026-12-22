import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  inserted: null as unknown,
  updated: null as unknown,
  order: [] as string[],
  linksOk: true,
  linkArgs: null as unknown,
  existing: { id: "t1", gardenId: "g1", bedId: "oldBed", plantId: null, seriesId: null },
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
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [h.existing] }) }) }),
    insert: () => ({
      values: (v: unknown) => {
        h.inserted = v;
        return { returning: async () => [{ id: "new" }] };
      },
    }),
    update: () => ({
      set: (v: unknown) => {
        h.updated = v;
        return { where: async () => undefined };
      },
    }),
  },
}));

import { createTask, updateTask } from "@/actions/tasks";

const task = { title: "T", dueDate: "2026-05-01", type: "other" };

beforeEach(() => {
  h.inserted = null;
  h.updated = null;
  h.order = [];
  h.linksOk = true;
  h.linkArgs = null;
});

describe("createTask bed/plant links", () => {
  it("rejects a foreign bed or plant and inserts nothing", async () => {
    h.linksOk = false;
    expect(await createTask("g1", { ...task, bedId: "x", plantId: "y" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.inserted).toBeNull();
  });

  it("runs the guard before the link lookup and stores own ids", async () => {
    const res = await createTask("g1", { ...task, bedId: "b1", plantId: "p1" });
    expect(res.ok).toBe(true);
    expect(h.order).toEqual(["guard", "links"]);
    expect(h.linkArgs).toEqual(["g1", expect.objectContaining({ bedId: "b1", plantId: "p1" })]);
    expect(h.inserted).toMatchObject({ bedId: "b1", plantId: "p1" });
  });
});

describe("updateTask bed/plant links", () => {
  it("rejects a foreign id and updates nothing", async () => {
    h.linksOk = false;
    expect(await updateTask("t1", { ...task, bedId: "x" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.updated).toBeNull();
  });

  it("guards first, passes the stored links so legacy ids are not re-checked", async () => {
    const res = await updateTask("t1", { ...task, bedId: "oldBed" });
    expect(res.ok).toBe(true);
    expect(h.order).toEqual(["guard", "links"]);
    expect(h.linkArgs).toEqual([
      "g1",
      expect.objectContaining({ bedId: "oldBed" }),
      expect.objectContaining({ bedId: "oldBed" }),
    ]);
  });

  it("still lets the form clear the links with null", async () => {
    const res = await updateTask("t1", { ...task, bedId: null, plantId: null });
    expect(res.ok).toBe(true);
    expect(h.updated).toMatchObject({ bedId: null, plantId: null });
  });
});
