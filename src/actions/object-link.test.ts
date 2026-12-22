import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  inserted: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
  inGarden: true,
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
    requireGardenAccess: vi.fn().mockResolvedValue({ user: { id: "u1" }, role: "editor" }),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => h.inGarden,
  taskLinksInGarden: async () => true,
}));
vi.mock("@/db", () => {
  const tx = {
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        h.inserted ??= v;
        return { returning: async () => [{ id: "new" }] };
      },
    }),
  };
  return {
    db: {
      transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
      insert: tx.insert,
      select: () => ({
        from: () => ({
          where: () => ({ limit: async () => [{ id: "t1", gardenId: "g1", seriesId: null }] }),
        }),
      }),
      update: () => ({
        set: (v: Record<string, unknown>) => {
          h.updated = v;
          return { where: async () => undefined };
        },
      }),
    },
  };
});

import { createProgressLog } from "@/actions/progress";
import { updateTask } from "@/actions/tasks";

beforeEach(() => {
  h.inserted = null;
  h.updated = null;
  h.inGarden = true;
});

describe("object links from the picker", () => {
  it("stores the object on a new progress entry", async () => {
    const r = await createProgressLog("g1", { note: "x", objectId: "o1" });
    expect(r.ok).toBe(true);
    expect(h.inserted).toMatchObject({ objectId: "o1" });
  });

  it("rejects an object of another garden on a progress entry", async () => {
    h.inGarden = false;
    expect(await createProgressLog("g1", { note: "x", objectId: "foreign" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.inserted).toBeNull();
  });

  const task = { title: "T", dueDate: "2026-05-01", type: "other" };

  it("rejects a foreign object when editing a task", async () => {
    h.inGarden = false;
    expect(await updateTask("t1", { ...task, objectId: "foreign" })).toMatchObject({
      ok: false,
      error: "notFound",
    });
    expect(h.updated).toBeNull();
  });

  it("links, unlinks, and leaves the link alone when the field is absent", async () => {
    await updateTask("t1", { ...task, objectId: "o1" });
    expect(h.updated).toMatchObject({ objectId: "o1" });
    await updateTask("t1", { ...task, objectId: null });
    expect(h.updated).toMatchObject({ objectId: null });
    await updateTask("t1", task);
    expect(h.updated).not.toHaveProperty("objectId");
  });
});
