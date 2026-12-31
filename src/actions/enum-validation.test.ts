import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  access: vi.fn(),
  updates: [] as unknown[],
  selects: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: vi.fn() }) }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireUser: vi.fn(),
    requireGardenAccess: h.access,
  };
});
vi.mock("@/lib/lawn-sync", () => ({ syncLawn: vi.fn(), lockGarden: vi.fn() }));
vi.mock("@/db", () => ({
  db: {
    update: () => ({
      set: (v: unknown) => ({
        where: async () => {
          h.updates.push(v);
        },
      }),
    }),
    select: () => {
      h.selects++;
      return { from: () => ({ where: () => ({ limit: async () => [] }) }) };
    },
  },
}));

import { changeMemberRole } from "./gardens";
import { updatePlantStatus } from "./plants";

describe("runtime enum validation", () => {
  beforeEach(() => {
    h.updates.length = 0;
    h.selects = 0;
    h.access.mockReset();
  });

  it.each(["owner", "admin", "", null, undefined, 3])(
    "changeMemberRole rejects %s with required and never touches the DB",
    async (role) => {
      const r = await changeMemberRole("g", "u", role);
      expect(r).toMatchObject({ ok: false, error: "required" });
      expect(h.access).not.toHaveBeenCalled();
      expect(h.updates).toHaveLength(0);
    },
  );

  it.each(["editor", "viewer"])("changeMemberRole accepts %s", async (role) => {
    h.access.mockResolvedValue({});
    expect(await changeMemberRole("g", "u", role)).toMatchObject({ ok: true });
    expect(h.updates).toEqual([{ role }]);
  });

  it.each(["deleted", "", null, undefined, "PLANTED"])(
    "updatePlantStatus rejects %s with required before any query",
    async (status) => {
      const r = await updatePlantStatus("p", status);
      expect(r).toMatchObject({ ok: false, error: "required" });
      expect(h.selects).toBe(0);
    },
  );

  it("updatePlantStatus lets a valid status through to the lookup", async () => {
    const r = await updatePlantStatus("p", "planted");
    expect(r).toMatchObject({ ok: false, error: "notFound" });
    expect(h.selects).toBe(1);
  });
});
