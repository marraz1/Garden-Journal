// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
import { ConversationController, type RuntimeModules } from "@/lib/assistant/conversation";
import type { AssistantToolHandler } from "@/lib/assistant/handlers";
import { ASSISTANT_TOOLS } from "@/lib/assistant/tools";
import { FAKE_KEY, FakeProvider, PROVIDER_ROUTER } from "@/lib/assistant/testing/fake-provider";
import type { SuggestionFacts } from "@/lib/assistant/suggestions";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const action = vi.fn();
vi.mock("@/actions/assistant-suggestions", () => ({
  getAssistantSuggestionFacts: (id: string) => action(id),
}));

async function loadRuntimeFromDisk(): Promise<RuntimeModules> {
  const [engine, trace] = await Promise.all([
    import("../../../public/agent/runtime/engine.js"),
    import("../../../public/agent/runtime/trace.js"),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus } as unknown as RuntimeModules;
}

// Radix Switch (settings) measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let container: HTMLDivElement;
let root: Root;
let provider: FakeProvider;
let gardenState: AssistantToolHandler;
const realFetch = globalThis.fetch;

function mockViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("768") ? desktop : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

/** Puts a controller with scripted dependencies where the window finds it (the provider's ref). */
function SeedChat() {
  const { getChat, getGardenId } = useAssistant();
  // Created before the window mounts, so the window finds this one.
  useState(() =>
    getChat(
      () =>
        new ConversationController({
          loadRuntime: loadRuntimeFromDisk,
          getGardenId,
          originUrl: () => `${location.origin}/api/assistant/agent`,
          loadHandlers: async () => ({ get_garden_state: gardenState }),
          tools: ASSISTANT_TOOLS.filter((t) => t.name === "get_garden_state"),
        }),
    ),
  );
  return null;
}

const FACTS: SuggestionFacts = {
  gardenName: "Orchard",
  overdueTasks: 1,
  plants: [{ name: "Obelis", nameEn: "Apple tree" }],
  plantCount: 1,
};

function App({ gardenId, role }: { gardenId: string; role: "owner" | "viewer" }): ReactNode {
  return createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(AssistantProvider, {
      gardenId,
      role,
      children: createElement(
        Fragment,
        null,
        createElement(SeedChat),
        createElement(ChatButton, { hasActiveGarden: true }),
        createElement(AssistantWindowHost),
      ),
    }),
  });
}
const render = (gardenId = "g1", role: "owner" | "viewer" = "owner") =>
  act(() => root.render(createElement(App, { gardenId, role })));
const win = () => document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
const q = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const settle = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await settle(10);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
const chips = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[data-testid="assistant-suggestions"] button'),
];
async function openWindow() {
  act(() => q("assistant-button")!.click());
  await until(() => !!win() && !!q("assistant-greeting"), "window");
}

beforeEach(() => {
  mockViewport(true);
  action.mockReset();
  action.mockImplementation(async (id: string) => ({
    ok: true,
    data: id === "g2" ? { ...FACTS, gardenName: "Allotment", overdueTasks: 0 } : FACTS,
  }));
  localStorage.setItem(
    SETUP_STORAGE_KEY,
    JSON.stringify({
      providerId: "custom",
      providerName: "provider.test",
      router: PROVIDER_ROUTER,
      model: "fake-model",
      key: FAKE_KEY,
    }),
  );
  provider = new FakeProvider(
    ASSISTANT_TOOLS.filter((t) => t.name === "get_garden_state"),
    location.origin,
  );
  provider.script = [{ text: "Answer" }];
  globalThis.fetch = provider.fetch as typeof fetch;
  gardenState = {
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: vi.fn(async () => ({ ok: true as const, data: {} })),
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  localStorage.clear();
  act(() => root.unmount());
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("suggested questions in the window (AI-11)", () => {
  it("greets with the garden name; pressing a suggestion sends it and they disappear", async () => {
    render();
    await openWindow();
    await until(() => chips().length > 0, "suggestions");
    expect(q("assistant-greeting")!.textContent).toContain("Orchard");
    act(() => chips()[0].click());
    await until(
      () => document.querySelectorAll('[data-testid="user-message"]').length === 1,
      "sent",
    );
    expect(document.querySelector('[data-testid="user-message"]')!.textContent).toContain(
      "Which tasks are overdue?",
    );
    expect(q("assistant-suggestions")).toBeNull();
    await until(
      () => document.querySelectorAll('[data-testid="assistant-message"]').length === 1,
      "answer",
    );
    expect(q("assistant-suggestions")).toBeNull();
  });

  it("comes back with New chat, and is recomputed for another garden", async () => {
    render("g1");
    await openWindow();
    await until(() => chips().length > 0, "suggestions");
    act(() => chips()[0].click());
    await until(() => q("assistant-suggestions") === null, "gone");
    act(() => q("assistant-new-chat")!.click());
    await until(() => chips().length > 0, "back after new chat");
    render("g2");
    await until(
      () => q("assistant-greeting")?.textContent?.includes("Allotment") === true,
      "other garden",
    );
    expect(chips().map((c) => c.textContent)).not.toContain("Which tasks are overdue?");
  }, 20_000);

  it("offers a viewer no question that changes the garden", async () => {
    render("g1", "viewer");
    await openWindow();
    await until(() => chips().length > 0, "suggestions");
    expect(chips().map((c) => c.textContent)).not.toContain(
      "Plan this season's work for my plants",
    );
  });

  it("shows the setup screen, and asks for nothing, when not connected", async () => {
    localStorage.clear();
    render();
    act(() => q("assistant-button")!.click());
    await until(() => !!win(), "window");
    await settle();
    expect(q("assistant-suggestions")).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});
