// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";
import type { PlanReview, SavedPlan } from "@/lib/assistant/care-review";
import { takeNewTasks } from "@/lib/new-task-highlight";
import type { ChatSnapshot } from "@/lib/assistant/conversation";
import { ConversationLog } from "./assistant-conversation";
import { LIST_PAGE } from "@/lib/assistant/care-review";
import { CarePlanReviewCard, PlanList, SavedPlanBlock } from "./care-plan-review";

/** AI-20: the review card, the read-only list and the saved block, in both languages. */

// Counts how often a row is drawn: a row calls formatCareDate once per render.
const fmt = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/care/format", async (orig) => {
  const real = await orig<typeof import("@/lib/care/format")>();
  return {
    ...real,
    formatCareDate: (...a: Parameters<typeof real.formatCareDate>) => {
      fmt.calls++;
      return real.formatCareDate(...a);
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sessionStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function show(node: ReturnType<typeof createElement>, locale: "en" | "lt" = "en") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        timeZone: "Europe/Vilnius",
        children: node,
      }),
    );
  });
}

function task(i: number, extra: Partial<SuggestedTask> = {}): SuggestedTask {
  const id = String(i).padStart(3, "0");
  return {
    proposalId: `rule${id}@plant1@2027-03-01`,
    plantId: "plant1",
    plantLabel: "Apple tree",
    type: "pruning",
    title: `Prune the tree ${id}`,
    dueDate: "2027-03-01",
    windowEnd: "2027-03-31",
    recurrence: null,
    recurrenceEndsAt: null,
    notice: null,
    source: { title: "LAMMC", url: "https://example.org/lammc" },
    ...extra,
  };
}
const plan = (n: number, matchedPlants = 1): CarePlanSuggestion => ({
  planVersion: "v1",
  today: "2027-01-15",
  matchedPlants,
  tasks: Array.from({ length: n }, (_, i) => task(i)),
});
const review = (p: CarePlanSuggestion, extra: Partial<PlanReview> = {}): PlanReview => ({
  plan: p,
  filters: undefined,
  editable: true,
  rebuilt: false,
  keep: null,
  checking: false,
  error: null,
  ...extra,
});

const q = (sel: string) => container.querySelector<HTMLElement>(sel);
const qa = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const add = () => q('[data-testid="plan-add"]') as HTMLButtonElement;
const boxes = () => qa('button[role="checkbox"]');
const click = (el: Element) => act(() => (el as HTMLElement).click());

function card(
  p: CarePlanSuggestion,
  extra: Partial<PlanReview> = {},
  locale: "en" | "lt" = "en",
  handlers: { onAdd?: (ids: string[]) => void; onDecline?: () => void } = {},
) {
  show(
    createElement(CarePlanReviewCard, {
      id: "c1",
      review: review(p, extra),
      onAdd: handlers.onAdd ?? (() => {}),
      onDecline: handlers.onDecline ?? (() => {}),
    }),
    locale,
  );
}

describe("the review card", () => {
  it("lists every row with date, task, plant and a source link, all ticked", () => {
    card(plan(3));
    const rows = qa('[data-testid="plan-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Prune the tree 000");
    expect(rows[0].textContent).toContain("Mar 1");
    expect(rows[0].textContent).toContain("Apple tree");
    const link = rows[0].querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.org/lammc");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.textContent).toContain("Source: LAMMC");
    expect(boxes()).toHaveLength(3);
    expect(boxes().every((b) => b.getAttribute("aria-checked") === "true")).toBe(true);
  });

  it("a source that is not an https address is shown as text, never as a link", () => {
    const p = plan(1);
    p.tasks[0] = task(0, { source: { title: "Bad", url: "javascript:alert(1)" } });
    card(p);
    expect(q('[data-testid="plan-row"] a')).toBeNull();
    expect(q('[data-testid="plan-row"]')!.textContent).toContain("Source: Bad");
  });

  it("the button names the exact ticked count and follows each tick", () => {
    card(plan(4));
    expect(add().textContent).toBe("Add 4 tasks");
    click(boxes()[0]);
    expect(add().textContent).toBe("Add 3 tasks");
    click(boxes()[1]);
    click(boxes()[2]);
    expect(add().textContent).toBe("Add 1 task");
    click(boxes()[0]);
    expect(add().textContent).toBe("Add 2 tasks");
  });

  it("is disabled with nothing ticked, and says so", () => {
    card(plan(2));
    click(boxes()[0]);
    click(boxes()[1]);
    expect(add().disabled).toBe(true);
    expect(container.textContent).toContain("Tick at least one task");
    expect(add().textContent).toBe("Add 0 tasks");
  });

  it("Add passes exactly the ticked ids, in plan order, and Don't add passes none", () => {
    const onAdd = vi.fn();
    const onDecline = vi.fn();
    card(plan(4), {}, "en", { onAdd, onDecline });
    click(boxes()[1]);
    click(boxes()[3]);
    click(add());
    expect(onAdd).toHaveBeenCalledWith(["rule000@plant1@2027-03-01", "rule002@plant1@2027-03-01"]);
    click(q('[data-testid="plan-decline"]')!);
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("Don't add alone never calls onAdd", () => {
    const onAdd = vi.fn();
    card(plan(2), {}, "en", { onAdd });
    expect(q('[data-testid="plan-decline"]')!.textContent).toBe("Don't add");
    click(q('[data-testid="plan-decline"]')!);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("a spraying row shows the label notice", () => {
    const p = plan(2);
    p.tasks[1] = task(1, { type: "spraying", notice: "Follow the product label and its dose." });
    card(p);
    const notices = qa('[data-testid="plan-notice"]');
    expect(notices).toHaveLength(1);
    expect(notices[0].textContent).toBe("Follow the product label and its dose.");
    expect(qa('[data-testid="plan-row"]')[1].contains(notices[0])).toBe(true);
  });

  it("after a rebuild it says nothing was saved and keeps only the earlier ticks that still exist", () => {
    const p = plan(3);
    card(p, { rebuilt: true, keep: [p.tasks[1].proposalId] });
    expect(q('[data-testid="plan-rebuilt"]')!.textContent).toContain("Nothing was saved");
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(add().textContent).toBe("Add 1 task");
  });

  it("while checking the button is off and says so; an error is announced", () => {
    card(plan(2), { checking: true });
    expect(add().disabled).toBe(true);
    expect(add().textContent).toBe("Checking…");
    card(plan(2), { error: "generic" });
    expect(q('[data-testid="plan-error"]')!.getAttribute("role")).toBe("alert");
  });

  it("an empty plan is explained, for either reason, with no add button", () => {
    card(plan(0, 0));
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("noPlants");
    expect(q('[data-testid="plan-empty"]')!.textContent).toMatch(
      /none of your plants has care rules/i,
    );
    expect(add()).toBeNull();
    expect(q('[data-testid="plan-decline"]')!.textContent).toBe("Close");
    card(plan(0, 3));
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("nothingToDo");
    expect(q('[data-testid="plan-empty"]')!.textContent).toMatch(/nothing to do in that period/i);
  });

  it("buttons and checkboxes are 44px targets", () => {
    card(plan(2));
    expect(q('[data-testid="plan-add"]')!.className).toContain("min-h-11");
    expect(q('[data-testid="plan-decline"]')!.className).toContain("min-h-11");
    expect(q("label")!.className).toContain("min-h-11");
  });

  it("long task names wrap instead of widening the card", () => {
    const p = plan(1);
    p.tasks[0] = task(0, { title: "W".repeat(300) });
    card(p);
    expect(q('[data-testid="plan-row"] span.font-medium')!.className).toContain(
      "[overflow-wrap:anywhere]",
    );
  });

  it("task text is shown as text, never as markup", () => {
    const p = plan(1);
    p.tasks[0] = task(0, { title: '<img src=x onerror="boom()">' });
    card(p);
    expect(container.querySelector("img")).toBeNull();
    expect(q('[data-testid="plan-row"]')!.textContent).toContain("<img");
  });
});

describe("the button in Lithuanian uses the right plural form", () => {
  const cases: [number, string][] = [
    [1, "Pridėti 1 darbą"],
    [2, "Pridėti 2 darbus"],
    [5, "Pridėti 5 darbus"],
    [9, "Pridėti 9 darbus"],
    [10, "Pridėti 10 darbų"],
    [11, "Pridėti 11 darbų"],
    [12, "Pridėti 12 darbų"],
    [19, "Pridėti 19 darbų"],
    [20, "Pridėti 20 darbų"],
    [21, "Pridėti 21 darbą"],
    [22, "Pridėti 22 darbus"],
    [30, "Pridėti 30 darbų"],
    [31, "Pridėti 31 darbą"],
    [101, "Pridėti 101 darbą"],
    [111, "Pridėti 111 darbų"],
  ];
  for (const [n, text] of cases) {
    it(`${n} ticked: ${text}`, () => {
      card(plan(n), {}, "lt");
      expect(add().textContent).toBe(text);
    });
  }

  it("the card, its notices and Don't add are in Lithuanian", () => {
    card(plan(2), { rebuilt: true }, "lt");
    expect(q('[data-testid="plan-decline"]')!.textContent).toBe("Nepridėti");
    expect(q('[data-testid="plan-rebuilt"]')!.textContent).toContain("Nieko neįrašyta");
    expect(container.textContent).toContain("Siūlomi 2 darbai");
  });
});

describe("a viewer sees the plan without checkboxes or an add button", () => {
  it("PlanList has rows, sources and the notice, and no controls", () => {
    const p = plan(2);
    p.tasks[1] = task(1, { notice: "Follow the product label." });
    show(createElement(PlanList, { plan: p }));
    expect(qa('[data-testid="plan-row"]')).toHaveLength(2);
    expect(boxes()).toHaveLength(0);
    expect(qa('input[type="checkbox"]')).toHaveLength(0);
    expect(add()).toBeNull();
    expect(q('[data-testid="plan-decline"]')).toBeNull();
    expect(qa("button")).toHaveLength(0);
    expect(q('[data-testid="plan-notice"]')!.textContent).toContain("product label");
    expect(container.textContent).toContain("only view this garden");
    expect(q('[data-testid="plan-row"] a')!.getAttribute("href")).toBe("https://example.org/lammc");
  });

  it("an empty plan is explained there too", () => {
    show(createElement(PlanList, { plan: plan(0, 0) }));
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("noPlants");
  });
});

describe("what was saved", () => {
  const saved: SavedPlan = {
    created: 2,
    alreadyAdded: 1,
    notSaved: 0,
    rows: [
      {
        taskId: "t1",
        proposalId: "p1",
        title: "Prune apple",
        dueDate: "2027-03-01",
        plantLabel: "Apple tree",
      },
      {
        taskId: "t2",
        proposalId: "p2",
        title: "Feed pear",
        dueDate: "2027-03-20",
        plantLabel: "Pear",
      },
    ],
  };

  it("lists the saved tasks and links to the task list in the app language", () => {
    show(createElement(SavedPlanBlock, { saved }), "en");
    expect(q("h3")!.textContent).toBe("Saved 2 tasks");
    expect(container.textContent).toContain("Prune apple");
    expect(container.textContent).toContain("1 task was already in your list.");
    expect(q('[data-testid="plan-saved-link"]')!.getAttribute("href")).toBe("/en/tasks");
    show(createElement(SavedPlanBlock, { saved }), "lt");
    expect(q("h3")!.textContent).toBe("Įrašiau 2 darbus");
    expect(q('[data-testid="plan-saved-link"]')!.getAttribute("href")).toBe("/tasks");
    expect(q('[data-testid="plan-saved-link"]')!.textContent).toBe("Rodyti darbuose");
  });

  it("following the link hands the new task ids to the task list, once", () => {
    const onOpenTasks = vi.fn();
    show(createElement(SavedPlanBlock, { saved, onOpenTasks }));
    const link = q('[data-testid="plan-saved-link"]') as HTMLAnchorElement;
    link.addEventListener("click", (e) => e.preventDefault());
    click(link);
    expect(onOpenTasks).toHaveBeenCalled();
    expect(takeNewTasks()).toEqual(new Set(["t1", "t2"]));
    expect(takeNewTasks()).toEqual(new Set());
  });

  it("tasks that could not be saved are announced", () => {
    show(createElement(SavedPlanBlock, { saved: { ...saved, notSaved: 3 } }));
    expect(q("[role=alert]")!.textContent).toContain("Not saved: 3 tasks");
  });

  it("nothing new saved has no empty list and no link", () => {
    show(
      createElement(SavedPlanBlock, {
        saved: { created: 0, alreadyAdded: 2, notSaved: 0, rows: [] },
      }),
    );
    expect(q("h3")!.textContent).toBe("Nothing new was saved.");
    expect(q('[data-testid="plan-saved-link"]')).toBeNull();
  });
});

describe("in the conversation", () => {
  const snapshotWith = (extra: Partial<ChatSnapshot>): ChatSnapshot => ({
    messages: [],
    busy: false,
    steps: [],
    pending: null,
    ...extra,
  });

  it("a review card is drawn instead of the generic card, and Add reports the ticked ids", () => {
    const onReview = vi.fn();
    const onAnswer = vi.fn();
    const p = plan(3);
    show(
      createElement(ConversationLog, {
        snapshot: snapshotWith({
          busy: true,
          pending: {
            id: "c7",
            items: [],
            forced: null,
            needsExpand: false,
            reviewable: true,
            review: review(p),
          },
        }),
        onAnswer,
        onReview,
      }),
    );
    expect(q('[data-testid="plan-review"]')).not.toBeNull();
    expect(q('[data-testid="assistant-confirmation"]')).toBeNull();
    expect(q('[data-testid="assistant-confirm"]')).toBeNull();
    click(boxes()[0]);
    click(add());
    expect(onReview).toHaveBeenCalledWith("c7", [p.tasks[1].proposalId, p.tasks[2].proposalId]);
    expect(onAnswer).not.toHaveBeenCalled();
    click(q('[data-testid="plan-decline"]')!);
    expect(onAnswer).toHaveBeenCalledWith("c7", false);
  });

  it("an assistant message carries the read-only plan and the saved list the app drew", () => {
    show(
      createElement(ConversationLog, {
        snapshot: snapshotWith({
          messages: [
            {
              id: "a1",
              role: "assistant",
              kind: "text",
              text: "Done.",
              steps: [],
              plans: [{ plan: plan(2), filters: undefined }],
              saved: {
                created: 1,
                alreadyAdded: 0,
                notSaved: 0,
                rows: [
                  {
                    taskId: "t1",
                    proposalId: "p1",
                    title: "Prune apple",
                    dueDate: "2027-03-01",
                    plantLabel: "Apple tree",
                  },
                ],
              },
            },
          ],
        }),
      }),
    );
    expect(q('[data-testid="plan-view"]')).not.toBeNull();
    expect(q('[data-testid="plan-saved"]')).not.toBeNull();
    expect(boxes()).toHaveLength(0);
  });
});

describe("a huge plan stays usable (AI-20 QA)", () => {
  it("draws a bounded number of rows, counts and saves all of them", () => {
    const onAdd = vi.fn();
    card(plan(6000), {}, "en", { onAdd });
    expect(qa('[data-testid="plan-row"]')).toHaveLength(LIST_PAGE);
    expect(add().textContent).toBe("Add 6,000 tasks");
    expect(q('[data-testid="plan-showing"]')!.textContent).toContain("Showing 50 of 6000");
    click(add());
    expect(onAdd.mock.calls[0][0]).toHaveLength(6000);
    expect(new Set(onAdd.mock.calls[0][0]).size).toBe(6000);
  });

  it("Show more adds a page at a time and keeps a 44px target; the tick state of hidden rows is kept", () => {
    card(plan(300));
    expect(q('[data-testid="plan-more"]')!.className).toContain("min-h-11");
    click(boxes()[0]);
    expect(add().textContent).toBe("Add 299 tasks");
    click(q('[data-testid="plan-more"]')!);
    expect(qa('[data-testid="plan-row"]')).toHaveLength(LIST_PAGE + LIST_PAGE * 2);
    expect(boxes()[0].getAttribute("aria-checked")).toBe("false");
    expect(boxes()[LIST_PAGE].getAttribute("aria-checked")).toBe("true");
    click(q('[data-testid="plan-more"]')!);
    click(q('[data-testid="plan-more"]')!);
    expect(qa('[data-testid="plan-row"]')).toHaveLength(300);
    expect(q('[data-testid="plan-more"]')).toBeNull();
    expect(add().textContent).toBe("Add 299 tasks");
  });

  it("a tick re-draws only its own row, not every row", () => {
    card(plan(300));
    click(q('[data-testid="plan-more"]')!);
    click(q('[data-testid="plan-more"]')!);
    const rows = qa('[data-testid="plan-row"]').length;
    expect(rows).toBeGreaterThan(200);
    fmt.calls = 0;
    click(boxes()[5]);
    expect(add().textContent).toBe("Add 299 tasks");
    expect(fmt.calls).toBeLessThanOrEqual(2);
    expect(fmt.calls).toBeLessThan(rows / 10);
  });

  it("the read-only list is paged too", () => {
    show(createElement(PlanList, { plan: plan(500) }));
    expect(qa('[data-testid="plan-row"]')).toHaveLength(LIST_PAGE);
    expect(q('[data-testid="plan-showing"]')!.textContent).toBe("Showing 50 of 500 tasks.");
    expect(boxes()).toHaveLength(0);
  });

  it("a plan that fits one page has no Show more", () => {
    card(plan(LIST_PAGE));
    expect(q('[data-testid="plan-more"]')).toBeNull();
  });
});

describe("empty reason for a filter, and years (AI-20 QA)", () => {
  it("a plant or task type filter that matches nothing says so", () => {
    show(createElement(PlanList, { plan: plan(0, 3), filters: { taskTypes: ["pruning"] } }));
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("filtered");
    expect(q('[data-testid="plan-empty"]')!.textContent).toMatch(
      /Nothing matches the plants or task types/,
    );
    show(createElement(PlanList, { plan: plan(0, 3), filters: { taskTypes: ["pruning"] } }), "lt");
    expect(q('[data-testid="plan-empty"]')!.textContent).toMatch(/Nieko nerasta pagal nurodytus/);
    show(createElement(PlanList, { plan: plan(0, 3) }));
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("nothingToDo");
  });

  it("the review card explains it too", () => {
    card(plan(0, 3), { filters: { plantIds: ["p9"] } });
    expect(q('[data-testid="plan-empty"]')!.dataset.reason).toBe("filtered");
  });

  it("dates carry the year when the plan spans years, and not otherwise", () => {
    const p = plan(2);
    p.tasks[1] = task(1, { dueDate: "2028-03-01" });
    card(p);
    const rows = qa('[data-testid="plan-row"]');
    expect(rows[0].textContent).toContain("2027");
    expect(rows[1].textContent).toContain("2028");
    card(plan(2));
    expect(qa('[data-testid="plan-row"]')[0].textContent).not.toContain("2027");
  });

  it("a plan for next year shows the year even when all of it is in one year", () => {
    const p = plan(1);
    p.tasks[0] = task(0, { dueDate: "2028-03-01" });
    card(p);
    expect(qa('[data-testid="plan-row"]')[0].textContent).toContain("2028");
  });

  it("the saved list shows the year for dates outside the garden's year", () => {
    show(
      createElement(SavedPlanBlock, {
        saved: {
          today: "2027-01-15",
          created: 1,
          alreadyAdded: 0,
          notSaved: 0,
          rows: [
            {
              taskId: "t1",
              proposalId: "p1",
              title: "Prune",
              dueDate: "2028-03-01",
              plantLabel: "Apple",
            },
          ],
        },
      }),
    );
    expect(q('[data-testid="plan-saved"] li')!.textContent).toContain("2028");
  });
});
