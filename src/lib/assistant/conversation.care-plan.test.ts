import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole } from "@/db/schema";
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";

const h = vi.hoisted(() => ({
  suggest: vi.fn(),
  accept: vi.fn(),
  garden: vi.fn(),
}));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: h.garden }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: vi.fn() }));
vi.mock("@/actions/tasks", () => ({ rescheduleTask: vi.fn() }));
vi.mock("@/actions/assistant-tasks", () => ({
  createTaskForAssistant: vi.fn(),
  completeTaskForAssistant: vi.fn(),
  undoCompleteTaskForAssistant: vi.fn(),
}));
vi.mock("@/actions/assistant-plants", () => ({ addPlantFromAssistant: vi.fn() }));
vi.mock("@/actions/assistant-links", () => ({ openPageForAssistant: vi.fn() }));
vi.mock("@/actions/care-plan", () => ({
  suggestCarePlan: h.suggest,
  acceptCarePlanReport: h.accept,
}));

import { ASSISTANT_HANDLERS } from "./handlers";
import { ConversationController, type RuntimeModules } from "./conversation";
import type { AiPrefs, AiSetup } from "./ai-storage";
import { ASSISTANT_TOOLS } from "./tools";
import {
  APP_ORIGIN,
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type ScriptedReply,
} from "./testing/fake-provider";

/**
 * AI-20 (#346): the care plan review card through the real engine, the real handlers and a fake
 * provider. The server actions are replaced by an in-memory garden. No network, no key, no cost.
 */

async function loadRuntimeFromDisk(): Promise<RuntimeModules> {
  const [engine, trace] = await Promise.all([
    import("../../../public/agent/runtime/engine.js"),
    import("../../../public/agent/runtime/trace.js"),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus } as unknown as RuntimeModules;
}

const SETUP: AiSetup = {
  providerId: "custom",
  providerName: "provider.test",
  router: PROVIDER_ROUTER,
  model: "fake-model",
  key: FAKE_KEY,
};

function task(i: number): SuggestedTask {
  const id = String(i).padStart(4, "0");
  return {
    proposalId: `rule${id}@plant1@2027-03-01`,
    plantId: "plant1",
    plantLabel: "Apple tree",
    type: i === 1 ? "spraying" : "pruning",
    title: `Task ${id}`,
    dueDate: "2027-03-01",
    windowEnd: "2027-03-31",
    recurrence: null,
    recurrenceEndsAt: null,
    notice: i === 1 ? "Follow the product label." : null,
    source: { title: "LAMMC", url: "https://example.org/lammc" },
  };
}

/** An in-memory garden: the plan version changes whenever the garden does. */
let garden: { version: number; open: SuggestedTask[]; matchedPlants: number };
let saves: { planVersion: string; proposalIds: string[] }[];
const planNow = (): CarePlanSuggestion => ({
  planVersion: `v${garden.version}`,
  today: "2027-01-15",
  matchedPlants: garden.matchedPlants,
  tasks: [...garden.open],
});

const realFetch = globalThis.fetch;
let provider: FakeProvider;
let role: MemberRole | null;
let prefs: AiPrefs;
let chat: ConversationController;

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 600; i++) {
    if (condition()) return;
    await wait(5);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
const script = (...replies: ScriptedReply[]) => (provider.script = replies);
const pending = () => chat.getSnapshot().pending;
const messages = () => chat.getSnapshot().messages;
const last = () =>
  messages().at(-1) as Extract<ReturnType<typeof messages>[number], { role: "assistant" }>;
const toolResults = () =>
  provider.modelCalls
    .flatMap((r) =>
      (JSON.parse(r.body).messages as { role: string; content: string }[]).filter(
        (m) => m.role === "tool",
      ),
    )
    .map((m) => JSON.parse(m.content));

function makeChat() {
  return new ConversationController({
    loadRuntime: loadRuntimeFromDisk,
    getSetup: () => SETUP,
    getGardenId: () => "garden-1",
    getRole: () => role,
    getPrefs: () => prefs,
    loadNames: async () => new Map(),
    originUrl: () => `${APP_ORIGIN}/api/assistant/agent`,
    loadHandlers: async () => ASSISTANT_HANDLERS,
    tools: ASSISTANT_TOOLS,
  });
}

beforeEach(() => {
  vi.stubGlobal("location", new URL(APP_ORIGIN));
  provider = new FakeProvider(ASSISTANT_TOOLS);
  globalThis.fetch = provider.fetch as typeof fetch;
  role = "editor";
  // The card is not the "ask before every change" switch: it asks even when that is off.
  prefs = { askBeforeChange: false };
  garden = { version: 1, open: Array.from({ length: 4 }, (_, i) => task(i)), matchedPlants: 1 };
  saves = [];
  h.suggest.mockReset();
  h.accept.mockReset();
  h.garden.mockReset();
  h.garden.mockResolvedValue({ ok: true, data: {} });
  h.suggest.mockImplementation(async () => ({ ok: true, data: planNow() }));
  h.accept.mockImplementation(
    async (_g: string, sel: { planVersion: string; proposalIds: string[] }) => {
      saves.push({ planVersion: sel.planVersion, proposalIds: sel.proposalIds });
      if (sel.planVersion !== `v${garden.version}`) return { ok: false, error: "planStale" };
      garden.open = garden.open.filter((t) => !sel.proposalIds.includes(t.proposalId));
      garden.version++;
      return {
        ok: true,
        data: {
          created: sel.proposalIds.length,
          alreadyAdded: 0,
          createdTasks: sel.proposalIds.map((p) => ({ taskId: `task-${p}`, proposalId: p })),
        },
      };
    },
  );
  chat = makeChat();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.unstubAllGlobals();
});

describe("the review card is the confirmation (AC: save only ticked, no double confirm)", () => {
  it("shows the plan on its own card even with the switch off, and runs nothing until Add", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "Saved." });
    const sending = chat.send("plan my spring", { locale: "en" });
    await until(() => pending() !== null, "review card");
    const card = pending()!;
    expect(card.items).toEqual([]); // not the generic confirmation card
    expect(card.review).toMatchObject({ editable: true, rebuilt: false, checking: false });
    expect(card.review!.plan.tasks).toHaveLength(4);
    expect(h.accept).not.toHaveBeenCalled();
    expect(chat.getSnapshot().busy).toBe(true);
    chat.answer(card.id, false);
    await sending;
  });

  it("saves only the ticked ids, from the card, and tells the model how many without any ids", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "Saved 2 tasks." });
    const sending = chat.send("plan my spring", { locale: "en" });
    await until(() => pending() !== null, "review card");
    const ids = pending()!.review!.plan.tasks.map((t) => t.proposalId);
    await chat.answerReview(pending()!.id, [ids[3], ids[1]]);
    await sending;
    // one save, only the two ticked, in plan order
    expect(saves).toEqual([{ planVersion: "v1", proposalIds: [ids[1], ids[3]] }]);
    expect(pending()).toBeNull();
    // the final message carries the app-drawn list of what was saved
    expect(last().saved).toMatchObject({ created: 2, alreadyAdded: 0, notSaved: 0 });
    expect(last().saved!.rows.map((r) => r.title)).toEqual(["Task 0001", "Task 0003"]);
    const [result] = toolResults();
    expect(result).toMatchObject({ status: "succeeded", result: { ok: true, data: { saved: 2 } } });
    expect(JSON.stringify(result)).not.toMatch(/rule0001@/);
  });

  it("Don't add saves nothing: the model is told the user declined", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "Okay, nothing added." });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.answer(pending()!.id, false);
    await sending;
    expect(h.accept).not.toHaveBeenCalled();
    expect(last().saved).toBeUndefined();
    expect(toolResults()[0]).toMatchObject({ status: "cancelled" });
    // the step reads "declined", not "failed" or "running"
    expect(last().steps.find((x) => x.tool === "apply_care_plan")?.status).toBe("declined");
  });

  it("the generic Confirm path cannot approve a review card: only Add (answerReview) can", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const id = pending()!.id;
    chat.answer(id, true); // what a stray Confirm would do
    await wait(30);
    expect(pending()?.id).toBe(id);
    expect(h.accept).not.toHaveBeenCalled();
    chat.answer(id, false);
    await sending;
  });

  it("ids that are not on the card, or an empty selection, approve nothing", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const id = pending()!.id;
    await chat.answerReview(id, []);
    await chat.answerReview(id, ["rule9999@plant1@2027-03-01"]);
    await chat.answerReview("c-wrong", [pending()!.review!.plan.tasks[0].proposalId]);
    expect(pending()?.id).toBe(id);
    expect(h.accept).not.toHaveBeenCalled();
    chat.answer(id, false);
    await sending;
  });

  it("the model cannot choose the garden or the ids: its arguments are only a period and filters", async () => {
    script(
      {
        tool: "apply_care_plan",
        args: { from: "2027-03-01", to: "2027-03-31", taskTypes: ["pruning"] },
      },
      { text: "ok" },
    );
    const sending = chat.send("plan march", { locale: "en" });
    await until(() => pending() !== null, "card");
    // the card's plan was built for the app's garden with the model's period
    expect(h.suggest).toHaveBeenCalledWith("garden-1", "en", {
      from: "2027-03-01",
      to: "2027-03-31",
      taskTypes: ["pruning"],
    });
    expect(pending()!.review!.filters).toEqual({
      from: "2027-03-01",
      to: "2027-03-31",
      taskTypes: ["pruning"],
    });
    chat.answer(pending()!.id, false);
    await sending;
  });

  it("a model that sends task ids is refused by the schema: nothing runs, no card", async () => {
    script(
      { tool: "apply_care_plan", args: { proposalIds: ["rule0000@plant1@2027-03-01"] } },
      { text: "I could not do that." },
    );
    await chat.send("plan", { locale: "en" });
    expect(pending()).toBeNull();
    expect(h.accept).not.toHaveBeenCalled();
  });

  it("with no approved card the save refuses, even if the engine were to run it", async () => {
    // The handler is the last line: called with nothing approved it saves nothing.
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute({}, { gardenId: "garden-1" });
    expect(out).toEqual({ ok: false, error: "reviewRequired" });
    expect(h.accept).not.toHaveBeenCalled();
  });
});

describe("the garden changed after the preview (AC)", () => {
  it("rebuilds the plan, shows it again, keeps the ticks that still exist, and saves nothing", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "Saved." });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const first = pending()!;
    const ids = first.review!.plan.tasks.map((t) => t.proposalId);
    // someone changed the garden: task 3 was added elsewhere, so the plan version moved
    garden.version++;
    garden.open = garden.open.filter((t) => t.proposalId !== ids[3]);
    await chat.answerReview(first.id, [ids[0], ids[3]]);
    const again = pending()!;
    expect(again.id).not.toBe(first.id);
    expect(again.review).toMatchObject({ rebuilt: true, checking: false });
    expect(again.review!.plan.planVersion).toBe("v2");
    expect(again.review!.keep).toEqual([ids[0]]);
    expect(h.accept).not.toHaveBeenCalled();
    // pressing Add on the rebuilt card now saves
    await chat.answerReview(again.id, [ids[0]]);
    await sending;
    expect(saves).toEqual([{ planVersion: "v2", proposalIds: [ids[0]] }]);
  });

  it("a change in the instant between the check and the save is refused by the server: nothing saved", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "It did not work." });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const card = pending()!;
    // the check passes (same version), then the garden changes before the save runs
    h.suggest.mockImplementationOnce(async () => ({ ok: true, data: planNow() }));
    const answer = chat.answerReview(card.id, [card.review!.plan.tasks[0].proposalId]);
    await answer;
    garden.version++;
    await sending;
    expect(last().saved?.created ?? 0).toBe(0);
    expect(toolResults()[0].result).toMatchObject({ ok: false, error: "planStale", saved: false });
  });

  it("the check failing keeps the card open with the error; Decline still works", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const card = pending()!;
    h.suggest.mockResolvedValueOnce({ ok: false, error: "notFound" });
    await chat.answerReview(card.id, [card.review!.plan.tasks[0].proposalId]);
    expect(pending()!.review).toMatchObject({ checking: false, error: "notFound" });
    expect(h.accept).not.toHaveBeenCalled();
    chat.answer(card.id, false);
    await sending;
  });
});

describe("more than 100 tasks (AC)", () => {
  it("saves every ticked task, in chunks of at most 100, with a fresh version per chunk", async () => {
    garden.open = Array.from({ length: 230 }, (_, i) => task(i));
    script({ tool: "apply_care_plan", args: {} }, { text: "Saved." });
    const sending = chat.send("plan the whole year", { locale: "en" });
    await until(() => pending() !== null, "card");
    const ids = pending()!.review!.plan.tasks.map((t) => t.proposalId);
    expect(ids).toHaveLength(230);
    await chat.answerReview(pending()!.id, ids);
    await sending;
    expect(saves.map((s) => s.proposalIds.length)).toEqual([100, 100, 30]);
    expect(saves.map((s) => s.planVersion)).toEqual(["v1", "v2", "v3"]);
    expect(last().saved).toMatchObject({ created: 230, notSaved: 0 });
    expect(new Set(last().saved!.rows.map((r) => r.proposalId))).toEqual(new Set(ids));
    expect(toolResults()[0].result.data).toMatchObject({ saved: 230, omitted: 190 });
  });

  it("a failure after the first chunk keeps what was saved and says how many were not", async () => {
    garden.open = Array.from({ length: 150 }, (_, i) => task(i));
    script({ tool: "apply_care_plan", args: {} }, { text: "Partly saved." });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const ids = pending()!.review!.plan.tasks.map((t) => t.proposalId);
    const real = h.accept.getMockImplementation()!;
    h.accept.mockImplementationOnce(real);
    h.accept.mockImplementationOnce(async () => ({ ok: false, error: "generic" }));
    await chat.answerReview(pending()!.id, ids);
    await sending;
    expect(last().saved).toMatchObject({ created: 100, notSaved: 50 });
    expect(toolResults()[0].result).toMatchObject({
      ok: true,
      data: { saved: 100, notSaved: 50, stoppedBecause: "generic" },
    });
  });
});

describe("empty plans and viewers (AC)", () => {
  it("an empty plan for an editor is shown with its reason and a Close button only", async () => {
    garden = { version: 1, open: [], matchedPlants: 0 };
    script({ tool: "apply_care_plan", args: {} }, { text: "Nothing to add." });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    expect(pending()!.review!.plan).toMatchObject({ tasks: [], matchedPlants: 0 });
    // there is nothing to approve
    await chat.answerReview(pending()!.id, ["whatever"]);
    expect(h.accept).not.toHaveBeenCalled();
    chat.answer(pending()!.id, false);
    await sending;
  });

  it("a preview that finds nothing is drawn as an explanation under the reply, for the right reason", async () => {
    for (const [matched, reason] of [
      [0, "noPlants"],
      [2, "nothingToDo"],
    ] as const) {
      garden = { version: 1, open: [], matchedPlants: matched };
      chat = makeChat();
      script({ tool: "preview_care_plan", args: {} }, { text: "Nothing to propose." });
      await chat.send("plan", { locale: "en" });
      expect(pending()).toBeNull();
      expect(last().plans).toHaveLength(1);
      expect(last().plans![0].plan.matchedPlants).toBe(matched);
      expect(toolResults().at(-1)!.result.data.empty).toBe(reason);
    }
  });

  it("a viewer gets the plan as a read-only list and cannot reach the save tool", async () => {
    role = "viewer";
    script({ tool: "preview_care_plan", args: {} }, { text: "Here is the plan." });
    await chat.send("plan", { locale: "en" });
    const tools = (
      JSON.parse(provider.modelCalls[0].body).tools as { function: { name: string } }[]
    ).map((t) => t.function.name);
    expect(tools).toContain("website_preview_care_plan");
    expect(tools).not.toContain("website_apply_care_plan");
    expect(pending()).toBeNull();
    expect(last().plans![0].plan.tasks).toHaveLength(4);
    expect(h.accept).not.toHaveBeenCalled();
    expect(toolResults()[0].result.data.note).toMatch(/only view/);
  });

  it("an editor's preview with tasks adds no list: the review card comes with apply", async () => {
    script({ tool: "preview_care_plan", args: {} }, { text: "Shall I show it?" });
    await chat.send("plan", { locale: "en" });
    expect(last().plans).toBeUndefined();
    expect(toolResults()[0].result.data.note).toMatch(/call apply_care_plan/);
  });
});

describe("failures and stopping", () => {
  it("a plan that cannot be built shows no card and saves nothing; the step fails with the reason", async () => {
    h.suggest.mockResolvedValue({ ok: false, error: "planFiltersInvalid" });
    script({ tool: "apply_care_plan", args: {} }, { text: "That period is not valid." });
    await chat.send("plan", { locale: "en" });
    expect(pending()).toBeNull();
    expect(h.accept).not.toHaveBeenCalled();
    expect(toolResults()[0].result).toMatchObject({ ok: false, error: "planFiltersInvalid" });
  });

  it("Stop while the card is open declines it and saves nothing", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.stop();
    await sending;
    expect(pending()).toBeNull();
    expect(h.accept).not.toHaveBeenCalled();
  });

  it("closing the window with the card open counts as Don't add", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    chat.declinePending();
    await sending;
    expect(h.accept).not.toHaveBeenCalled();
  });

  it("two apply calls in one step: one card at a time, and one button never approves both", async () => {
    script(
      {
        tools: [
          { tool: "apply_care_plan", args: {} },
          { tool: "apply_care_plan", args: {} },
        ],
      },
      { text: "x" },
    );
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const card = pending()!;
    const ids = card.review!.plan.tasks.map((t) => t.proposalId);
    await chat.answerReview(card.id, [ids[0]]);
    // the second call asks on its own card: the first approval does not carry over
    await until(() => pending() !== null && pending()!.id !== card.id, "second card");
    expect(saves).toHaveLength(1);
    chat.answer(pending()!.id, false);
    await sending;
    expect(saves).toHaveLength(1);
    expect(saves[0].proposalIds).toEqual([ids[0]]);
  });
});

describe("guards in the confirm path (AI-20 QA)", () => {
  const session = () => (chat as unknown as { session: unknown }).session;
  const ask = (items: unknown[]) =>
    (
      chat as unknown as { askBeforeChange: (s: unknown, i: unknown[]) => Promise<boolean> }
    ).askBeforeChange(session(), items);
  const apply = { action: "website_apply_care_plan", arguments: {} };

  it("a role that no longer allows saving is not asked: no card, and the save is refused", async () => {
    // the role drops to viewer after the engine was built, while the turn is running
    h.garden.mockImplementation(async () => {
      role = "viewer";
      return { ok: true, data: {} };
    });
    script({ tool: "get_garden_state" }, { tool: "apply_care_plan", args: {} }, { text: "x" });
    await chat.send("plan", { locale: "en" });
    expect(pending()).toBeNull();
    expect(h.accept).not.toHaveBeenCalled();
    expect(h.suggest).not.toHaveBeenCalled(); // not even the plan was built for the card
    expect(toolResults().at(-1)!.result).toMatchObject({ ok: false, error: "viewOnly" });
  });

  it("a request that mixes the review with another action is refused outright", async () => {
    // Reached directly: the engine asks about one call at a time, so this guard is defence in depth.
    let verdict: boolean | null = null;
    h.garden.mockImplementation(async () => {
      verdict = await ask([apply, { action: "website_reschedule_task", arguments: {} }]);
      return { ok: true, data: {} };
    });
    script({ tool: "get_garden_state" }, { text: "x" });
    await chat.send("plan", { locale: "en" });
    expect(verdict).toBe(false);
    expect(pending()).toBeNull();
    expect(h.suggest).not.toHaveBeenCalled();
  });

  it("an approval is spent by the save: a later call in the same turn has none", async () => {
    script({ tool: "apply_care_plan", args: {} }, { text: "x" });
    const sending = chat.send("plan", { locale: "en" });
    await until(() => pending() !== null, "card");
    const ids = pending()!.review!.plan.tasks.map((t) => t.proposalId);
    await chat.answerReview(pending()!.id, [ids[0]]);
    await sending;
    const run = (chat as unknown as { run: unknown }).run;
    expect(run).toBeNull();
    // The handler called without an approval saves nothing, whatever ran before.
    const out = await ASSISTANT_HANDLERS.apply_care_plan.execute({}, { gardenId: "garden-1" });
    expect(out).toEqual({ ok: false, error: "reviewRequired" });
    expect(saves).toHaveLength(1);
  });
});
