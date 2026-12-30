// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import {
  APP_STORAGE_KEYS,
  DEMO_STORAGE_KEYS,
  PREFS_STORAGE_KEY,
  SETUP_STORAGE_KEY,
  loadSetup,
} from "@/lib/assistant/ai-storage";
import { AssistantProvider } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";
import { AssistantSettings } from "./assistant-settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Radix Switch measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const KEY = "test-not-a-key";
const NEW_KEY = "test-not-a-key-new";
const OWN = "https://garden.example";
const saved = {
  providerId: "otari",
  providerName: "Otari",
  router: "https://api.otari.ai/api/v1",
  model: "m",
  key: KEY,
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(SETUP_STORAGE_KEY, JSON.stringify(saved));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function mount(node: ReactNode, locale: "en" | "lt" = "en") {
  act(() =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: node,
      }),
    ),
  );
}

const q = <T extends Element>(sel: string) => host.querySelector(sel) as T;
const byText = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
const click = (el: Element) => act(() => (el as HTMLElement).click());

function type(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}

const okFetch = () => vi.fn<typeof fetch>(async () => Response.json({ choices: [] }));
const badFetch = () => vi.fn<typeof fetch>(async () => new Response("no", { status: 401 }));
const deps = (f: ReturnType<typeof okFetch>) => ({
  fetch: f as unknown as typeof fetch,
  ownOrigin: OWN,
});

function renderSettings(
  f = okFetch(),
  extra: { onBack?: () => void; onDeleted?: () => void; removeStorage?: () => boolean } = {},
) {
  mount(
    createElement(AssistantSettings, {
      setup: saved,
      onBack: extra.onBack ?? (() => {}),
      onDeleted: extra.onDeleted ?? (() => {}),
      removeStorage: extra.removeStorage,
      testDeps: deps(f),
    }),
  );
  return f;
}

async function press(el: Element) {
  await act(async () => (el as HTMLElement).click());
}
const submit = async () =>
  act(async () => {
    q<HTMLFormElement>("form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });

describe("assistant settings screen", () => {
  it("shows only the last 4 characters of the key and never the whole key", () => {
    renderSettings();
    const text = host.textContent ?? "";
    expect(text).toContain("\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 -key");
    expect(text).not.toContain(KEY);
    expect(host.innerHTML).not.toContain(KEY);
    expect(host.querySelector<HTMLInputElement>("input[type=password]")).toBeNull();
  });

  it("states that the key is stored only in this browser", () => {
    renderSettings();
    expect(q('[data-testid="assistant-settings-key-notice"]').textContent).toBe(
      en.assistant.settings.keyNotice,
    );
  });

  it("Replace opens an empty field and does not reveal the old key", () => {
    renderSettings();
    click(byText("Replace"));
    const input = q<HTMLInputElement>('input[id$="-key"]');
    expect(input.value).toBe("");
    expect(input.type).toBe("password");
    expect(host.innerHTML).not.toContain(KEY);
    click(q('button[aria-label="Show the key"]'));
    expect(input.type).toBe("text");
    expect(input.value).toBe("");
  });

  it("Check connection sends a test request and reports success, without saving", async () => {
    const f = renderSettings();
    await press(byText("Check connection"));
    expect(f).toHaveBeenCalledTimes(1);
    expect(q('[data-testid="assistant-settings-status"]').textContent).toBe("Connection works.");
    expect(loadSetup()?.key).toBe(KEY);
  });

  it("Check connection reports a failure", async () => {
    renderSettings(badFetch());
    await press(byText("Check connection"));
    expect(q('[data-testid="assistant-settings-error"]').textContent).toContain("401");
    expect(host.innerHTML).not.toContain(KEY);
  });

  it("a replacement key that fails the test request is not saved", async () => {
    renderSettings(badFetch());
    click(byText("Replace"));
    type(q('input[id$="-key"]'), NEW_KEY);
    await submit();
    expect(loadSetup()?.key).toBe(KEY);
    expect(q('[data-testid="assistant-settings-key-error"]')).toBeNull();
    expect(q('[data-testid="assistant-settings-error"]')).not.toBeNull();
  });

  it("a replacement key that passes is tested first, sent only to the provider, then saved", async () => {
    const f = renderSettings();
    click(byText("Replace"));
    type(q('input[id$="-key"]'), NEW_KEY);
    await submit();
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toBe("https://api.otari.ai/api/v1/chat/completions");
    expect(String(url)).not.toContain(NEW_KEY);
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${NEW_KEY}`);
    expect(loadSetup()?.key).toBe(NEW_KEY);
    expect(host.innerHTML).not.toContain(NEW_KEY);
    expect(q('[data-testid="assistant-settings-status"]').textContent).toContain("Saved");
  });

  it("an empty replacement key sends no request", async () => {
    const f = renderSettings();
    click(byText("Replace"));
    await submit();
    expect(f).not.toHaveBeenCalled();
    expect(q('[data-testid="assistant-settings-key-error"]')).not.toBeNull();
  });

  it("changing the model runs the test request with the saved key, then saves", async () => {
    const f = renderSettings();
    const model = q<HTMLSelectElement>('select[id$="-model"]');
    type(model, "__other__");
    type(q('input[aria-label="Model name"]'), "vendor/model-x");
    await submit();
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body)).model).toBe("vendor/model-x");
    expect(loadSetup()).toMatchObject({ model: "vendor/model-x", key: KEY });
  });

  it("a failed test keeps the old model", async () => {
    renderSettings(badFetch());
    type(q<HTMLSelectElement>('select[id$="-model"]'), "__other__");
    type(q('input[aria-label="Model name"]'), "vendor/model-x");
    await submit();
    expect(loadSetup()?.model).toBe("m");
  });

  it("switching provider requires a key for it and sends no request without one", async () => {
    const f = renderSettings();
    type(q<HTMLSelectElement>('select[id$="-provider"]'), "openrouter");
    await submit();
    expect(f).not.toHaveBeenCalled();
    expect(q('[data-testid="assistant-settings-key-error"]')).not.toBeNull();
    expect(loadSetup()?.providerId).toBe("otari");
  });

  it("Ask before every change is on by default and persists", () => {
    renderSettings();
    const sw = q<HTMLElement>('button[role="switch"]');
    expect(sw.getAttribute("aria-checked")).toBe("true");
    click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY)!)).toEqual({
      askBeforeChange: false,
    });
    // A reload: a fresh mount reads the stored value.
    act(() => root.unmount());
    root = createRoot(host);
    renderSettings();
    expect(q<HTMLElement>('button[role="switch"]').getAttribute("aria-checked")).toBe("false");
  });

  it("Back calls onBack", () => {
    const onBack = vi.fn();
    renderSettings(okFetch(), { onBack });
    click(q('[data-testid="assistant-settings-back"]'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("delete asks for confirmation; Cancel keeps everything", () => {
    const onDeleted = vi.fn();
    renderSettings(okFetch(), { onDeleted });
    click(byText("Delete key and settings"));
    expect(q('[data-testid="assistant-settings-confirm"]')).not.toBeNull();
    expect(loadSetup()).not.toBeNull();
    click(byText("Cancel"));
    expect(q('[data-testid="assistant-settings-confirm"]')).toBeNull();
    expect(loadSetup()?.key).toBe(KEY);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("confirmed delete empties both stores of the app and leaves the demo's entries alone", () => {
    for (const name of APP_STORAGE_KEYS) {
      localStorage.setItem(name, KEY);
      sessionStorage.setItem(name, KEY);
    }
    for (const name of DEMO_STORAGE_KEYS) {
      localStorage.setItem(name, "demo-value");
      sessionStorage.setItem(name, "demo-value");
    }
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    const onDeleted = vi.fn();
    renderSettings(okFetch(), { onDeleted });
    click(byText("Delete key and settings"));
    click(q('[data-testid="assistant-settings-confirm-delete"]'));
    expect(onDeleted).toHaveBeenCalledTimes(1);
    // Read the spies before this test reads the demo's entries itself.
    const demo = new Set<string>(DEMO_STORAGE_KEYS);
    for (const call of [...getItem.mock.calls, ...setItem.mock.calls, ...removeItem.mock.calls]) {
      expect(demo.has(String(call[0]))).toBe(false);
    }
    for (const name of APP_STORAGE_KEYS) {
      expect(localStorage.getItem(name)).toBeNull();
      expect(sessionStorage.getItem(name)).toBeNull();
    }
    for (const name of DEMO_STORAGE_KEYS) {
      expect(localStorage.getItem(name)).toBe("demo-value");
      expect(sessionStorage.getItem(name)).toBe("demo-value");
    }
  });

  it("never logs the key", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    renderSettings(badFetch());
    click(byText("Replace"));
    type(q('input[id$="-key"]'), NEW_KEY);
    await submit();
    await press(byText("Check connection"));
    for (const s of spies) {
      expect(JSON.stringify(s.mock.calls)).not.toContain(NEW_KEY);
      expect(JSON.stringify(s.mock.calls)).not.toContain(KEY);
    }
  });

  it("buttons are 44px and the screen renders in Lithuanian", () => {
    mount(
      createElement(AssistantSettings, { setup: saved, onBack: () => {}, onDeleted: () => {} }),
      "lt",
    );
    expect(host.textContent).toContain("Ištrinti raktą ir nustatymus");
    for (const b of host.querySelectorAll("button:not([role=switch])")) {
      expect(b.className).toMatch(/size-11|h-11/);
    }
  });
});

describe("settings layout and a11y (QA D1, D2, D4, D5)", () => {
  it("form children cannot shrink and the switch row is a 44px label target", () => {
    renderSettings();
    expect(q("form").className).toContain("[&>*]:shrink-0");
    const row = q('[data-testid="assistant-settings-ask-row"]');
    expect(row.tagName).toBe("LABEL");
    expect(row.className).toContain("min-h-11");
    expect(row.getAttribute("for")).toBe(q('button[role="switch"]').id);
    // Clicking the label text toggles the switch.
    click(row.querySelector("span span")!);
    expect(q('button[role="switch"]').getAttribute("aria-checked")).toBe("false");
    for (const name of ["Check connection", "Save"]) {
      const cls = byText(name).className;
      expect(cls).toContain("h-11");
      // flex-1 (basis 0) would collapse the height in the phone's column layout.
      expect(cls).toContain("shrink-0");
      expect(cls).toContain("sm:flex-1");
      expect(cls.split(/\s+/)).not.toContain("flex-1");
    }
  });

  it("Delete also clears the first-run hint flag and leaves the demo alone", () => {
    localStorage.setItem("gj-ai-hint-v1", "1");
    localStorage.setItem("nsweb-byok-key", "demo-value");
    renderSettings();
    click(byText("Delete key and settings"));
    click(q('[data-testid="assistant-settings-confirm-delete"]'));
    expect(localStorage.getItem("gj-ai-hint-v1")).toBeNull();
    expect(localStorage.getItem("nsweb-byok-key")).toBe("demo-value");
  });

  it("the masked key has an image role with its label", () => {
    renderSettings();
    const mask = q('[data-testid="assistant-settings-key-mask"]');
    expect(mask.getAttribute("role")).toBe("img");
    expect(mask.getAttribute("aria-label")).toContain("-key");
  });

  it("a missing new key moves focus to the key field once it is mounted", async () => {
    renderSettings();
    type(q<HTMLSelectElement>('select[id$="-provider"]'), "openrouter");
    await submit();
    expect(document.activeElement).toBe(q('input[id$="-key"]'));
  });

  it("Cancel and Esc return focus to the Delete button", () => {
    renderSettings();
    click(byText("Delete key and settings"));
    click(byText("Cancel"));
    expect(document.activeElement).toBe(byText("Delete key and settings"));
    click(byText("Delete key and settings"));
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(byText("Delete key and settings"));
  });

  it("Replace focuses the new key field", () => {
    renderSettings();
    click(byText("Replace"));
    expect(document.activeElement).toBe(q('input[id$="-key"]'));
  });
});

describe("settings inside the window", () => {
  function mockViewport(desktop: boolean) {
    window.matchMedia = ((query: string) => ({
      matches: query.includes("768") ? desktop : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  }
  const win = () => document.querySelector<HTMLElement>('[data-testid="assistant-window"]');
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));
  const gear = () =>
    document.querySelector<HTMLButtonElement>('[aria-label="Assistant settings"]')!;

  async function open() {
    mockViewport(true);
    mount(
      createElement(
        AssistantProvider,
        null,
        createElement(ChatButton, { hasActiveGarden: true }),
        createElement(AssistantWindowHost),
      ),
    );
    act(() =>
      document.querySelector<HTMLButtonElement>('[data-testid="assistant-button"]')!.click(),
    );
    for (let i = 0; i < 40 && !win(); i++) await settle();
  }

  it("gear opens settings, back returns to the same chat with the draft intact", async () => {
    await open();
    const input = () => win()!.querySelector<HTMLTextAreaElement>("textarea")!;
    type(input(), "half a sentence");
    act(() => gear().click());
    expect(win()!.querySelector('[data-testid="assistant-settings"]')).not.toBeNull();
    act(() =>
      win()!.querySelector<HTMLButtonElement>('[data-testid="assistant-settings-back"]')!.click(),
    );
    await settle();
    expect(win()!.querySelector('[data-testid="assistant-settings"]')).toBeNull();
    expect(input().value).toBe("half a sentence");
    expect(document.activeElement).toBe(gear());
  });

  it("deleting shows the setup screen and removes the key", async () => {
    await open();
    act(() => gear().click());
    act(() =>
      [...win()!.querySelectorAll("button")]
        .find((b) => b.textContent === "Delete key and settings")!
        .click(),
    );
    act(() =>
      win()!
        .querySelector<HTMLButtonElement>('[data-testid="assistant-settings-confirm-delete"]')!
        .click(),
    );
    await settle();
    expect(win()!.querySelector('[data-testid="assistant-setup"]')).not.toBeNull();
    expect(win()!.querySelector('[data-testid="assistant-settings"]')).toBeNull();
    expect(localStorage.getItem(SETUP_STORAGE_KEY)).toBeNull();
    expect(gear().disabled).toBe(true);
  });

  it("Esc during the delete confirmation cancels only the confirmation", async () => {
    await open();
    act(() => gear().click());
    act(() =>
      [...win()!.querySelectorAll("button")]
        .find((b) => b.textContent === "Delete key and settings")!
        .click(),
    );
    await settle();
    expect(win()!.querySelector('[data-testid="assistant-settings-confirm"]')).not.toBeNull();
    act(() => {
      // Cancelable, like a real key press, so the handler's preventDefault counts.
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    await settle();
    expect(win()).not.toBeNull();
    expect(win()!.querySelector('[data-testid="assistant-settings-confirm"]')).toBeNull();
    expect(win()!.querySelector('[data-testid="assistant-settings"]')).not.toBeNull();
    // A second Esc, with nothing to cancel, closes the window.
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(win()).toBeNull();
  });
});
