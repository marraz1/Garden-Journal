import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextDueDate } from "@/lib/recurrence";

const h = vi.hoisted(() => ({
  updated: null as Record<string, unknown> | null,
  existing: {
    id: "t1",
    gardenId: "g1",
    bedId: null,
    plantId: "p1",
    seriesId: null as string | null,
  },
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
    requireGardenAccess: vi.fn(async () => ({ user: { id: "u1" }, role: "editor" })),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async () => true,
}));
vi.mock("@/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [h.existing] }) }) }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        h.updated = v;
        return { where: async () => undefined };
      },
    }),
  },
}));

import { updateTask } from "@/actions/tasks";

const base = { title: "T", dueDate: "2027-05-01", type: "pruning" };
beforeEach(() => {
  h.updated = null;
  h.existing.seriesId = null;
});

describe("updateTask and care-plan series ids", () => {
  it("keeps the care key when recurrence is switched off", async () => {
    h.existing.seriesId = "care:apple.prune@p1";
    expect((await updateTask("t1", base)).ok).toBe(true);
    expect(h.updated).toMatchObject({ recurrence: null, seriesId: "care:apple.prune@p1" });
    // A one-off never spawns a next occurrence on completion.
    expect(nextDueDate(null, "2027-05-01", null)).toBeNull();
  });

  it("still clears an ordinary series id when recurrence is switched off", async () => {
    h.existing.seriesId = "some-series";
    await updateTask("t1", base);
    expect(h.updated).toMatchObject({ seriesId: null });
  });

  it("keeps the care key on a recurring edit", async () => {
    h.existing.seriesId = "care:apple.prune@p1";
    await updateTask("t1", { ...base, recurrence: { freq: "weekly", interval: 1 } });
    expect(h.updated).toMatchObject({ seriesId: "care:apple.prune@p1" });
  });
});

describe("updateTask with long notes (AW-54 accept and AW-55 import produce up to 1500 chars)", () => {
  it("accepts notes up to 1500 characters, so an imported or accepted task can be edited", async () => {
    const notes = "n".repeat(1500);
    expect((await updateTask("t1", { ...base, notes })).ok).toBe(true);
    expect(h.updated).toMatchObject({ notes });
  });

  it("refuses longer notes with an accurate error, not 'required'", async () => {
    const r = await updateTask("t1", { ...base, notes: "n".repeat(1501) });
    expect(r).toMatchObject({ ok: false, error: "fieldTooLong" });
    expect(h.updated).toBeNull();
    // A really missing field is still 'required'.
    expect(await updateTask("t1", { ...base, title: "" })).toMatchObject({
      ok: false,
      error: "required",
    });
  });
});
