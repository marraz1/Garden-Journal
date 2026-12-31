import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  access: "editor" as "editor" | "viewer" | "none",
  rows: [] as Array<Record<string, unknown>>,
  where: null as unknown,
}));

vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  and: (...conds: unknown[]) => ({ and: conds }),
  eq: (col: { name?: string }, val: unknown) => ({ eq: [col?.name ?? "?", val] }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", async () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    requireGardenAccess: vi.fn(async () => {
      if (h.access === "none") throw new GardenNotFoundError();
      return { user: { id: "u1" }, role: h.access };
    }),
  };
});
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (w: unknown) => {
          h.where = w;
          return { limit: async () => h.rows };
        },
      }),
    }),
  },
}));

import { openPageForAssistant } from "@/actions/assistant-links";

beforeEach(() => {
  h.access = "editor";
  h.rows = [];
  h.where = null;
});

const open = (input: unknown, locale?: string) => openPageForAssistant("g1", input, locale);

describe("openPageForAssistant (AI-17)", () => {
  it("links the plan, with the /en prefix for English only", async () => {
    expect(await open({ target: "plan" }, "en")).toEqual({
      ok: true,
      data: { target: "plan", path: "/en/plan", title: null },
    });
    expect(await open({ target: "plan" }, "lt")).toMatchObject({ data: { path: "/plan" } });
    expect(await open({ target: "plan" })).toMatchObject({ data: { path: "/plan" } });
    expect(await open({ target: "plan" }, "xx")).toMatchObject({ data: { path: "/plan" } });
  });

  it("a garden without a boundary (grid plan) gets the plain plan, a flag and a note instead of a dead link", async () => {
    h.rows = [{ boundary: null }];
    const r = await open({ target: "plan", addKind: "tree" }, "en");
    expect(r).toMatchObject({
      ok: true,
      data: { path: "/en/plan", canMarkOnPlan: false, note: expect.stringContaining("add menu") },
    });
    // Without a kind there is nothing to arm, so no flag.
    expect(await open({ target: "plan" })).toEqual({
      ok: true,
      data: { target: "plan", path: "/plan", title: null },
    });
  });

  it("opens the plan ready to mark a tree, and any kind the editor can mark", async () => {
    h.rows = [{ boundary: { type: "Polygon" } }];
    expect(await open({ target: "plan", addKind: "tree" }, "en")).toMatchObject({
      ok: true,
      data: { path: "/en/plan?add=tree", canMarkOnPlan: true },
    });
    expect(await open({ target: "plan", addKind: "bush" }, "lt")).toMatchObject({
      data: { path: "/plan?add=bush" },
    });
    expect(await open({ target: "plan", addKind: "hedge" })).toMatchObject({ ok: true });
  });

  it("refuses a kind the plan cannot be armed with, and any made-up value", async () => {
    h.rows = [{ boundary: { type: "Polygon" } }];
    for (const addKind of ["lawn", "nonsense", "tree&x=1", "../etc", 7, {}, ""]) {
      expect(await open({ target: "plan", addKind }), String(addKind)).toMatchObject({
        ok: false,
        error: "objectInvalid",
      });
    }
  });

  it("a viewer may open the plan but not an add link", async () => {
    h.access = "viewer";
    expect(await open({ target: "plan" })).toMatchObject({ ok: true });
    expect(await open({ target: "plan", addKind: "tree" })).toEqual({
      ok: false,
      error: "forbidden",
      fieldErrors: undefined,
    });
  });

  it("links a task of this garden to the task list and returns its title", async () => {
    h.rows = [{ title: "Apipurkšti obelis" }];
    expect(await open({ target: "task", id: "t1" }, "en")).toEqual({
      ok: true,
      data: { target: "task", path: "/en/tasks", title: "Apipurkšti obelis" },
    });
    // Looked up inside this garden only.
    expect(JSON.stringify(h.where)).toContain("g1");
    expect(JSON.stringify(h.where)).toContain("t1");
  });

  it("links an object page with an encoded id, and a map bed through its object", async () => {
    h.rows = [{ name: "Obelis" }];
    expect(await open({ target: "object", id: "o 1" }, "en")).toMatchObject({
      data: { path: "/en/objects/o%201", title: "Obelis" },
    });
    h.rows = [{ name: "Lysvė", objectId: "o9" }];
    expect(await open({ target: "bed", id: "b1" })).toMatchObject({
      data: { path: "/objects/o9", title: "Lysvė" },
    });
    h.rows = [{ name: "Lysvė", objectId: null }];
    expect(await open({ target: "bed", id: "b1" }, "en")).toMatchObject({
      data: { path: "/en/beds/b1" },
    });
  });

  it("an id that is not in this garden, a missing id and an unknown target are not found", async () => {
    h.rows = [];
    for (const input of [
      { target: "task", id: "foreign" },
      { target: "object", id: "foreign" },
      { target: "bed", id: "foreign" },
      { target: "task" },
      { target: "object", id: "" },
      { target: "javascript:alert(1)" },
      {},
      null,
    ]) {
      expect(await open(input), JSON.stringify(input)).toMatchObject({
        ok: false,
        error: "notFound",
      });
    }
  });

  it("a non-member gets not found", async () => {
    h.access = "none";
    expect(await open({ target: "plan" })).toMatchObject({ ok: false, error: "notFound" });
  });
});
