import { beforeEach, describe, expect, it, vi } from "vitest";

// listPlanObjects must leave a trace when rows are skipped, without leaking
// names or coordinates. Mocked db: no database access.
const h = vi.hoisted(() => ({ results: [] as unknown[][], selects: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/guards", () => ({ requireGardenAccess: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/db", () => {
  const chain = (rows: () => unknown[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy"]) c[m] = () => c;
    c.then = (res: (v: unknown) => unknown) => Promise.resolve(rows()).then(res);
    return c;
  };
  return { db: { select: () => chain(() => h.results[h.selects++] ?? []) } };
});

import { listPlanObjects } from "./plan-objects";

const good = (id: string) => ({
  id,
  kind: "bed",
  name: "Secret bed name",
  geometry: { type: "rect", x: 1, y: 2, w: 3, h: 4, rot: 0 },
});

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  h.results = [];
  h.selects = 0;
  warn?.mockRestore();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("listPlanObjects dropped rows", () => {
  it("logs one count-only line per load when rows are skipped", async () => {
    h.results = [
      [
        good("a"),
        { id: "b", kind: "bed", name: "Hidden Name 1", geometry: { type: "rect", x: 987654 } },
        { id: "c", kind: "tree", name: "Hidden Name 2", geometry: { type: "nonsense", x: 987655 } },
        { ...good("d"), kind: "spaceship" },
      ],
      [],
    ];
    const out = await listPlanObjects("g1");
    expect(out.map((o) => o.id)).toEqual(["a"]);

    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0].join(" "));
    expect(line).toContain("2 invalid geometry");
    expect(line).toContain("1 unknown kind");
    for (const secret of [
      "Hidden Name",
      "987654",
      "987655",
      "Secret bed name",
      "g1",
      '"b"',
      "c,",
    ]) {
      expect(line).not.toContain(secret);
    }
  });

  it("stays silent when every row is drawable, and on an empty garden", async () => {
    h.results = [[good("a"), good("b")], []];
    expect(await listPlanObjects("g1")).toHaveLength(2);
    h.selects = 0;
    h.results = [[], []];
    expect(await listPlanObjects("g1")).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs once per load, not once per bad row", async () => {
    const bad = { id: "x", kind: "bed", name: null, geometry: null };
    h.results = [Array.from({ length: 500 }, () => bad), []];
    await listPlanObjects("g1");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("500 invalid geometry");
  });

  it("counts an unknown kind on its own, even when every geometry is valid", async () => {
    h.results = [
      [good("a"), { ...good("b"), kind: "spaceship" }, { ...good("c"), kind: "ufo" }],
      [],
    ];
    const out = await listPlanObjects("g1");
    expect(out.map((o) => o.id)).toEqual(["a"]);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("0 invalid geometry");
    expect(line).toContain("2 unknown kind");
    expect(line).not.toContain("spaceship");
  });
});
