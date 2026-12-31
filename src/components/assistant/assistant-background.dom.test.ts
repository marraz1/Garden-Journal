// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
import { ConversationController, type RuntimeModules } from "@/lib/assistant/conversation";
import type { AssistantToolHandler } from "@/lib/assistant/handlers";
import { ASSISTANT_TOOLS, type AssistantToolSpec } from "@/lib/assistant/tools";
import {
  FAKE_KEY,
  FakeProvider,
  PROVIDER_ROUTER,
  type ScriptedReply,
} from "@/lib/assistant/testing/fake-provider";
import { AssistantProvider, resetAssistantChatStore, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

/** AI-21: work that goes on while the window is closed, driven by a fake provider and held tool calls. */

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
  const { getChat } = useAssistant();
  useState(() =>
    getChat(
      (deps) =>
        new ConversationController({
          loadRuntime: loadRuntimeFromDisk,
          ...deps,
          getRole: () => deps.getRole() ?? "editor",
          // Held like the read tool, so a test decides whether the card is built before or after a close.
          loadNames: async () => {
            await held;
            return new Map();
          },
          originUrl: () => `${location.origin}/api/assistant/agent`,
          loadHandlers: async () => ({
            get_garden_state: {
              inputSchema: { type: "object", properties: {}, additionalProperties: false },
              execute: async () => {
                await held;
                return { ok: true as const, data: {} };
              },
            },
            create_task: create,
          }),
          tools: TOOLS,
        }),
    ),
  );
  return null;
}

let release: (() => void) | null = null;
let held: Promise<void>;
const holdTools = () => {
  held = new Promise<void>((r) => (release = r));
};

function CloseAgain() {
  const { setOpen } = useAssistant();
  return createElement("button", { "data-testid": "close-again", onClick: () => setOpen(false) });
}

function App({
  page = "a",
  messages = en,
  ownerKey = null,
  generation = 0,
}: {
  page?: "a" | "b";
  messages?: typeof en;
  ownerKey?: string | null;
  /** A new value rebuilds the whole tree, as a change of the [locale] segment does. */
  generation?: number;
}): ReactNode {
  return createElement(NextIntlClientProvider, {
    key: generation,
    locale: "en",
    messages,
    children: createElement(AssistantProvider, {
      gardenId: "garden-1",
      role: "editor",
      ownerKey,
      children: createElement(
        Fragment,
        null,
        createElement(SeedChat),
        createElement(CloseAgain),
        // A page that comes and goes, like a route change under the shell.
        createElement("main", { key: page, "data-testid": `page-${page}` }, `page ${page}`),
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
const badge = () => q("assistant-badge");
const notice = () => q("assistant-notice");
const region = () => q("assistant-notice-region")!;
const windowOpen = () => q("assistant-window") !== null;

async function ask(question = "tidy up") {
  render();
  act(() => q("assistant-button")!.click());
  await until(() => windowOpen() && !!input(), "window");
  type(question);
  act(() => q<HTMLButtonElement>("assistant-send")!.click());
}
const closeWindow = async () => {
  act(() => q<HTMLButtonElement>("assistant-window-close")!.click());
  await until(() => !windowOpen(), "window closed");
};

beforeEach(() => {
  resetAssistantChatStore();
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
  holdTools();
  provider = new FakeProvider(TOOLS, location.origin);
  globalThis.fetch = provider.fetch as typeof fetch;
  create = {
    inputSchema: {
      type: "object",
      properties: { title: { type: "string" } },
      additionalProperties: false,
    },
    execute: vi.fn(async () => ({ ok: true as const, data: { id: "t1" } })),
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  release?.();
  resetAssistantChatStore();
  globalThis.fetch = realFetch;
  localStorage.clear();
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("work that finishes while the window is closed (AI-21)", () => {
  it("closing the window does not stop the work; the badge and the notice appear when it ends", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();

    release!();
    await until(() => badge() !== null, "badge");
    expect(provider.modelCalls).toHaveLength(2); // the turn went on to its answer
    expect(badge()!.textContent).toBe("1");
    expect(q("assistant-button")!.getAttribute("aria-label")).toBe(en.assistant.openWithNews);
    expect(notice()!.getAttribute("data-kind")).toBe("reply");
    expect(notice()!.textContent).toContain("Your answer is ready");
  });

  it("the notice is announced politely, without taking focus", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    await settle(50); // focus goes back to the chat button as the window closes
    const focused = document.activeElement;
    expect(focused).toBe(q("assistant-button"));
    // The region exists before the news, so inserting the sentence is what gets read out.
    expect(region().getAttribute("role")).toBe("status");
    expect(region().getAttribute("aria-live")).toBe("polite");
    expect(region().textContent).toBe("");
    release!();
    await until(() => notice() !== null, "notice");
    expect(document.querySelector('[data-testid="assistant-notice-region"]')).toBe(region());
    expect(region().textContent).toBe("Your answer is ready. Open the conversation to read it.");
    expect(document.activeElement).toBe(focused);
    expect(notice()!.contains(document.activeElement)).toBe(false);
  });

  it("has 44px targets and body-size text, and moves only for users who allow motion", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    const open = q("assistant-notice-open")!;
    expect(open.className).toContain("min-h-14");
    expect(open.className).toContain("text-base");
    expect(q("assistant-notice-dismiss")!.className).toContain("size-11");
    expect(notice()!.className).toContain("motion-safe:animate-in");
    expect(notice()!.className).not.toMatch(/(^|\s)animate-/);
  });

  it("pressing the notice opens the conversation and clears the badge and the notice", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    act(() => q<HTMLButtonElement>("assistant-notice-open")!.click());
    await until(() => windowOpen(), "window");
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();
    expect(region().textContent).toBe("");
    expect(q("assistant-button")!.getAttribute("aria-label")).toBe(en.assistant.open);
    expect(document.body.textContent).toContain("All tidy.");
  });

  it("opening the window with the button clears the badge too; dismissing the notice keeps it", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    act(() => q<HTMLButtonElement>("assistant-notice-dismiss")!.click());
    expect(notice()).toBeNull();
    expect(badge()).not.toBeNull();
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen(), "window");
    expect(badge()).toBeNull();
  });

  it("nothing is announced or badged while the window is open", async () => {
    script({ text: "Hello." });
    await ask();
    await until(() => document.body.textContent!.includes("Hello."), "answer");
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();
  });

  it("work continues, and the chat is the same, while the user moves between pages", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    render({ page: "b" });
    expect(q("page-b")).not.toBeNull();
    expect(q("page-a")).toBeNull();
    release!();
    await until(() => badge() !== null, "badge");
    render({ page: "a" });
    act(() => q("assistant-notice-open")!.click());
    await until(() => windowOpen(), "window");
    expect(document.body.textContent).toContain("All tidy.");
    expect(document.querySelectorAll('[data-testid="user-message"]')).toHaveLength(1);
  });

  it("an error is told too, in the app language", async () => {
    script({ tool: "get_garden_state" }, { status: 500 });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    expect(notice()!.getAttribute("data-kind")).toBe("error");
    expect(notice()!.textContent).toContain("The assistant could not finish");
  });

  it("is written in Lithuanian in the Lithuanian app", async () => {
    script({ tool: "get_garden_state" }, { text: "Tvarkinga." });
    render({ messages: lt as typeof en });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("sutvarkyk");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    expect(notice()!.textContent).toContain("Atsakymas paruoštas");
    expect(q("assistant-notice-dismiss")!.getAttribute("aria-label")).toBe("Paslėpti pranešimą");
  });
});

describe("a change waiting behind a closed window (AI-14 and AI-21)", () => {
  const writeThenAnswer = () =>
    script({ tool: "create_task", args: { title: "Water the tomatoes" } }, { text: "Saved it." });

  it("a card that appears while the window is closed stays pending: not saved, not declined", async () => {
    // The first tool call is held so the window can be closed before the card is built.
    writeThenAnswer();
    await ask("add a task");
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow(); // closed before the card exists: the names are still loading
    release!();
    await until(() => badge() !== null, "badge for the card");
    expect(notice()!.getAttribute("data-kind")).toBe("confirm");
    expect(notice()!.textContent).toContain("Nothing is saved until you confirm");
    await settle(120);
    expect(create.execute).not.toHaveBeenCalled();
    expect(provider.modelCalls).toHaveLength(1); // no "declined" answer went to the model
    expect(q("assistant-confirmation")).toBeNull(); // the window, and so the card, is not on screen

    act(() => q<HTMLButtonElement>("assistant-notice-open")!.click());
    await until(() => q("assistant-confirmation") !== null, "card");
    expect(badge()).toBeNull();
    expect(create.execute).not.toHaveBeenCalled();

    // Confirming from there saves it.
    act(() => q<HTMLButtonElement>("assistant-confirm")!.click());
    await until(() => document.body.textContent!.includes("Saved it."), "answer");
    expect(create.execute).toHaveBeenCalledTimes(1);
  });

  it("closing the window while the card is open still declines it (AI-14)", async () => {
    writeThenAnswer();
    await ask("add a task");
    release!();
    await until(() => q("assistant-confirmation") !== null, "card");
    await closeWindow();
    await until(() => provider.modelCalls.length === 2, "second model call");
    expect(create.execute).not.toHaveBeenCalled();
    expect(provider.modelCalls[1].body).toMatch(/declined/i);
    // AI-24: the window that held the card is gone, so the always-mounted region says what happened.
    expect(region().textContent).toContain("Nothing was saved");
    // ... and in view, for people who do not hear the region; it has no badge and can be dismissed.
    expect(q("assistant-declined")?.textContent).toContain("Change declined");
    expect(badge()).toBeNull();
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen(), "window reopened");
    expect(region().textContent).toBe("");
  });

  it("a close request while the window is already closed does not decline a waiting card", async () => {
    writeThenAnswer();
    await ask("add a task");
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => badge() !== null, "badge");
    act(() => q<HTMLButtonElement>("close-again")!.click());
    await settle(120);
    expect(provider.modelCalls).toHaveLength(1); // still waiting, nothing sent to the model
    expect(create.execute).not.toHaveBeenCalled();
    act(() => q("assistant-notice-open")!.click());
    await until(() => q("assistant-confirmation") !== null, "card is still there");
  });
});

describe("the browser's leave-the-page warning", () => {
  const leave = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it("is asked for only while work is running, window open or closed", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    render();
    expect(leave()).toBe(false); // nothing started
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    expect(leave()).toBe(false);
    type("tidy");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    expect(leave()).toBe(true);
    await closeWindow();
    expect(leave()).toBe(true); // closing the window does not end the work
    release!();
    await until(() => badge() !== null, "finished");
    expect(leave()).toBe(false);
  });

  it("is dropped after Stop", async () => {
    script({ tool: "get_garden_state" }, { text: "x" });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    expect(leave()).toBe(true);
    act(() => q<HTMLButtonElement>("assistant-stop")!.click());
    expect(leave()).toBe(false);
  });

  it("a waiting confirmation counts as running: the turn would be lost", async () => {
    script({ tool: "create_task", args: { title: "x" } }, { text: "ok" });
    await ask("add");
    release!();
    await until(() => q("assistant-confirmation") !== null, "card");
    expect(leave()).toBe(true);
  });
});

describe("the language is changed while the assistant works (AI-21)", () => {
  const leave = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it("the provider is rebuilt but the turn, the warning, the badge and the notice survive", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    render({ ownerKey: "me@example.test" });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("tidy");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();

    render({ ownerKey: "me@example.test", generation: 1, messages: lt as typeof en });
    expect(leave()).toBe(true); // still running in the new tree
    release!();
    await until(() => notice() !== null, "notice after the rebuild");
    expect(badge()!.textContent).toBe("1");
    expect(leave()).toBe(false);
    act(() => q("assistant-notice-open")!.click());
    await until(() => windowOpen(), "window");
    expect(document.body.textContent).toContain("All tidy.");
    expect(document.querySelectorAll('[data-testid="user-message"]')).toHaveLength(1);
  });

  it("a badge and notice already showing are still showing after the rebuild; opening clears them", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    render({ ownerKey: "me@example.test" });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("tidy");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");

    render({ ownerKey: "me@example.test", generation: 1, messages: lt as typeof en });
    expect(badge()!.textContent).toBe("1");
    expect(notice()!.textContent).toContain("Atsakymas paruoštas");
    act(() => q("assistant-notice-open")!.click());
    await until(() => windowOpen(), "window");
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();
  });

  it("a card waiting while closed is still announced after the rebuild, and still pending", async () => {
    script({ tool: "create_task", args: { title: "Water" } }, { text: "Saved it." });
    render({ ownerKey: "me@example.test" });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("add");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    expect(notice()!.getAttribute("data-kind")).toBe("confirm");

    render({ ownerKey: "me@example.test", generation: 1, messages: lt as typeof en });
    expect(notice()!.getAttribute("data-kind")).toBe("confirm");
    expect(notice()!.textContent).toContain("Laukiama jūsų patvirtinimo");
    expect(badge()!.textContent).toBe("1");
    expect(create.execute).not.toHaveBeenCalled();
    act(() => q("assistant-notice-open")!.click());
    await until(() => q("assistant-confirmation") !== null, "card");
    expect(badge()).toBeNull();
  });

  it("a different user adopts neither the chat nor the badge", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    render({ ownerKey: "me@example.test" });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("tidy");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => badge() !== null, "badge");
    render({ ownerKey: "other@example.test", generation: 1 });
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();
  });

  it("a different signed-in user never gets the conversation", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    render({ ownerKey: "me@example.test" });
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window");
    type("tidy");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 1, "first model call");
    render({ ownerKey: "other@example.test", generation: 1 });
    expect(leave()).toBe(false);
    expect(document.body.textContent).not.toContain("tidy");
  });
});

describe("notice details (AI-21)", () => {
  it("dismissing the notice with the keyboard hands focus to the chat button", async () => {
    script({ tool: "get_garden_state" }, { text: "All tidy." });
    await ask();
    await until(() => provider.modelCalls.length === 1, "first model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice");
    const dismiss = q<HTMLButtonElement>("assistant-notice-dismiss")!;
    dismiss.focus();
    act(() => dismiss.click());
    expect(notice()).toBeNull();
    expect(document.activeElement).toBe(q("assistant-button"));
  });

  it("the answer that follows a decline-by-close is no news, but the next turn is", async () => {
    script(
      { tool: "create_task", args: { title: "Water" } },
      { text: "Nothing was changed." },
      { tool: "create_task", args: { title: "Hoe" } },
    );
    await ask("add a task");
    release!();
    await until(() => q("assistant-confirmation") !== null, "card");
    await closeWindow(); // the user declines by closing
    await until(() => provider.modelCalls.length === 2, "reply after the decline");
    await settle(150);
    expect(create.execute).not.toHaveBeenCalled();
    expect(badge()).toBeNull();
    expect(notice()).toBeNull();

    // Another turn, started in the open window and finished in the background, does notify.
    holdTools();
    act(() => q("assistant-button")!.click());
    await until(() => windowOpen() && !!input(), "window again");
    type("and another");
    act(() => q<HTMLButtonElement>("assistant-send")!.click());
    await until(() => provider.modelCalls.length === 3, "third model call");
    await closeWindow();
    release!();
    await until(() => notice() !== null, "notice for the new turn");
    expect(notice()!.getAttribute("data-kind")).toBe("confirm");
  });
});
