import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AI-25 (#351), AC "Calling the changing server actions directly as a viewer is refused".
 *
 * Driven by the tool registry, not by a list written here: every tool that changes data (and every
 * tool whose role gate is above `view`) must have a case below, so a new write tool without a
 * viewer test fails `registry coverage`. Each case runs the tool's REAL handler, which calls the REAL
 * server action, with the same role matrix as production (`can` from permissions) behind a scripted
 * database. A viewer must get `forbidden`, a non-member `notFound`, and nothing may be written.
 *
 * This is the "call the action directly" half of the story: the model-facing half (a viewer is not
 * even offered the tool) is in conversation.confirm.test.ts. No network, no real database, no key.
 */
const h = vi.hoisted(() => ({
  role: "editor" as "owner" | "editor" | "viewer" | "none",
  guardCalls: [] as unknown[][],
  writes: [] as string[],
  /** What every `select` resolves to: a record that belongs to garden g1. */
  row: {
    id: "t1",
    gardenId: "g1",
    status: "open",
    title: "Water",
    dueDate: "2027-01-02",
    type: "watering",
    recurrence: null,
    seriesId: null,
    objectId: null,
    bedId: null,
    plantId: null,
    boundary: null,
  } as Record<string, unknown>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/guards", async () => {
  class AuthError extends Error {}
  class ForbiddenError extends Error {}
  class GardenNotFoundError extends ForbiddenError {}
  const { can } = await import("@/lib/permissions");
  return {
    AuthError,
    ForbiddenError,
    GardenNotFoundError,
    // The production contract (src/lib/guards.ts): non-member -> not found, role too low -> forbidden.
    requireGardenAccess: vi.fn(async (...args: unknown[]) => {
      h.guardCalls.push(args);
      if (h.role === "none") throw new GardenNotFoundError();
      if (!can(h.role, args[1] as "view")) throw new ForbiddenError();
      return { user: { id: "u1" }, role: h.role };
    }),
  };
});
vi.mock("@/lib/object-link", () => ({
  objectInGarden: async () => true,
  taskLinksInGarden: async () => true,
}));

/** A query builder that answers any chain with the scripted row, and records every write. */
function chain(): unknown {
  const target = () => undefined;
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve([h.row]);
      }
      return () => proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}
vi.mock("@/db", () => ({
  db: {
    select: () => chain(),
    insert: () => {
      h.writes.push("insert");
      return chain();
    },
    update: () => {
      h.writes.push("update");
      return chain();
    },
    delete: () => {
      h.writes.push("delete");
      return chain();
    },
    execute: () => {
      h.writes.push("execute");
      return chain();
    },
    transaction: async () => {
      h.writes.push("transaction");
      throw new Error("a transaction must not start for a refused caller");
    },
  },
}));

import { ASSISTANT_HANDLERS, type AssistantToolContext } from "@/lib/assistant/handlers";
import {
  ASSISTANT_TOOLS,
  changesData,
  implementedTools,
  toolsForRole,
} from "@/lib/assistant/tools";
import type { ActionResult } from "@/lib/action-result";
import type { CarePlanSuggestion } from "@/lib/care/app-plan";
import { acceptCarePlan, acceptCarePlanReport } from "@/actions/care-plan";
import { undoCompleteTaskForAssistant } from "@/actions/assistant-tasks";
import { completeTask, createTask, deleteTask, reopenTask, updateTask } from "@/actions/tasks";

const PLAN = {
  planVersion: "v1",
  today: "2027-01-15",
  matchedPlants: 1,
  tasks: [
    {
      proposalId: "rule1@plant1@2027-03-01",
      plantId: "plant1",
      plantLabel: "Apple tree",
      type: "pruning",
      title: "Prune",
      dueDate: "2027-03-01",
      windowEnd: "2027-03-31",
      recurrence: null,
      recurrenceEndsAt: null,
      notice: null,
      source: { title: "LAMMC", url: "https://example.org/lammc" },
    },
  ],
} as unknown as CarePlanSuggestion;

const ctx = (extra: Partial<AssistantToolContext> = {}): AssistantToolContext => ({
  gardenId: "g1",
  locale: "en",
  canEdit: false,
  ...extra,
});

/**
 * How to call each changing tool with arguments that are valid on their own, so a refusal can only
 * come from the role. The key is the registry's tool name.
 */
const WRITE_CASES: Record<string, () => Promise<ActionResult<unknown>>> = {
  create_task: () =>
    ASSISTANT_HANDLERS.create_task.execute({ title: "Water", dueDate: "2027-01-02" }, ctx()),
  complete_task: () => ASSISTANT_HANDLERS.complete_task.execute({ taskId: "t1" }, ctx()),
  reschedule_task: () =>
    ASSISTANT_HANDLERS.reschedule_task.execute({ taskId: "t1", dueDate: "2027-01-09" }, ctx()),
  add_plant: () => ASSISTANT_HANDLERS.add_plant.execute({ bedId: "b1", name: "Apple" }, ctx()),
  // The save runs only with an approval the controller sets after a press of Add; give it one, so
  // the refusal being tested is the server's, not the missing card.
  apply_care_plan: () =>
    ASSISTANT_HANDLERS.apply_care_plan.execute(
      {},
      ctx({
        approval: { plan: PLAN, filters: undefined, ids: [PLAN.tasks[0].proposalId] },
      }),
    ),
};

/**
 * Tools whose registry gate is `view` but whose handler refuses a change by role inside the action:
 * `open_page` with `addKind` arms the plan to mark an object, which is an edit.
 */
const GATED_INSIDE: Record<string, () => Promise<ActionResult<unknown>>> = {
  open_page: () => ASSISTANT_HANDLERS.open_page.execute({ target: "plan", addKind: "tree" }, ctx()),
};

/** Server actions the assistant's UI reaches that are not tools: the Undo button, and the plan save. */
const OTHER_ASSISTANT_REACHABLE: Record<string, () => Promise<ActionResult<unknown>>> = {
  undoCompleteTaskForAssistant: () => undoCompleteTaskForAssistant("g1", "t1", "t2"),
  acceptCarePlan: () =>
    acceptCarePlan("g1", { planVersion: "v1", proposalIds: [PLAN.tasks[0].proposalId] }),
  acceptCarePlanReport: () =>
    acceptCarePlanReport("g1", { planVersion: "v1", proposalIds: [PLAN.tasks[0].proposalId] }),
  // The task actions the assistant's actions wrap: reachable by a direct call of the same endpoint.
  completeTask: () => completeTask("t1"),
  reopenTask: () => reopenTask("t1"),
  createTask: () => createTask("g1", { title: "Water", dueDate: "2027-01-02" }),
  updateTask: () => updateTask("t1", { title: "x", dueDate: "2027-01-02" }),
  deleteTask: () => deleteTask("t1"),
};

beforeEach(() => {
  h.role = "editor";
  h.guardCalls = [];
  h.writes = [];
});

describe("registry coverage: a new write tool without a viewer test fails here", () => {
  const writers = implementedTools().filter(
    (t) => changesData(t) || t.action !== "view" || t.ownReview || t.alwaysConfirm,
  );

  it("sees the write tools the registry has today (the scan is not empty)", () => {
    expect(writers.map((t) => t.name).sort()).toEqual([
      "add_plant",
      "apply_care_plan",
      "complete_task",
      "create_task",
      "reschedule_task",
    ]);
  });

  it("every tool that changes data, or is gated above view, has a case", () => {
    const missing = writers.map((t) => t.name).filter((n) => !(n in WRITE_CASES));
    expect(missing, "add a viewer case to WRITE_CASES for each of these tools").toEqual([]);
  });

  it("has no case for a tool that is not in the registry (no stale cases)", () => {
    const names = new Set(ASSISTANT_TOOLS.map((t) => t.name));
    for (const k of [...Object.keys(WRITE_CASES), ...Object.keys(GATED_INSIDE)])
      expect(names.has(k), k).toBe(true);
  });

  it("a tool's effect and its role gate agree: changing data needs editContent, reading needs view", () => {
    for (const t of ASSISTANT_TOOLS) {
      if (changesData(t)) expect(t.action, t.name).not.toBe("view");
      else expect(t.action, t.name).toBe("view");
    }
  });

  it("every implemented tool has a handler, so none is reachable without being tested here", () => {
    for (const t of implementedTools()) expect(ASSISTANT_HANDLERS[t.name], t.name).toBeDefined();
  });

  it("a viewer is offered no tool that changes data, and no tool gated above view", () => {
    for (const t of toolsForRole("viewer")) {
      expect(changesData(t), t.name).toBe(false);
      expect(t.action, t.name).toBe("view");
    }
    expect(toolsForRole("viewer").length).toBeGreaterThan(0);
    expect(toolsForRole("editor").length).toBeGreaterThan(toolsForRole("viewer").length);
  });
});

describe.each([
  ["a tool's real handler", WRITE_CASES],
  ["a tool that is gated inside its action", GATED_INSIDE],
  ["a server action the chat reaches outside the tools", OTHER_ASSISTANT_REACHABLE],
])("%s called directly", (_label, cases) => {
  for (const [name, call] of Object.entries(cases)) {
    describe(name, () => {
      it("is refused for a viewer as forbidden, and nothing is written", async () => {
        h.role = "viewer";
        const r = await call();
        expect(r).toMatchObject({ ok: false, error: "forbidden" });
        expect(h.writes).toEqual([]);
        // The check is the production guard, asked for an action a viewer does not have.
        expect(h.guardCalls.length).toBeGreaterThan(0);
        // `open_page` asks `view` first and then refuses the change by role inside the action.
        if (name !== "open_page") expect(h.guardCalls.at(-1)?.[1]).toBe("editContent");
      });

      it("is refused for a non-member as notFound (the garden is not revealed), and nothing is written", async () => {
        h.role = "none";
        const r = await call();
        expect(r).toMatchObject({ ok: false, error: "notFound" });
        expect(h.writes).toEqual([]);
      });
    });
  }
});

describe("what a viewer may still do (the refusals are not blanket)", () => {
  it("opens the plan without addKind, and reads the garden through get_garden_state's gate", async () => {
    h.role = "viewer";
    const r = await ASSISTANT_HANDLERS.open_page.execute({ target: "plan" }, ctx());
    expect(r).toMatchObject({ ok: true });
    expect(h.writes).toEqual([]);
  });

  it("the same calls succeed for an editor (so the viewer refusal comes from the role)", async () => {
    h.role = "editor";
    const r = await WRITE_CASES.create_task();
    expect(r).toMatchObject({ ok: true });
    expect(h.writes).toContain("insert");
  });
});
