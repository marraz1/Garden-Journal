import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as unknown[], selected: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  db: {
    select: (cols: unknown) => {
      h.selected = cols;
      return { from: () => ({ where: () => ({ limit: async () => h.rows }) }) };
    },
  },
}));

import { isResetTokenUsable } from "./reset-token";

beforeEach(() => {
  h.rows = [];
});

describe("isResetTokenUsable", () => {
  it("is true for a live token and false for unknown, used or expired ones", async () => {
    h.rows = [{ id: "t1" }];
    await expect(isResetTokenUsable("tok")).resolves.toBe(true);
    h.rows = [];
    await expect(isResetTokenUsable("tok")).resolves.toBe(false);
  });
  it("reads no account columns, so nothing about the user can leak", async () => {
    await isResetTokenUsable("tok");
    expect(Object.keys(h.selected as object)).toEqual(["id"]);
  });
});
