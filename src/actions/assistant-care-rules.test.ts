import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return { AuthError, ForbiddenError, GardenNotFoundError, requireUser: h.requireUser };
});

import { AuthError } from "@/lib/guards";
import { listCareRulesForAssistant } from "./assistant-care-rules";

beforeEach(() => {
  h.requireUser.mockReset();
});

describe("listCareRulesForAssistant", () => {
  it("needs a signed-in user", async () => {
    h.requireUser.mockImplementation(async () => {
      throw new AuthError();
    });
    expect(await listCareRulesForAssistant({})).toEqual({
      ok: false,
      error: "signInRequired",
      fieldErrors: undefined,
    });
  });

  it("returns rules in the app locale", async () => {
    h.requireUser.mockResolvedValue({ id: "u1" });
    const r = await listCareRulesForAssistant({ species: "apple", taskType: "pruning" }, "en");
    expect(r.ok && r.data.found).toBe(true);
    const lt = await listCareRulesForAssistant({ species: "apple", taskType: "pruning" });
    expect(r.ok && lt.ok && r.data.rules[0].title !== lt.data.rules[0].title).toBe(true);
  });

  it("reports an empty result as found: false", async () => {
    h.requireUser.mockResolvedValue({ id: "u1" });
    const r = await listCareRulesForAssistant({ species: "apple", month: 1, taskType: "harvest" });
    expect(r.ok && r.data.found).toBe(false);
  });

  it("rejects invalid input with an errors key", async () => {
    h.requireUser.mockResolvedValue({ id: "u1" });
    const r = await listCareRulesForAssistant({ month: 99 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("careRulesInputInvalid");
  });
});
