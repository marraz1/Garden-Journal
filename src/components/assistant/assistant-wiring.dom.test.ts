// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import {
  DEMO_STORAGE_KEYS,
  OTARI_PENDING_KEY,
  SETUP_STORAGE_KEY,
  loadSetup,
} from "@/lib/assistant/ai-storage";
import { AssistantConnectReturn } from "./assistant-connect-return";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { setConnectOutcome } from "./ai-connect-outcome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mockViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("768") ? desktop : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const settle = async () => {
  // The first import of the window chunk is slow under load; wait for it, then let Radix mount.
  for (let i = 0; i < 40 && !win(); i++)
    await act(() => new Promise<void>((r) => setTimeout(r, 50)));
  await act(() => new Promise<void>((r) => setTimeout(r, 50)));
};
function win() {
  return document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
}

function render(withReturn = false) {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(
          AssistantProvider,
          null,
          withReturn ? createElement(AssistantConnectReturn) : null,
          createElement(OpenButton),
          createElement(AssistantWindowHost),
        ),
      }),
    );
  });
}

function OpenButton() {
  const { setOpen } = useAssistant();
  return createElement("button", { id: "open", onClick: () => setOpen(true) }, "open");
}

async function openWindow() {
  act(() => document.getElementById("open")!.click());
  await settle();
}

beforeEach(() => {
  mockViewport(true);
  localStorage.clear();
  sessionStorage.clear();
  setConnectOutcome(null);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

describe("window wiring (AI-05)", () => {
  it("shows the setup screen, not the chat, when no key is saved", async () => {
    render();
    await openWindow();
    expect(win()!.querySelector('[data-testid="assistant-setup"]')).not.toBeNull();
    expect(win()!.querySelector('[role="log"]')).toBeNull();
    expect(win()!.querySelector('input[type="text"][autocomplete="off"]')).toBeNull();
    expect(win()!.textContent).toContain(en.assistant.windowNotConnected);
    expect(win()!.textContent).toContain(en.assistant.windowTitle);
    // Close still works and the window keeps focus handling: the window itself takes focus.
    expect(win()!.contains(document.activeElement)).toBe(true);
  });

  it("shows the chat and the provider in the subtitle once a setup is saved", async () => {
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
    render();
    await openWindow();
    expect(win()!.querySelector('[data-testid="assistant-setup"]')).toBeNull();
    expect(win()!.querySelector('[role="log"]')).not.toBeNull();
    expect(win()!.textContent).toContain("Connected to Otari");
  });

  it("switches from setup to chat when the setup is saved, without a reload", async () => {
    render();
    await openWindow();
    expect(win()!.querySelector('[data-testid="assistant-setup"]')).not.toBeNull();
    act(() => {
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
      window.dispatchEvent(new Event("gj-ai-setup-changed"));
    });
    expect(win()!.querySelector('[role="log"]')).not.toBeNull();
  });

  it("has Lithuanian copy for the new subtitles", () => {
    expect(lt.assistant.windowNotConnected).not.toBe(en.assistant.windowNotConnected);
    expect(lt.assistant.windowConnected).toContain("{provider}");
  });

  it("a returned sign-in saves the key, cleans the address and opens the window on the chat", async () => {
    const f = vi.fn(async () => Response.json({ access_token: "test-not-a-key" }));
    vi.stubGlobal("fetch", f);
    sessionStorage.setItem(
      OTARI_PENDING_KEY,
      JSON.stringify({
        kind: "otari-us",
        verifier: "v",
        state: "s1",
        model: "chosen/model",
        path: "/",
        search: "",
        hash: "",
        startedAt: Date.now(),
      }),
    );
    const demo = Object.fromEntries(DEMO_STORAGE_KEYS.map((k) => [k, `demo:${k}`]));
    for (const [k, v] of Object.entries(demo)) localStorage.setItem(k, v);
    history.replaceState(null, "", "/?code=abc&state=s1&iss=https%3A%2F%2Fapi.otari.ai");
    render(true);
    await settle();
    expect(location.search).toBe("");
    expect(loadSetup()).toMatchObject({ providerId: "otari", model: "chosen/model" });
    expect(win()).not.toBeNull(); // opened without a click
    expect(win()!.querySelector('[role="log"]')).not.toBeNull();
    const calls = f.mock.calls as unknown as [string][];
    expect(calls.map((c) => new URL(c[0]).host)).toEqual(["api.otari.ai"]);
    for (const [k, v] of Object.entries(demo)) expect(localStorage.getItem(k)).toBe(v);
  });

  it("a failed return opens the window on the setup screen with the reason", async () => {
    sessionStorage.setItem(
      OTARI_PENDING_KEY,
      JSON.stringify({
        kind: "otari-us",
        verifier: "v",
        state: "s1",
        model: "m",
        path: "/",
        search: "",
        hash: "",
        startedAt: Date.now(),
      }),
    );
    history.replaceState(null, "", "/?code=abc&state=WRONG&iss=https%3A%2F%2Fapi.otari.ai");
    render(true);
    await settle();
    expect(win()!.querySelector('[data-testid="assistant-setup"]')).not.toBeNull();
    expect(win()!.querySelector('[data-testid="assistant-setup-outcome"]')!.textContent).toBe(
      en.assistant.setup.outcome.stateMismatch,
    );
    expect(loadSetup()).toBeNull();
  });

  it("does nothing on a normal page load", async () => {
    history.replaceState(null, "", "/?code=pagesown");
    render(true);
    await settle();
    expect(win()).toBeNull();
    expect(location.search).toBe("?code=pagesown");
  });

  it("moves focus into the window after the setup is saved (no focus lost to the page)", async () => {
    render();
    await openWindow();
    act(() => {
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
      window.dispatchEvent(new Event("gj-ai-setup-changed"));
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(win()!.contains(document.activeElement)).toBe(true);
    // Web: the message box.
    expect(document.activeElement?.getAttribute("aria-label")).toBe(en.assistant.messageLabel);
  });
});
