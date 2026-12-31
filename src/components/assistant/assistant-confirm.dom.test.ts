// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { PREFS_STORAGE_KEY, SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
import { ConversationController, type RuntimeModules } from "@/lib/assistant/conversation";
import type { AssistantToolHandler } from "@/lib/assistant/handlers";
import { ASSISTANT_TOOLS, type AssistantToolSpec } from "@/lib/assistant/tools";
import {
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type ScriptedReply,
} from "@/lib/assistant/testing/fake-provider";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

/** AI-14: the confirmation card in the real window, driven by a fake write tool and a fake provider. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function loadRuntimeFromDisk(): Promise<RuntimeModules> {
  const [engine, trace] = await Promise.all([
    import("../../../public/agent/runtime/engine.js"),
    import("../../../public/agent/runtime/trace.js"),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus } as unknown as RuntimeModules;
}

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const WRITE: AssistantToolSpec = {
  name: "create_task",
  description: "Creates one task.",
  action: "editContent",
  effect: "irreversible",
  story: "AI-99",
  implemented: true,
};
const TOOLS = [...ASSISTANT_TOOLS.filter((t) => t.name === "get_garden_state"), WRITE];

let container: HTMLDivElement;
let root: Root;
let provider: FakeProvider;
let create: AssistantToolHandler & { execute: ReturnType<typeof vi.fn> };
const realFetch = globalThis.fetch;

function SeedChat() {
  const { getChat, getGardenId, getRole } = useAssistant();
  useState(() =>
    getChat(
      () =>
        new ConversationController({
          loadRuntime: loadRuntimeFromDisk,
          getGardenId,
          getRole: () => getRole() ?? "editor",
          loadNames: async () => new Map([["bed:b1", "Tomato bed"]]),
          originUrl: () => `${location.origin}/api/assistant/agent`,
          loadHandlers: async () => ({
            get_garden_state: {
              inputSchema: { type: "object", properties: {}, additionalProperties: false },
              execute: async () => ({ ok: true as const, data: {} }),
            },
            create_task: create,
          }),
          tools: TOOLS,
        }),
    ),
  );
  return null;
}

function App({
  messages = en,
  locale = "en",
}: {
  messages?: typeof en;
  locale?: string;
}): ReactNode {
  return createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(AssistantProvider, {
      gardenId: "garden-1",
      role: "editor",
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

const render = (props: Parameters<typeof App>[0] = {}) =>
  act(() => root.render(createElement(App, props)));
const q = <T extends HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const input = () => q<HTMLTextAreaElement>("assistant-input")!;
const settle = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 300; i++) {
    if (condition()) return;
    await settle(10);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
function type(text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const script = (...replies: ScriptedReply[]) => (provider.script = replies);
const card = () => q<HTMLElement>("assistant-confirmation");

async function askWith(args: Record<string, unknown>) {
  script({ tool: "create_task", args }, { text: "Nothing was changed." });
  render();
  act(() => q("assistant-button")!.click());
  await until(() => !!q("assistant-window") && !!input(), "window");
  type("add a task");
  act(() => q<HTMLButtonElement>("assistant-send")!.click());
  await until(() => card() !== null, "card");
}

async function askToCreate(locale: "en" | "lt" = "en") {
  script(
    {
      tool: "create_task",
      args: { title: "Water the tomatoes", bedId: "b1", dueDate: "2026-05-02" },
    },
    { text: "Saved it." },
  );
  render({ messages: (locale === "en" ? en : lt) as typeof en, locale });
  act(() => q("assistant-button")!.click());
  await until(() => !!q("assistant-window") && !!input(), "window");
  type("add a task");
  act(() => q<HTMLButtonElement>("assistant-send")!.click());
  await until(() => card() !== null, "card");
}

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("768"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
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
  provider = new FakeProvider(TOOLS, location.origin);
  globalThis.fetch = provider.fetch as typeof fetch;
  create = {
    inputSchema: {
      type: "object",
      properties: {
        notes: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        title: { type: "string" },
        bedId: { type: "string" },
        dueDate: { type: "string" },
      },
      additionalProperties: false,
    },
    execute: vi.fn(async () => ({ ok: true as const, data: { id: "t1" } })),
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

describe("the confirmation card", () => {
  it("shows what will run, drawn from the arguments, with the garden's names", async () => {
    await askToCreate();
    const c = card()!;
    expect(c.getAttribute("role")).toBe("group");
    expect(c.getAttribute("aria-labelledby")).toBeTruthy();
    expect(c.textContent).toContain("Make this change?");
    expect(c.textContent).toContain("Create a task");
    expect(c.textContent).toContain("Water the tomatoes");
    expect(c.textContent).toContain("Tomato bed");
    expect(c.textContent).not.toContain("b1");
    expect(c.textContent).toMatch(/May 2, 2026/);
    expect(create.execute).not.toHaveBeenCalled();
  });

  it("has two real buttons of at least 44px and no text field; focus lands on the card", async () => {
    await askToCreate();
    const c = card()!;
    const buttons = [...c.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Confirm", "Decline"]);
    for (const b of buttons) {
      expect(b.className).toContain("min-h-11");
      expect(b.className).toContain("min-w-11");
      expect(b.type).toBe("button");
    }
    expect(c.querySelector("input, textarea")).toBeNull();
    expect(document.activeElement).toBe(c);
  });

  it("Confirm runs the change and gives focus back to the message box", async () => {
    await askToCreate();
    act(() => q<HTMLButtonElement>("assistant-confirm")!.click());
    await until(
      () => document.querySelector('[data-testid="assistant-message"]') !== null,
      "answer",
    );
    expect(create.execute).toHaveBeenCalledTimes(1);
    expect(create.execute.mock.calls[0][0]).toMatchObject({ title: "Water the tomatoes" });
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it("Decline changes nothing and the step says it was declined", async () => {
    await askToCreate();
    act(() => q<HTMLButtonElement>("assistant-decline")!.click());
    await until(
      () => document.querySelector('[data-testid="assistant-message"]') !== null,
      "answer",
    );
    expect(create.execute).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    const step = document.querySelector('[data-testid="assistant-message"] li');
    expect(step?.getAttribute("data-status")).toBe("declined");
    expect(step?.textContent).toContain("You declined this change");
  });

  it("typing yes and pressing Enter does not confirm", async () => {
    await askToCreate();
    type("yes");
    act(() => {
      input().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    await settle(60);
    expect(create.execute).not.toHaveBeenCalled();
    expect(card()).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="user-message"]')).toHaveLength(1);
  });

  it("Stop cancels it", async () => {
    await askToCreate();
    act(() => q<HTMLButtonElement>("assistant-stop")!.click());
    expect(card()).toBeNull();
    expect(create.execute).not.toHaveBeenCalled();
  });

  it("New chat discards it", async () => {
    await askToCreate();
    act(() => q<HTMLButtonElement>("assistant-new-chat")!.click());
    expect(card()).toBeNull();
    expect(create.execute).not.toHaveBeenCalled();
  });

  it("is written in Lithuanian in the Lithuanian app", async () => {
    await askToCreate("lt");
    const c = card()!;
    expect(c.textContent).toContain("Atlikti šį pakeitimą?");
    expect(c.textContent).toContain("Sukurti darbą");
    expect([...c.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Patvirtinti",
      "Atsisakyti",
    ]);
  });

  it("with the switch off a single change shows no card", async () => {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ askBeforeChange: false }));
    script({ tool: "create_task", args: { title: "x" } }, { text: "Saved it." });
    render();
    act(() => q("assistant-button")!.click());
    await until(() => !!input(), "window");
    type("add");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(
      () => document.querySelector('[data-testid="assistant-message"]') !== null,
      "answer",
    );
    expect(create.execute).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
  });

  it("closing the window with the card open declines it", async () => {
    await askToCreate();
    act(() => q<HTMLButtonElement>("assistant-window-close")!.click());
    // The model is told the user declined, so the turn does not wait behind a closed window.
    await until(() => provider.modelCalls.length === 2, "second model call");
    expect(create.execute).not.toHaveBeenCalled();
    expect(provider.modelCalls[1].body).toMatch(/declined/i);
  });

  it("when the preview hides something, Confirm waits until everything is shown", async () => {
    const tags = Array.from({ length: 8 }, (_, i) => `tag${i}`);
    await askWith({ title: "Water", notes: "n".repeat(300) + " END-MARK", tags });
    const confirm = q<HTMLButtonElement>("assistant-confirm")!;
    expect(confirm.disabled).toBe(true);
    expect(card()!.textContent).toContain("+3 more");
    expect(card()!.textContent).not.toContain("END-MARK");
    const expand = q<HTMLButtonElement>("assistant-confirm-expand")!;
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    act(() => expand.click());
    expect(expand.getAttribute("aria-expanded")).toBe("true");
    expect(card()!.textContent).toContain("END-MARK");
    expect(card()!.textContent).toContain("tag7");
    expect(confirm.disabled).toBe(false);
    act(() => confirm.click());
    await until(() => create.execute.mock.calls.length === 1, "ran");
  });

  it("a call too large to review can only be declined", async () => {
    await askWith({ notes: "x".repeat(30000) });
    expect(q<HTMLButtonElement>("assistant-confirm")!.disabled).toBe(true);
    expect(card()!.textContent).toContain("too large");
    expect(q("assistant-confirm-expand")).toBeNull();
    act(() => q<HTMLButtonElement>("assistant-decline")!.click());
    await settle(60);
    expect(create.execute).not.toHaveBeenCalled();
  });
});
