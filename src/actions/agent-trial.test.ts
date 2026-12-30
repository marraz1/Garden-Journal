import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ requireGardenAccess: vi.fn(), selects: 0 }));

vi.mock("server-only", () => ({}));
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
// Each select() is awaited either with .where() directly (garden row, counts).
vi.mock("@/db", () => ({
  db: {
    select: () => {
      h.selects += 1;
      return {
        from: () => ({ where: async () => (h.selects === 1 ? [{ name: "Home" }] : [{ n: 3 }]) }),
      };
    },
  },
}));

import { getGardenSummary } from "@/actions/agent-trial";
import { GardenNotFoundError } from "@/lib/guards";

beforeEach(() => {
  h.selects = 0;
  h.requireGardenAccess.mockReset().mockResolvedValue({ user: { id: "u1" }, role: "viewer" });
});
afterEach(() => vi.unstubAllEnvs());

describe("getGardenSummary (AI-01 trial tool)", () => {
  it("checks view access first and returns counts for a viewer", async () => {
    const r = await getGardenSummary("g1");
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "view");
    expect(r).toEqual({
      ok: true,
      data: { name: "Home", role: "viewer", beds: 3, objects: 3, openTasks: 3 },
    });
  });

  it("answers notFound for a non-member and reads nothing", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenNotFoundError());
    expect(await getGardenSummary("g1")).toEqual({ ok: false, error: "notFound" });
    expect(h.selects).toBe(0);
  });

  it("rejects an empty or oversized id before the guard", async () => {
    expect(await getGardenSummary("")).toMatchObject({ ok: false, error: "notFound" });
    expect(await getGardenSummary("x".repeat(65))).toMatchObject({ ok: false, error: "notFound" });
    expect(h.requireGardenAccess).not.toHaveBeenCalled();
  });

  it("is off in production unless AGENT_TRIAL=1", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AGENT_TRIAL", "");
    expect(await getGardenSummary("g1")).toEqual({ ok: false, error: "notFound" });
    expect(h.requireGardenAccess).not.toHaveBeenCalled();
  });
});
