import { describe, expect, it, vi } from "vitest";
import { writeV1Beds, type V1BedPlan } from "@/lib/v1-link-tx";
import type { DbTx } from "@/lib/lawn-sync";

// action-result pulls in the guards (and so Auth.js); none of it is exercised here.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/db", () => ({ db: {} }));

const plan = (id: string, gridW = 2, gridH = 2): V1BedPlan => ({
  bed: { id, name: id, gridW, gridH },
  geometry: { type: "rect", x: 0, y: 0, w: 1, h: 1, rot: 0 },
  attributes: {},
});

/** A transaction double: one multi-row insert, then one set-based UPDATE. */
function fakeTx(rowCount: number | null) {
  const execute = vi.fn(async () => ({ rowCount }));
  const returning = vi.fn(async () => [{ id: "o1" }, { id: "o2" }]);
  const values = vi.fn(() => ({ returning }));
  const insert = vi.fn(() => ({ values }));
  return { tx: { insert, execute } as unknown as DbTx, insert, execute, values };
}

describe("writeV1Beds", () => {
  it("does nothing for an empty plan", async () => {
    const { tx, insert, execute } = fakeTx(0);
    await writeV1Beds(tx, "g1", "u1", []);
    expect(insert).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("inserts all objects in one statement and updates all beds in one statement", async () => {
    const { tx, insert, execute, values } = fakeTx(2);
    await writeV1Beds(tx, "g1", "u1", [plan("b1"), plan("b2")]);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(values).toHaveBeenCalledWith([
      expect.objectContaining({ gardenId: "g1", kind: "bed", name: "b1", createdBy: "u1" }),
      expect.objectContaining({ gardenId: "g1", kind: "bed", name: "b2", createdBy: "u1" }),
    ]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["one bed UPDATE was swallowed", 1],
    ["no bed was updated", 0],
    ["the driver reports no count", null],
  ])("throws, so the transaction rolls back, when %s", async (_n, rowCount) => {
    const { tx } = fakeTx(rowCount);
    await expect(writeV1Beds(tx, "g1", "u1", [plan("b1"), plan("b2")])).rejects.toThrow(
      "bed link count mismatch",
    );
  });
});
