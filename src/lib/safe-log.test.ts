import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return { AuthError, ForbiddenError, GardenNotFoundError };
});

import { describeError } from "./safe-log";
import { withAction } from "./action-result";

/** Mimics DrizzleQueryError: SQL and parameters in the message, driver error on cause. */
function drizzleInsertFailure() {
  const cause = Object.assign(
    new Error('duplicate key value violates unique constraint "users_email_unique"'),
    {
      name: "NeonDbError",
      code: "23505",
    },
  );
  return Object.assign(
    new Error(
      'Failed query: insert into "users" ("email", "password_hash") values ($1, $2)\nparams: victim@example.com,$2b$12$secrethashvalue',
    ),
    { name: "DrizzleQueryError", cause },
  );
}

describe("describeError", () => {
  it("keeps name, code and a short driver message but no SQL parameters", () => {
    const out = describeError(drizzleInsertFailure());
    expect(out).toContain("name=DrizzleQueryError");
    expect(out).toContain("code=23505");
    expect(out).toContain("users_email_unique");
    expect(out).not.toContain("victim@example.com");
    expect(out).not.toContain("secrethash");
    expect(out).not.toContain("insert into");
  });

  it("handles non-Error values and truncates long messages", () => {
    expect(describeError("boom victim@example.com")).toBe("name=NonError");
    expect(describeError(new Error("x".repeat(500))).length).toBeLessThan(160);
  });
});

describe("withAction logging", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs a failed insert without parameter values and returns generic", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await withAction(async () => {
      throw drizzleInsertFailure();
    });
    expect(result).toEqual({ ok: false, error: "generic", fieldErrors: undefined });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("DrizzleQueryError");
    expect(logged).toContain("23505");
    expect(logged).not.toContain("victim@example.com");
    expect(logged).not.toContain("secrethash");
  });
});
