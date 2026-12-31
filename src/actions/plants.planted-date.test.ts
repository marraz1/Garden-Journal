import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  plant: { bedId: "b1", plantedDate: null as string | null },
  set: null as Record<string, unknown> | null,
}));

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
    requireUser: vi.fn(),
    requireGardenAccess: vi.fn(),
  };
});
vi.mock("@/db", async () => {
  const schema = await import("@/db/schema");
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            limit: async () => (table === schema.beds ? [{ gardenId: "g1" }] : [h.plant]),
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          h.set = values;
          return { where: async () => undefined };
        },
      }),
    },
  };
});

import { updatePlantStatus } from "./plants";

describe("updatePlantStatus planting date (app zone, not server clock)", () => {
  const originalTz = process.env.TZ;
  beforeEach(() => {
    // Simulate a UTC server (e.g. Vercel) so the old new Date()-based code is wrong near midnight.
    process.env.TZ = "UTC";
    vi.useFakeTimers();
    h.plant = { bedId: "b1", plantedDate: null };
    h.set = null;
  });
  afterEach(() => {
    vi.useRealTimers();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("stores the Vilnius date at 00:30 Vilnius (22:30 UTC the previous day, winter)", async () => {
    vi.setSystemTime(new Date("2026-01-14T22:30:00Z")); // 00:30 on 15 Jan in Vilnius (UTC+2)
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-01-15");
  });

  it("stores the Vilnius date at 00:30 Vilnius in summer (21:30 UTC, UTC+3)", async () => {
    vi.setSystemTime(new Date("2026-07-14T21:30:00Z"));
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-07-15");
  });

  it("handles the spring DST boundary (clocks go forward 2026-03-29 03:00 -> 04:00)", async () => {
    // 00:30 UTC+2 on the 29th is 22:30Z on the 28th, before the switch.
    vi.setSystemTime(new Date("2026-03-28T22:30:00Z"));
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-03-29");
    // 00:30Z on the 29th is 03:30 Vilnius pre-switch moment; still the 29th.
    vi.setSystemTime(new Date("2026-03-29T01:30:00Z"));
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-03-29");
  });

  it("handles the autumn DST boundary (clocks go back 2026-10-25 04:00 -> 03:00)", async () => {
    vi.setSystemTime(new Date("2026-10-24T21:30:00Z")); // 00:30 on the 25th, UTC+3
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-10-25");
    vi.setSystemTime(new Date("2026-10-25T22:30:00Z")); // 00:30 on the 26th, UTC+2
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-10-26");
  });

  it("keeps an existing planting date and ignores non-planted statuses", async () => {
    vi.setSystemTime(new Date("2026-01-14T22:30:00Z"));
    h.plant.plantedDate = "2026-01-01";
    await updatePlantStatus("p1", "planted");
    expect(h.set?.plantedDate).toBe("2026-01-01");
    h.plant.plantedDate = null;
    await updatePlantStatus("p1", "harvesting");
    expect(h.set?.plantedDate).toBeNull();
  });
});
