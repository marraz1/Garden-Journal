// @vitest-environment jsdom
// next-intl types require `children` in the provider props.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { MemberRole } from "@/db/schema";
import type { SuggestionFacts } from "@/lib/assistant/suggestions";
import { AssistantWelcome } from "./assistant-welcome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const action = vi.fn();
vi.mock("@/actions/assistant-suggestions", () => ({
  getAssistantSuggestionFacts: (id: string) => action(id),
}));

const FACTS: SuggestionFacts = {
  gardenName: "Orchard",
  overdueTasks: 1,
  plants: [{ name: "Obelis", nameEn: "Apple tree" }],
  plantCount: 1,
};

let container: HTMLDivElement;
let root: Root;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const buttons = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[data-testid="assistant-suggestions"] button'),
];

function show(props: {
  gardenId?: string | null;
  role?: MemberRole | null;
  empty?: boolean;
  onPick?: (q: string) => void;
  locale?: "en" | "lt";
}) {
  const locale = props.locale ?? "en";
  const el: ReactNode = createElement(NextIntlClientProvider, {
    locale,
    messages: locale === "en" ? en : lt,
    children: createElement(AssistantWelcome, {
      gardenId: props.gardenId === undefined ? "g1" : props.gardenId,
      role: props.role === undefined ? "owner" : props.role,
      empty: props.empty ?? true,
      busy: false,
      onPick: props.onPick ?? (() => {}),
    }),
  });
  act(() => root.render(el));
}

beforeEach(() => {
  action.mockReset();
  action.mockResolvedValue({ ok: true, data: FACTS });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("AssistantWelcome", () => {
  it("shows a skeleton, then a greeting with the garden name and up to four suggestions", async () => {
    show({});
    expect(q("assistant-welcome-loading")).not.toBeNull();
    await settle();
    expect(q("assistant-welcome-loading")).toBeNull();
    expect(q("assistant-greeting")!.textContent).toContain("“Orchard”");
    const texts = buttons().map((b) => b.textContent);
    expect(texts.length).toBeLessThanOrEqual(4);
    expect(texts[0]).toBe("Which tasks are overdue?");
    expect(texts).toContain("What does the plant “Apple tree” need and when?");
    expect(buttons().every((b) => b.className.includes("min-h-11"))).toBe(true);
  });

  it("uses Lithuanian copy and the plant name as given", async () => {
    show({ locale: "lt" });
    await settle();
    expect(q("assistant-greeting")!.textContent).toContain("„Orchard“");
    expect(buttons().map((b) => b.textContent)).toContain("Ko reikia: „Obelis“ ir kada?");
  });

  it("sends the suggestion text when pressed", async () => {
    const onPick = vi.fn();
    show({ onPick });
    await settle();
    act(() => buttons()[0].click());
    expect(onPick).toHaveBeenCalledWith("Which tasks are overdue?");
  });

  it("drops the suggestions once the conversation has a message, keeping the greeting", async () => {
    show({});
    await settle();
    show({ empty: false });
    await settle();
    expect(q("assistant-suggestions")).toBeNull();
    expect(q("assistant-greeting")).not.toBeNull();
  });

  it("keeps the greeting with the garden name for the whole conversation", async () => {
    show({});
    await settle();
    show({ empty: false });
    await settle();
    expect(q("assistant-greeting")!.textContent).toContain("“Orchard”");
    expect(q("assistant-greeting")!.textContent).not.toBe(en.assistant.welcome);
  });

  it("starts a new chat from a skeleton, not the previous chat's suggestions", async () => {
    show({});
    await settle();
    show({ empty: false });
    await settle();
    let release!: () => void;
    action.mockImplementation(
      () =>
        new Promise((r) => (release = () => r({ ok: true, data: { ...FACTS, overdueTasks: 0 } }))),
    );
    show({ empty: true });
    expect(q("assistant-welcome-loading")).not.toBeNull();
    expect(buttons()).toHaveLength(0);
    await settle();
    act(() => release());
    await settle();
    expect(q("assistant-welcome-loading")).toBeNull();
    expect(buttons().map((b) => b.textContent)).not.toContain("Which tasks are overdue?");
  });

  it("wraps a long unbroken garden name in the greeting", async () => {
    action.mockResolvedValue({ ok: true, data: { ...FACTS, gardenName: "x".repeat(80) } });
    show({});
    await settle();
    expect(q("assistant-greeting")!.className).toContain("[overflow-wrap:anywhere]");
    expect(q("assistant-greeting")!.textContent).toContain("x".repeat(80));
  });

  it("hides write suggestions from a viewer", async () => {
    show({ role: "viewer" });
    await settle();
    const texts = buttons().map((b) => b.textContent);
    expect(texts).not.toContain("Plan this season's work for my plants");
    expect(texts).not.toContain("Add a new plant to my garden");
    expect(q("assistant-greeting")!.textContent).toContain("answer questions");
  });

  it("recomputes when the garden changes and ignores the old garden's answer", async () => {
    action.mockImplementation(async (id: string) => ({
      ok: true,
      data: id === "g2" ? { ...FACTS, gardenName: "Allotment", overdueTasks: 0 } : FACTS,
    }));
    show({ gardenId: "g1" });
    await settle();
    show({ gardenId: "g2" });
    expect(q("assistant-welcome-loading")).not.toBeNull();
    await settle();
    expect(q("assistant-greeting")!.textContent).toContain("“Allotment”");
    expect(buttons().map((b) => b.textContent)).not.toContain("Which tasks are overdue?");
    expect(action).toHaveBeenCalledWith("g2");
  });

  it("falls back to the generic welcome and generic questions when the facts fail", async () => {
    action.mockResolvedValue({ ok: false, error: "generic" });
    show({});
    await settle();
    expect(q("assistant-greeting")!.textContent).toBe(en.assistant.welcome);
    expect(buttons().length).toBeGreaterThan(0);
    expect(buttons().map((b) => b.textContent)).not.toContain("Which tasks are overdue?");
    action.mockRejectedValue(new Error("boom"));
    show({ gardenId: "g3" });
    await settle();
    expect(buttons().length).toBeGreaterThan(0);
  });

  it("asks for nothing and offers nothing without an active garden", async () => {
    show({ gardenId: null });
    await settle();
    expect(action).not.toHaveBeenCalled();
    expect(q("assistant-suggestions")).toBeNull();
    expect(q("assistant-greeting")).not.toBeNull();
  });
});
