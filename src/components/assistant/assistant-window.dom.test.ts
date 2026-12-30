// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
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

function render(host: ReactNode = createElement(AssistantWindowHost), extra: ReactNode = null) {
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
          host,
          createElement(Probe),
          extra,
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
  // The window shows the chat only once a provider is saved (AI-05); these tests are about the shell.
  localStorage.setItem(
    SETUP_STORAGE_KEY,
    JSON.stringify({
      providerId: "otari",
      providerName: "Otari",
      router: "https://api.otari.ai/api/v1",
      model: "m",
      key: "test-not-a-key",
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  localStorage.clear();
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
    const input = win()!.querySelector<HTMLTextAreaElement>("textarea")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "hello");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => chatButton().click());
    await settle();
    expect(win()).toBeNull();
    await openWindow();
    expect(win()!.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("hello");
  });
});

describe("loading and failure", () => {
  const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
  const panel = () => document.querySelector('[data-testid="assistant-loading"]');
  const retry = () => document.querySelector<HTMLElement>('[data-testid="assistant-retry"]');

  it("shows a skeleton while the chunk loads, then the window", async () => {
    mockViewport(true);
    let resolve!: (m: { default: React.ComponentType }) => void;
    const load = () => new Promise<{ default: React.ComponentType }>((r) => (resolve = r));
    render(createElement(AssistantWindowHost, { load }));
    act(() => chatButton().click());
    expect(panel()?.getAttribute("aria-busy")).toBe("true");
    const real = await import("./assistant-window");
    await act(async () => resolve(real));
    await settle();
    expect(panel()).toBeNull();
    expect(win()).not.toBeNull();
  });

  it("shows an error with Retry when the chunk fails, and retries", async () => {
    mockViewport(true);
    const real = await import("./assistant-window");
    const load = vi
      .fn<() => Promise<{ default: React.ComponentType }>>()
      .mockRejectedValueOnce(new Error("ChunkLoadError"))
      .mockResolvedValue(real);
    render(createElement(AssistantWindowHost, { load }));
    act(() => chatButton().click());
    await flushPromises();
    expect(panel()?.getAttribute("role")).toBe("alert");
    expect(load).toHaveBeenCalledTimes(1);
    act(() => retry()!.click());
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(panel()).toBeNull();
    expect(win()).not.toBeNull();
  });

  it("retries on the next open after a failure, and does not loop by itself", async () => {
    mockViewport(true);
    const real = await import("./assistant-window");
    const load = vi
      .fn<() => Promise<{ default: React.ComponentType }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(real);
    render(createElement(AssistantWindowHost, { load }));
    act(() => chatButton().click());
    await flushPromises();
    await flushPromises();
    expect(load).toHaveBeenCalledTimes(1);
    act(() => chatButton().click()); // close
    act(() => chatButton().click()); // open again
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(win()).not.toBeNull();
  });

  it("closes the error panel with Esc and returns focus to the button", async () => {
    mockViewport(true);
    const load = () => Promise.reject(new Error("x"));
    render(createElement(AssistantWindowHost, { load }));
    chatButton().focus();
    act(() => chatButton().click());
    await flushPromises();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(panel()).toBeNull();
    expect(probe()?.startsWith("false")).toBe(true);
    expect(document.activeElement).toBe(chatButton());
  });
});

describe("focus handling", () => {
  it("keeps a stable chat button name and exposes expanded state", async () => {
    mockViewport(true);
    render();
    const before = chatButton().getAttribute("aria-label");
    await openWindow();
    expect(chatButton().getAttribute("aria-label")).toBe(before);
    expect(chatButton().getAttribute("aria-expanded")).toBe("true");
    expect(chatButton().getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("falls back to <main> when the chat button is gone at close time", async () => {
    mockViewport(true);
    const main = document.createElement("main");
    main.textContent = "page";
    document.body.append(main);
    render();
    await openWindow();
    // Another dialog opens: the button steps aside while the window is still open.
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    other.setAttribute("data-state", "open");
    document.body.append(other);
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(chatButton()).toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(document.activeElement).toBe(main);
  });

  it("lets Tab leave the web window at its edges (no loop)", async () => {
    mockViewport(true);
    render();
    await openWindow();
    const items = [...win()!.querySelectorAll<HTMLElement>("button:not([disabled]), textarea")];
    const last = items[items.length - 1];
    last.focus();
    const ev = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      last.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(last);
  });

  it("describes the one inert control (Settings, AI-06) with visually hidden text", async () => {
    mockViewport(true);
    render();
    await openWindow();
    for (const name of ["Assistant settings"]) {
      const b = win()!.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
      const desc = document.getElementById(b.getAttribute("aria-describedby")!);
      expect(desc?.textContent).toBe("Available in a later update");
      expect(desc?.className).toContain("sr-only");
    }
  });
});
