// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

/** jsdom has no matchMedia; the window asks for `(min-width: 768px)`. */
function mockViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("768") ? desktop : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function Probe() {
  const { open, draft } = useAssistant();
  return createElement("output", { "data-testid": "probe" }, `${open}|${draft}`);
}

function render() {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(
          AssistantProvider,
          null,
          createElement("a", { href: "#x", id: "page-link" }, "page"),
          createElement(ChatButton, { hasActiveGarden: true }),
          createElement(AssistantWindowHost),
          createElement(Probe),
        ),
      }),
    );
  });
}

const chatButton = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="assistant-button"]')!;
const win = () => document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
const probe = () => document.querySelector('[data-testid="probe"]')?.textContent;
/** Lets next/dynamic's import resolve and Radix mount. */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));

async function openWindow() {
  act(() => chatButton().click());
  // The first open pulls in the lazy chunk, which can take longer than one tick.
  for (let i = 0; i < 40 && !win(); i++) await settle();
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("assistant window", () => {
  it("is not mounted before the first open", () => {
    mockViewport(true);
    render();
    expect(win()).toBeNull();
  });

  it("marks itself so the chat button's dialog rule ignores it", async () => {
    mockViewport(true);
    render();
    await openWindow();
    expect(win()?.hasAttribute("data-assistant-window")).toBe(true);
    expect(chatButton()).not.toBeNull();
  });

  it("closes on Esc and hands focus back to the chat button (web)", async () => {
    mockViewport(true);
    render();
    await openWindow();
    expect(win()).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(probe()?.startsWith("false")).toBe(true);
    expect(document.activeElement).toBe(chatButton());
  });

  it("closes on Esc and returns focus on a phone too", async () => {
    mockViewport(false);
    render();
    await openWindow();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(probe()?.startsWith("false")).toBe(true);
    expect(document.activeElement).toBe(chatButton());
  });

  it("closes with the Close button and returns focus to the chat button", async () => {
    mockViewport(true);
    render();
    await openWindow();
    act(() =>
      document.querySelector<HTMLElement>('[data-testid="assistant-window-close"]')!.click(),
    );
    await settle();
    expect(probe()?.startsWith("false")).toBe(true);
    expect(document.activeElement).toBe(chatButton());
  });

  it("is non-modal on the web: page stays interactive and a click outside keeps it open", async () => {
    mockViewport(true);
    render();
    await openWindow();
    expect(win()?.getAttribute("data-mode")).toBe("floating");
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(document.getElementById("page-link")?.closest("[aria-hidden]")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Your message to the garden assistant",
    );
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      document.body.click();
    });
    await settle();
    expect(probe()?.startsWith("true")).toBe(true);
  });

  it("is modal on a phone: page behind is blocked and hidden from assistive tech", async () => {
    mockViewport(false);
    render();
    await openWindow();
    expect(win()?.getAttribute("data-mode")).toBe("sheet");
    expect(document.body.style.pointerEvents).toBe("none");
    expect(document.getElementById("page-link")?.closest('[aria-hidden="true"]')).not.toBeNull();
    // Focus starts inside the window, not on the page.
    expect(win()?.contains(document.activeElement)).toBe(true);
  });

  it("gives header buttons accessible names and 44px targets", async () => {
    mockViewport(true);
    render();
    await openWindow();
    const buttons = [...win()!.querySelectorAll<HTMLButtonElement>("header button")];
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "New chat",
      "Assistant settings",
      "Close",
    ]);
    for (const b of buttons) expect(b.className).toContain("size-11");
  });

  it("keeps the unsent text after closing and reopening", async () => {
    mockViewport(true);
    render();
    await openWindow();
    const input = win()!.querySelector<HTMLInputElement>("input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "hello");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => chatButton().click());
    await settle();
    expect(win()).toBeNull();
    await openWindow();
    expect(win()!.querySelector<HTMLInputElement>("input")!.value).toBe("hello");
  });
});
