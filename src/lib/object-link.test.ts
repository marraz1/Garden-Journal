import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as unknown[], where: null as unknown }));

vi.mock("server-only", () => ({}));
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

import { PgDialect } from "drizzle-orm/pg-core";
import { objectInGarden } from "./object-link";

beforeEach(() => {
  h.rows = [];
  h.where = null;
});

describe("objectInGarden", () => {
  it("is true only when a row comes back, false otherwise", async () => {
    h.rows = [{ id: "o1" }];
    expect(await objectInGarden("o1", "g1")).toBe(true);
    h.rows = [];
    expect(await objectInGarden("o1", "g1")).toBe(false);
  });

  it("constrains by BOTH object id and garden id, ANDed", async () => {
    await objectInGarden("obj-123", "garden-456");
    const q = new PgDialect().sqlToQuery(h.where as never);
    expect(q.sql).toMatch(/"garden_object"\."id" = \$1/);
    expect(q.sql).toMatch(/"garden_object"\."garden_id" = \$2/);
    expect(q.sql).toMatch(/ and /i);
    expect(q.sql).toMatch(/"garden_object"\."kind" <> \$3/);
    expect(q.params).toEqual(["obj-123", "garden-456", "lawn"]);
  });
});
