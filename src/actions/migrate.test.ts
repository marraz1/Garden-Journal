import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  cookieSet: vi.fn(),
  requireGardenAccess: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set: h.cookieSet }) }));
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
    requireGardenAccess: h.requireGardenAccess,
  };
});

import { dismissV1Banner } from "@/actions/migrate";
import { ForbiddenError, GardenNotFoundError } from "@/lib/guards";
import { v1BannerCookieName } from "@/lib/v1-migration";

beforeEach(() => {
  h.cookieSet.mockClear();
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "owner" });
});

describe("dismissV1Banner", () => {
  it("stores the user id under a per-garden cookie", async () => {
    expect(await dismissV1Banner("g1")).toEqual({ ok: true, data: undefined });
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "manageGarden");
    expect(h.cookieSet).toHaveBeenCalledWith(
      v1BannerCookieName("g1"),
      "u1",
      expect.objectContaining({ httpOnly: true, path: "/" }),
    );
  });
  it("refuses non-members and non-owners without setting a cookie", async () => {
    h.requireGardenAccess.mockRejectedValueOnce(new GardenNotFoundError());
    expect(await dismissV1Banner("g1")).toMatchObject({ ok: false, error: "notFound" });
    h.requireGardenAccess.mockRejectedValueOnce(new ForbiddenError());
    expect(await dismissV1Banner("g1")).toMatchObject({ ok: false, error: "forbidden" });
    expect(h.cookieSet).not.toHaveBeenCalled();
  });
});
