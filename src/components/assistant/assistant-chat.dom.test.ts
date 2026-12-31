// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { ASSISTANT_DOCK_STORAGE_KEY } from "@/lib/assistant-dock";
import { saveSetup, SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
import { ConversationController, type RuntimeModules } from "@/lib/assistant/conversation";
import type { AssistantToolHandler } from "@/lib/assistant/handlers";
import { ASSISTANT_TOOLS } from "@/lib/assistant/tools";
import {
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type ScriptedReply,
} from "@/lib/assistant/testing/fake-provider";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function App({
  gardenId = "garden-1",
  messages = en,
  locale = "en",
}: {
  gardenId?: string | null;
  messages?: typeof en;
  locale?: string;
}): ReactNode {
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(AssistantProvider, {
      gardenId,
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

function render(props: Parameters<typeof App>[0] = {}) {
  act(() => root.render(createElement(App, props)));
}

const win = () => document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
const q = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const input = () => q<HTMLTextAreaElement>("assistant-input")!;
const settle = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await settle(10);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

async function openWindow() {
  act(() => q("assistant-button")!.click());
  await until(() => !!win() && !!input(), "window");
}

function type(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    );
  });

const sendButton = () => q<HTMLButtonElement>("assistant-send");
const stopButton = () => q<HTMLButtonElement>("assistant-stop");
const userMessages = () => [...document.querySelectorAll('[data-testid="user-message"]')];
const assistantMessages = () => [...document.querySelectorAll('[data-testid="assistant-message"]')];
const script = (...replies: ScriptedReply[]) => (provider.script = replies);

beforeEach(() => {
  mockViewport(true);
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
  globalThis.fetch = provider.fetch as typeof fetch;
  gardenState = {
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: vi.fn(async () => ({ ok: true as const, data: { garden: { name: "Orchard" } } })),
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

describe("sending", () => {
  it("shows the message at once, clears the box, then shows the answer", async () => {
    script({ text: "Hello from the model" });
    render();
    await openWindow();
    type("Hi there");
    expect(sendButton()!.disabled).toBe(false);
    act(() => sendButton()!.click());
    // Same render pass, before any network answer: message in, box empty, Stop shown.
    expect(userMessages().map((m) => m.textContent)).toEqual(["You:Hi there"]);
    expect(input().value).toBe("");
    expect(stopButton()).not.toBeNull();
    await until(() => assistantMessages().length === 1, "answer");
    expect(assistantMessages()[0].textContent).toContain("Hello from the model");
    expect(sendButton()).not.toBeNull();
  });

  it("cannot send an empty message: the button is disabled and Enter does nothing", async () => {
    render();
    await openWindow();
    expect(sendButton()!.disabled).toBe(true);
    press("Enter");
    type("   \n ");
    expect(sendButton()!.disabled).toBe(true);
    press("Enter");
    await settle();
    expect(userMessages()).toHaveLength(0);
    expect(provider.requests).toHaveLength(0);
  });

  it("Enter sends and Shift+Enter keeps writing; both buttons are 44px targets", async () => {
    script({ text: "ok" });
    render();
    await openWindow();
    type("line one");
    press("Enter", { shiftKey: true });
    expect(userMessages()).toHaveLength(0);
    press("Enter");
    expect(userMessages()).toHaveLength(1);
    expect(stopButton()!.className).toContain("size-11");
    await until(() => assistantMessages().length === 1, "answer");
    expect(sendButton()!.className).toContain("size-11");
  });

  it("keeps several lines and long words inside the window (wrap rules at 360px)", async () => {
    script({ text: "x".repeat(300) });
    render();
    await openWindow();
    const long = `first line\n\nthird line ${"w".repeat(200)}`;
    type(long);
    act(() => sendButton()!.click());
    const bubble = userMessages()[0];
    const text = bubble.querySelector("p")!;
    expect(text.textContent).toBe(long);
    // jsdom has no layout; the rules that keep text inside the box are the classes.
    expect(text.className).toContain("whitespace-pre-wrap");
    expect(text.className).toContain("[overflow-wrap:anywhere]");
    expect(bubble.className).toContain("min-w-0");
    expect(bubble.className).toContain("max-w-[84%]");
    await until(() => assistantMessages().length === 1, "answer");
    // Replies are formatted (AI-13): the wrap rule sits on the container that holds the blocks.
    const answer = assistantMessages()[0].querySelector('[class*="overflow-wrap"]')!;
    expect(answer.className).toContain("[overflow-wrap:anywhere]");
    expect(document.querySelector('[role="log"]')!.className).toContain("overflow-x-hidden");
  });

  it("renders model text safely: markup is shown as text, never run, never an image", async () => {
    script({ text: '<img src=x onerror="window.__pwned=1"> **bold** <b>b</b>' });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    const message = assistantMessages()[0];
    // AI-13: **bold** is formatted, but HTML stays text.
    expect(message.querySelector("img, b, script")).toBeNull();
    expect(message.querySelector("strong")?.textContent).toBe("bold");
    expect(message.textContent).toContain('<img src=x onerror="window.__pwned=1"> bold <b>b</b>');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe("progress steps", () => {
  it("shows steps as sentences, never tool names or JSON, and keeps them on the answer", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    gardenState.execute = vi.fn(async () => {
      await held;
      return { ok: true as const, data: { secret: "garden-data" } };
    });
    script({ tool: "get_garden_state" }, { text: "You have an orchard." });
    render();
    await openWindow();
    type("What is in my garden?");
    act(() => sendButton()!.click());
    await until(
      () => !!q("assistant-working")?.textContent?.includes("Reading your garden…"),
      "the tool step",
    );
    const working = q("assistant-working")!;
    expect(working.textContent).toContain("Reading your garden…");
    expect(working.textContent).not.toMatch(/get_garden_state|website_|[{}"]/);
    expect(win()!.textContent).toContain("Working…"); // header subtitle
    act(() => release());
    await until(() => assistantMessages().length === 1, "answer");
    const answer = assistantMessages()[0];
    expect(answer.textContent).toContain("Read your garden");
    expect(answer.textContent).toContain("You have an orchard.");
    expect(answer.textContent).not.toMatch(/get_garden_state|website_|garden-data/);
    expect(q("assistant-working")).toBeNull();
  });

  it("uses the app language for the steps (Lithuanian)", async () => {
    script({ tool: "get_garden_state" }, { text: "Gerai." });
    render({ messages: lt as unknown as typeof en, locale: "lt" });
    await openWindow();
    type("Kas mano sode?");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    expect(assistantMessages()[0].textContent).toContain("Perskaičiau jūsų sodą");
  });

  it("says a step failed in words when the server action refused", async () => {
    gardenState.execute = vi.fn(async () => ({ ok: false as const, error: "forbidden" }));
    script({ tool: "get_garden_state" }, { text: "I could not read it." });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    expect(assistantMessages()[0].textContent).toContain("Could not read your garden");
  });
});

describe("errors (AI-12)", () => {
  const errorCard = () => assistantMessages().at(-1) as HTMLElement;

  it("a rejected key shows the message and a 44px button that opens the settings", async () => {
    script({ status: 401, body: FAKE_KEY });
    render();
    await openWindow();
    type("Which tasks are overdue?");
    act(() => sendButton()!.click());
    await until(() => !!q("error-open-settings"), "error card");
    expect(errorCard().textContent).toContain(en.assistant.chatError.keyRejected);
    expect(errorCard().textContent).toContain(en.assistant.chatError.kept);
    expect(errorCard().textContent).toContain(en.assistant.chatError.appStillWorks);
    expect(document.body.textContent).not.toContain(FAKE_KEY);
    const button = q<HTMLButtonElement>("error-open-settings")!;
    expect(button.className).toContain("min-h-11");
    act(() => button.click());
    expect(q("assistant-settings")).not.toBeNull();
  });

  it("sends the question again, once, when a new key is saved", async () => {
    script({ status: 401 }, { text: "Two tasks are overdue." });
    render();
    await openWindow();
    type("Which tasks are overdue?");
    act(() => sendButton()!.click());
    await until(() => !!q("error-open-settings"), "error card");
    const before = provider.modelCalls.length;
    act(() => {
      saveSetup({
        providerId: "custom",
        providerName: "provider.test",
        router: PROVIDER_ROUTER,
        model: "fake-model",
        key: "test-not-a-key-2",
      });
    });
    await until(() => assistantMessages().length === 1 && !q("error-open-settings"), "answer");
    await until(() => assistantMessages()[0].textContent!.includes("Two tasks"), "text");
    expect(provider.modelCalls).toHaveLength(before + 1);
    expect(userMessages().map((m) => m.textContent)).toEqual(["You:Which tasks are overdue?"]);
  });

  it("shows advice for rate limit, tools and network, with the settings button", async () => {
    render();
    await openWindow();
    const cases: [ScriptedReply, keyof typeof en.assistant.chatError][] = [
      [{ status: 429 }, "rateLimited"],
      [{ status: 404, body: "No endpoints found that support tool use" }, "noTools"],
      [{ offline: true }, "network"],
    ];
    for (const [reply, kind] of cases) {
      script(reply);
      type("hi");
      act(() => sendButton()!.click());
      await until(() => !!errorCard() && !stopButton(), kind);
      expect(errorCard().textContent).toContain(en.assistant.chatError[kind]);
      expect(errorCard().querySelector('[data-testid="error-open-settings"]')).not.toBeNull();
    }
  });

  it("header asks to check the key after a rejected key", async () => {
    script({ status: 401 });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => !!q("error-open-settings"), "error card");
    expect(win()!.textContent).toContain(en.assistant.windowCheckKey);
    expect(win()!.textContent).not.toContain("Connected to");
  });

  it("shows the errors.* text under a step whose server action refused", async () => {
    gardenState.execute = vi.fn(async () => ({ ok: false as const, error: "notFound" }));
    script({ tool: "get_garden_state" }, { text: "I could not read it." });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    expect(q("step-error")!.textContent).toBe(en.errors.notFound);
  });
});

describe("stop", () => {
  it("turns Send into Stop while working; Stop ends the work and says saved changes stay", async () => {
    script({ hang: true });
    render();
    await openWindow();
    type("plan my spring");
    act(() => sendButton()!.click());
    await until(() => provider.modelCalls.length === 1, "model call");
    const stop = stopButton()!;
    expect(stop.getAttribute("aria-label")).toBe("Stop");
    expect(sendButton()).toBeNull();
    act(() => stop.click());
    expect(stopButton()).toBeNull();
    expect(sendButton()).not.toBeNull();
    expect(assistantMessages()).toHaveLength(1);
    expect(assistantMessages()[0].textContent).toContain(
      "Stopped. Changes that were already saved stay saved.",
    );
    expect(q("assistant-working")).toBeNull();
    expect(gardenState.execute).not.toHaveBeenCalled();
  });

  it("keeps focus on the same button when Send becomes Stop", async () => {
    script({ hang: true });
    render();
    await openWindow();
    type("hi");
    const button = sendButton()!;
    act(() => button.focus());
    act(() => button.click());
    expect(stopButton()).toBe(button);
    expect(document.activeElement).toBe(button);
    act(() => button.click());
  });
});

describe("keyboard focus and settings", () => {
  it("puts focus in the message box after Stop is pressed, not on the page", async () => {
    script({ hang: true });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => provider.modelCalls.length === 1, "model call");
    const stop = stopButton()!;
    act(() => stop.focus());
    act(() => stop.click());
    expect(document.activeElement).toBe(input());
  });

  it("the gear opens settings and back returns to the same chat and draft", async () => {
    script({ text: "Kept answer" });
    render();
    await openWindow();
    type("first");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    type("half-written");
    act(() =>
      document.querySelector<HTMLButtonElement>('[aria-label="Assistant settings"]')!.click(),
    );
    expect(q("assistant-settings")).not.toBeNull();
    act(() => q("assistant-settings-back")!.click());
    await settle();
    expect(q("assistant-settings")).toBeNull();
    expect(userMessages()).toHaveLength(1);
    expect(assistantMessages()[0].textContent).toContain("Kept answer");
    expect(input().value).toBe("half-written");
  });
});

describe("new chat and garden switch", () => {
  it("New chat clears the messages and stops running work", async () => {
    script({ hang: true });
    render();
    await openWindow();
    type("work please");
    act(() => sendButton()!.click());
    await until(() => provider.modelCalls.length === 1, "model call");
    act(() => q("assistant-new-chat")!.click());
    expect(userMessages()).toHaveLength(0);
    expect(assistantMessages()).toHaveLength(0);
    expect(stopButton()).toBeNull();
    expect(document.activeElement).toBe(input());
    await settle(50);
    expect(userMessages()).toHaveLength(0);
  });

  it("switching the active garden stops running work and starts a new chat", async () => {
    script({ hang: true });
    render({ gardenId: "garden-1" });
    await openWindow();
    type("work please");
    act(() => sendButton()!.click());
    await until(() => provider.modelCalls.length === 1, "model call");
    render({ gardenId: "garden-2" });
    await settle();
    expect(userMessages()).toHaveLength(0);
    expect(stopButton()).toBeNull();
    expect(sendButton()).not.toBeNull();
  });

  it("keeps the chat when the garden does not change (re-render, close and reopen)", async () => {
    script({ text: "Kept" });
    render();
    await openWindow();
    type("hi");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    render();
    act(() => q("assistant-button")!.click()); // closes
    await settle(250);
    expect(win()).toBeNull();
    await openWindow();
    expect(userMessages()).toHaveLength(1);
    expect(assistantMessages()[0].textContent).toContain("Kept");
  });
});

describe("docking (AI-22)", () => {
  it("keeps the conversation and the running work when the window is docked and undocked", async () => {
    // A wide screen: both the 768px window rule and the dock rule match.
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    script({ hang: true });
    render();
    await openWindow();
    type("keep me");
    act(() => sendButton()!.click());
    await until(() => provider.modelCalls.length === 1, "model call");
    const toggle = q<HTMLButtonElement>("assistant-dock-toggle")!;
    act(() => toggle.click());
    await settle();
    expect(win()!.getAttribute("data-mode")).toBe("docked");
    expect(userMessages().map((m) => m.textContent)).toEqual(["You:keep me"]);
    expect(stopButton()).not.toBeNull();
    act(() => q<HTMLButtonElement>("assistant-dock-toggle")!.click());
    await settle();
    expect(win()!.getAttribute("data-mode")).toBe("floating");
    expect(userMessages()).toHaveLength(1);
    expect(stopButton()).not.toBeNull();
    // The same run is still the one in flight: Stop ends it normally.
    act(() => stopButton()!.click());
    expect(assistantMessages()[0].textContent).toContain("stay saved");
    localStorage.removeItem(ASSISTANT_DOCK_STORAGE_KEY);
  });
});

describe("the conversation is not stored", () => {
  it("leaves only the saved setup in storage and no cookie, whatever was said", async () => {
    script({ text: "An answer about my private garden" });
    render();
    await openWindow();
    type("A very private question");
    act(() => sendButton()!.click());
    await until(() => assistantMessages().length === 1, "answer");
    const stored = Object.fromEntries(Object.entries(localStorage));
    expect(Object.keys(stored)).toEqual([SETUP_STORAGE_KEY]);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
    for (const v of Object.values(stored)) expect(v).not.toMatch(/private/);
  });
});
