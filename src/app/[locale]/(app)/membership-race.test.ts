import { beforeEach, describe, expect, it, vi } from "vitest";

// A member who loses access mid-request must see "not found" (plan page) or an
// app shell without a V2 garden (layout), never a thrown 500. Mocks only: no DB.
const h = vi.hoisted(() => {
  class NotFound extends Error {}
  class Forbidden extends Error {}
  class GardenGone extends Forbidden {}
  return {
    NotFound,
    Forbidden,
    GardenGone,
    requireGardenAccess: vi.fn(),
    getGarden: vi.fn(),
    listPlanObjects: vi.fn(),
    listBedsWithPlants: vi.fn(),
    getActiveGarden: vi.fn(),
  };
});
const { NotFound, GardenGone } = h;

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new h.NotFound();
  },
  redirect: () => {
    throw new Error("unexpected redirect");
  },
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => (k: string) => k,
}));
vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "u1", name: "U", email: "e" } }),
}));
vi.mock("@/lib/gardens", () => ({
  getActiveGarden: h.getActiveGarden,
  listGardensForUser: async () => [],
}));
vi.mock("@/lib/guards", () => ({
  ForbiddenError: h.Forbidden,
  requireGardenAccess: h.requireGardenAccess,
}));
vi.mock("@/lib/queries/members", () => ({ getGarden: h.getGarden }));
vi.mock("@/lib/queries/beds", () => ({ listBedsWithPlants: h.listBedsWithPlants }));
vi.mock("@/lib/queries/plan-objects", () => ({
  listPlanObjects: h.listPlanObjects,
  listPlanObjectFacts: vi.fn(),
  listPlanObjectInfo: vi.fn(),
}));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: () => null }));
vi.mock("@/components/garden/plan-editor", () => ({ PlanEditor: () => null }));
vi.mock("@/components/migrate/v1-link-banner", () => ({ V1LinkBanner: () => null }));
vi.mock("@/components/plan/plan-objects", () => ({ PlanObjects: () => null }));
vi.mock("@/components/plan/plan-pending-add", () => ({ PlanPendingAdd: () => null }));
vi.mock("@/components/plan/plan-list", () => ({ PlanList: () => null }));
vi.mock("@/components/plan/plan-shell", () => ({ PlanShell: () => null }));
vi.mock("@/components/ui/skeleton", () => ({ Skeleton: () => null }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null }));
vi.mock("@/i18n/paths", () => ({ localizedPath: (_l: string, p: string) => p }));

import AppLayout from "./layout";
import PlanPage from "./plan/page";

const params = Promise.resolve({ locale: "lt" });

/** The page wraps its async `Plan` in Suspense; run that child like React would. */
async function runPlan() {
  const tree = (await PlanPage({ params })) as {
    props: { children: { type: unknown; props: object } };
  };
  const child = tree.props.children;
  return (child.type as (p: object) => Promise<unknown>)(child.props);
}

beforeEach(() => {
  h.requireGardenAccess.mockReset();
  h.getGarden.mockReset();
  h.listPlanObjects.mockReset();
  h.listBedsWithPlants.mockReset();
  h.getActiveGarden.mockReset().mockResolvedValue({ id: "g1", role: "owner" });
});

describe("plan page when access is lost", () => {
  it("answers not-found for a non-member instead of throwing the guard error", async () => {
    h.requireGardenAccess.mockRejectedValue(new GardenGone());
    await expect(runPlan()).rejects.toBeInstanceOf(NotFound);
    expect(h.requireGardenAccess).toHaveBeenCalledWith("g1", "view");
    expect(h.getGarden).not.toHaveBeenCalled();
  });

  it("rethrows unrelated failures so real outages stay visible", async () => {
    h.requireGardenAccess.mockRejectedValue(new Error("db down"));
    await expect(runPlan()).rejects.toThrow("db down");
  });
});

describe("plan page when a loader loses access after the guard passed", () => {
  beforeEach(() => {
    h.requireGardenAccess.mockResolvedValue({ user: { id: "u1" }, role: "viewer" });
  });

  it("maps a ForbiddenError from getGarden to not-found", async () => {
    h.getGarden.mockRejectedValue(new GardenGone());
    await expect(runPlan()).rejects.toBeInstanceOf(NotFound);
  });

  it("maps a ForbiddenError from the plan object loaders to not-found", async () => {
    h.getGarden.mockResolvedValue({ id: "g1", boundary: { type: "Polygon" } });
    h.listPlanObjects.mockRejectedValue(new GardenGone());
    await expect(runPlan()).rejects.toBeInstanceOf(NotFound);
  });

  it("maps a ForbiddenError from the V1 beds loader to not-found", async () => {
    h.getGarden.mockResolvedValue({ id: "g1", boundary: null });
    h.listBedsWithPlants.mockRejectedValue(new GardenGone());
    await expect(runPlan()).rejects.toBeInstanceOf(NotFound);
  });

  it("rethrows a non-guard loader failure", async () => {
    h.getGarden.mockRejectedValue(new Error("db down"));
    await expect(runPlan()).rejects.toThrow("db down");
  });
});

describe("app layout when getGarden refuses", () => {
  it("renders the shell with no V2 garden instead of crashing", async () => {
    h.getGarden.mockRejectedValue(new GardenGone());
    const el = (await AppLayout({ children: null, params })) as {
      props: { activeIsV2: boolean; activeGardenId: string };
    };
    expect(el.props.activeIsV2).toBe(false);
    expect(el.props.activeGardenId).toBe("g1");
  });

  it("rethrows unrelated failures", async () => {
    h.getGarden.mockRejectedValue(new Error("db down"));
    await expect(AppLayout({ children: null, params })).rejects.toThrow("db down");
  });
});
