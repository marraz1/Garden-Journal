// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { AssistantProvider } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let width = 1400;
const listeners = new Set<() => void>();

/** matchMedia that follows a mutable `width`; `setWidth` fires the change listeners. */
function installViewport(w: number) {
  width = w;
  listeners.clear();
  window.matchMedia = ((query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      get matches() {
        return width >= min;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
  }) as unknown as typeof window.matchMedia;
}
function setWidth(w: number) {
  width = w;
  act(() => listeners.forEach((fn) => fn()));
}

function render(load?: () => Promise<{ default: React.ComponentType }>) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(
          AssistantProvider,
          null,
          createElement(ChatButton, { hasActiveGarden: true }),
          createElement(AssistantWindowHost, load ? { load } : {}),
        ),
      }),
    );
  });
}

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));
const win = () => document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
const toggle = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="assistant-dock-toggle"]');
const input = () => document.querySelector<HTMLInputElement>("input")!;
const dockVar = () => document.documentElement.style.getPropertyValue("--assistant-dock");

async function openChat() {
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="assistant-button"]')!.click());
  await settle();
}

async function openWindow() {
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="assistant-button"]')!.click());
  for (let i = 0; i < 40 && !win(); i++) await settle();
}

function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("assistant docking", () => {
  it("toggles between floating and a 420px dock on the same element, keeping state", async () => {
    installViewport(1400);
    render();
    await openWindow();
    expect(win()?.dataset.mode).toBe("floating");
    expect(dockVar()).toBe("");
    typeInto(input(), "keep me");
    const el = win();
    const field = input();

    act(() => toggle()!.click());
    expect(win()).toBe(el);
    expect(input()).toBe(field);
    expect(input().value).toBe("keep me");
    expect(win()?.dataset.mode).toBe("docked");
    expect(win()?.className).toContain("w-[420px]");
    expect(toggle()?.getAttribute("aria-pressed")).toBe("true");
    expect(dockVar()).toBe("420px");

    act(() => toggle()!.click());
    expect(win()).toBe(el);
    expect(input().value).toBe("keep me");
    expect(win()?.dataset.mode).toBe("floating");
    expect(toggle()?.getAttribute("aria-pressed")).toBe("false");
    expect(dockVar()).toBe("");
  });

  it("remembers the choice and restores it on the next visit", async () => {
    installViewport(1400);
    render();
    await openWindow();
    act(() => toggle()!.click());
    expect(localStorage.getItem("gj-ai-dock-v1")).toBe("docked");
    act(() => root.unmount());
    root = createRoot(container);
    render();
    await openWindow();
    expect(win()?.dataset.mode).toBe("docked");
    expect(dockVar()).toBe("420px");
  });

  it("starts floating when nothing or junk is stored", async () => {
    installViewport(1400);
    localStorage.setItem("gj-ai-dock-v1", "nonsense");
    render();
    await openWindow();
    expect(win()?.dataset.mode).toBe("floating");
  });

  it("does not offer docking below the threshold, and ignores a stored dock", async () => {
    installViewport(1100);
    localStorage.setItem("gj-ai-dock-v1", "docked");
    render();
    await openWindow();
    expect(toggle()).toBeNull();
    expect(win()?.dataset.mode).toBe("floating");
    expect(dockVar()).toBe("");
  });

  it("never docks on a phone", async () => {
    installViewport(500);
    localStorage.setItem("gj-ai-dock-v1", "docked");
    render();
    await openWindow();
    expect(toggle()).toBeNull();
    expect(win()?.dataset.mode).toBe("sheet");
  });

  it("falls back to floating when the viewport shrinks and re-docks when wide again", async () => {
    installViewport(1400);
    render();
    await openWindow();
    act(() => toggle()!.click());
    typeInto(input(), "still here");
    const el = win();

    setWidth(1000);
    expect(win()).toBe(el);
    expect(win()?.dataset.mode).toBe("floating");
    expect(toggle()).toBeNull();
    expect(dockVar()).toBe("");
    expect(input().value).toBe("still here");

    setWidth(1500);
    expect(win()?.dataset.mode).toBe("docked");
    expect(dockVar()).toBe("420px");
  });

  it("frees the page when the docked window closes", async () => {
    installViewport(1400);
    render();
    await openWindow();
    act(() => toggle()!.click());
    expect(dockVar()).toBe("420px");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(dockVar()).toBe("");
  });

  it("keeps focus on the toggle after switching", async () => {
    installViewport(1400);
    render();
    await openWindow();
    toggle()!.focus();
    act(() => toggle()!.click());
    expect(document.activeElement).toBe(toggle());
  });

  it("reserves no gutter while the window code is loading or has failed", async () => {
    installViewport(1400);
    localStorage.setItem("gj-ai-dock-v1", "docked");
    render(() => new Promise(() => {}));
    await openChat();
    expect(document.querySelector('[data-testid="assistant-loading"]')).not.toBeNull();
    expect(dockVar()).toBe("");
  });

  it("reserves no gutter when loading failed", async () => {
    installViewport(1400);
    localStorage.setItem("gj-ai-dock-v1", "docked");
    render(() => Promise.reject(new Error("offline")));
    await openChat();
    expect(document.querySelector('[data-testid="assistant-retry"]')).not.toBeNull();
    expect(dockVar()).toBe("");
  });

  it("the toggle keeps one label and a state-specific tooltip", async () => {
    installViewport(1400);
    render();
    await openWindow();
    const label = toggle()!.getAttribute("aria-label");
    expect(toggle()!.title).toBe("Dock the assistant at the side");
    act(() => toggle()!.click());
    expect(toggle()!.getAttribute("aria-label")).toBe(label);
    expect(toggle()!.title).toBe("Return to the small window");
  });
});
