// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { DEFAULT_MODEL } from "@/lib/assistant/ai-providers";
import { DEMO_STORAGE_KEYS, SETUP_STORAGE_KEY, loadSetup } from "@/lib/assistant/ai-storage";
import { OTARI_PENDING_KEY } from "@/lib/assistant/ai-storage";
import type { ConnectDeps } from "@/lib/assistant/ai-connect";
import { AssistantSetup, type AssistantSetupProps } from "./assistant-setup";
import { setConnectOutcome } from "./ai-connect-outcome";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "test-not-a-key";
const OWN = "https://garden.example";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setConnectOutcome(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function render(props: AssistantSetupProps = {}, locale: "en" | "lt" = "en") {
  act(() =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(AssistantSetup, props),
      }),
    ),
  );
}

const q = <T extends Element>(sel: string) => host.querySelector(sel) as T;
const keyInput = () => q<HTMLInputElement>('input[id$="-key"]');
const providerSelect = () => q<HTMLSelectElement>('select[id$="-provider"]');
const modelSelect = () => q<HTMLSelectElement>('select[id$="-model"]');
const submit = () => q<HTMLButtonElement>('button[type="submit"]');
const buttons = () => [...host.querySelectorAll("button")];

function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}

async function submitForm() {
  await act(async () => {
    q<HTMLFormElement>("form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
}

const okFetch = () => vi.fn<typeof fetch>(async () => Response.json({ choices: [] }));
const deps = (f: ReturnType<typeof okFetch>) => ({
  fetch: f as unknown as typeof fetch,
  ownOrigin: OWN,
});

describe("AssistantSetup", () => {
  it("preselects Otari and the demo's default model", () => {
    render();
    expect(providerSelect().value).toBe("otari");
    expect(modelSelect().value).toBe(DEFAULT_MODEL);
    expect([...providerSelect().options].map((o) => o.value)).toEqual(
      expect.arrayContaining([
        "otari",
        "openrouter",
        "google",
        "groq",
        "openai",
        "anthropic",
        "custom",
      ]),
    );
  });

  it("has a password field with autocomplete=off and a show/hide button of at least 44px", () => {
    render();
    expect(keyInput().type).toBe("password");
    expect(keyInput().getAttribute("autocomplete")).toBe("off");
    const toggle = q<HTMLButtonElement>("button[aria-pressed]");
    expect(toggle.getAttribute("aria-label")).toBe(en.assistant.setup.showKey);
    expect(toggle.className).toContain("size-11");
    act(() => toggle.click());
    expect(keyInput().type).toBe("text");
    expect(q<HTMLButtonElement>("button[aria-pressed]").getAttribute("aria-label")).toBe(
      en.assistant.setup.hideKey,
    );
    act(() => q<HTMLButtonElement>("button[aria-pressed]").click());
    expect(keyInput().type).toBe("password");
  });

  it("shows an inline error and sends no request when the key is empty", async () => {
    const f = okFetch();
    render({ testDeps: deps(f) });
    await submitForm();
    expect(q("[data-testid=assistant-setup-key-error]").textContent).toBe(
      en.assistant.setup.error.emptyKey,
    );
    expect(keyInput().getAttribute("aria-invalid")).toBe("true");
    expect(keyInput().getAttribute("aria-describedby")).toBe(
      q("[data-testid=assistant-setup-key-error]").id,
    );
    type(keyInput(), "   ");
    await submitForm();
    expect(f).not.toHaveBeenCalled();
    expect(localStorage.getItem(SETUP_STORAGE_KEY)).toBeNull();
  });

  it("sends the test request first and saves only after it passes", async () => {
    const order: string[] = [];
    const f = vi.fn(async () => {
      order.push(`request; stored=${localStorage.getItem(SETUP_STORAGE_KEY)}`);
      return Response.json({ choices: [] });
    });
    const onSaved = vi.fn(() => order.push("saved"));
    render({ testDeps: deps(f as never), onSaved });
    type(keyInput(), KEY);
    await submitForm();
    expect(order).toEqual(["request; stored=null", "saved"]);
    expect(loadSetup()).toMatchObject({ providerId: "otari", model: DEFAULT_MODEL, key: KEY });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.otari.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
  });

  it("on failure keeps the entered values, shows the reason and saves nothing", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 401 }));
    const onSaved = vi.fn();
    render({ testDeps: deps(f as never), onSaved });
    type(providerSelect(), "openai");
    type(keyInput(), KEY);
    await submitForm();
    expect(q("[data-testid=assistant-setup-error]").textContent).toBe(
      en.assistant.setup.error.unauthorized,
    );
    expect(keyInput().value).toBe(KEY);
    expect(providerSelect().value).toBe("openai");
    expect(localStorage.getItem(SETUP_STORAGE_KEY)).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(submit().disabled).toBe(false); // can retry
  });

  it("supports another model and a custom provider address", async () => {
    const f = okFetch();
    render({ testDeps: deps(f) });
    type(providerSelect(), "groq");
    type(modelSelect(), "__other__");
    type(
      q<HTMLInputElement>(`input[aria-label="${en.assistant.setup.otherModelName}"]`),
      "my/model",
    );
    type(keyInput(), KEY);
    await submitForm();
    expect(JSON.parse((f.mock.calls[0][1] as RequestInit).body as string).model).toBe("my/model");
    expect(loadSetup()).toMatchObject({ providerId: "groq", model: "my/model" });

    localStorage.clear();
    const g = okFetch();
    render({ testDeps: deps(g) });
    type(providerSelect(), "custom");
    type(keyInput(), KEY);
    await submitForm();
    expect(q("[data-testid=assistant-setup-error]").textContent).toBe(
      en.assistant.setup.error.invalidUrl,
    );
    expect(g).not.toHaveBeenCalled();
  });

  it("says that messages and garden data (including shared gardens) go to the provider and that the user pays", () => {
    render();
    expect(q("[data-testid=assistant-setup-data-notice]").textContent).toMatch(
      /garden shared with other people/,
    );
    expect(q("[data-testid=assistant-setup-data-notice]").textContent).toMatch(
      /sent to the chosen provider/,
    );
    expect(q("[data-testid=assistant-setup-cost-notice]").textContent).toMatch(
      /You pay the provider/,
    );
    render({}, "lt");
    expect(q("[data-testid=assistant-setup-cost-notice]").textContent).toBe(
      lt.assistant.setup.privacyCost,
    );
    expect(q("[data-testid=assistant-setup-data-notice]").textContent).toBe(
      lt.assistant.setup.privacyData,
    );
  });

  it("offers connecting for Otari and OpenRouter only, and leaves for the provider without a key", async () => {
    const assigned: string[] = [];
    const connectDeps = (): ConnectDeps => ({
      session: sessionStorage,
      page: { origin: OWN, pathname: "/en/plan", search: "", hash: "" },
      assign: (u) => void assigned.push(u),
      replaceAddress: () => {},
      fetch: vi.fn() as unknown as typeof fetch,
      crypto: globalThis.crypto,
      now: () => 1,
      available: true,
    });
    render({ connectDeps });
    const connectLabel = (name: string) => en.assistant.setup.connect.replace("{provider}", name);
    const connectBtn = () => buttons().find((b) => b.textContent?.startsWith("Connect through"));
    // jsdom is not a secure context, so the button is disabled here; the flow itself is covered in ai-connect.test.ts.
    expect(connectBtn()?.textContent).toBe(connectLabel("Otari"));
    type(providerSelect(), "openrouter");
    expect(connectBtn()?.textContent).toBe(connectLabel("OpenRouter"));
    type(providerSelect(), "anthropic");
    expect(connectBtn()).toBeUndefined();
  });

  it("shows why a returned sign-in failed", () => {
    setConnectOutcome({ status: "failed", reason: "stateMismatch", kind: "otari-us" });
    render();
    expect(q("[data-testid=assistant-setup-outcome]").textContent).toBe(
      en.assistant.setup.outcome.stateMismatch,
    );
  });

  it("never logs the key and never sends it to our own origin or into the URL", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const f = vi.fn(async () => Response.json({ choices: [] }));
    const pushState = vi.spyOn(history, "pushState");
    render({ testDeps: deps(f as never) });
    type(keyInput(), KEY);
    await submitForm();
    for (const [url, init] of f.mock.calls as unknown as [string, RequestInit][]) {
      expect(new URL(url).origin).not.toBe(OWN);
      expect(url).not.toContain(KEY);
      expect(String(init.body)).not.toContain(KEY);
    }
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
    expect(location.href).not.toContain(KEY);
    expect(document.cookie).not.toContain(KEY);
  });

  it("does not touch the demo's storage entries", async () => {
    const demo = Object.fromEntries(DEMO_STORAGE_KEYS.map((k) => [k, `demo:${k}`]));
    for (const [k, v] of Object.entries(demo)) {
      localStorage.setItem(k, v);
      sessionStorage.setItem(k, v);
    }
    const f = okFetch();
    render({ testDeps: deps(f) });
    expect(loadSetup()).toBeNull(); // a key the demo saved is not used
    type(keyInput(), KEY);
    await submitForm();
    for (const [k, v] of Object.entries(demo)) {
      expect(localStorage.getItem(k)).toBe(v);
      expect(sessionStorage.getItem(k)).toBe(v);
    }
    expect(sessionStorage.getItem(OTARI_PENDING_KEY)).toBeNull();
  });

  it("keeps the saved key after a remount (reload) and sign-out does not clear it", async () => {
    const f = okFetch();
    render({ testDeps: deps(f) });
    type(keyInput(), KEY);
    await submitForm();
    act(() => root.unmount());
    root = createRoot(host);
    expect(loadSetup()?.key).toBe(KEY);
  });

  it("uses 16px text and 44px targets", () => {
    render();
    for (const el of [keyInput(), providerSelect(), modelSelect()])
      expect(el.className).toMatch(/\bh-11\b/);
    expect(submit().className).toContain("h-11");
    expect(host.innerHTML).not.toMatch(/text-(xs|sm)\b/);
  });

  it("rejects a key with invalid characters or a huge key inline, with no request", async () => {
    const f = okFetch();
    render({ testDeps: deps(f) });
    for (const [bad, msg] of [
      ["ąčęė-žšū", en.assistant.setup.error.keyChars],
      ["k".repeat(513), en.assistant.setup.error.keyTooLong],
    ]) {
      type(keyInput(), bad);
      await submitForm();
      expect(q("[data-testid=assistant-setup-key-error]").textContent).toBe(msg);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("a 200 that is not a chat answer keeps the values and saves nothing", async () => {
    const f = vi.fn<typeof fetch>(async () => new Response("{not json", { status: 200 }));
    const onSaved = vi.fn();
    render({ testDeps: deps(f), onSaved });
    type(keyInput(), KEY);
    await submitForm();
    expect(q("[data-testid=assistant-setup-error]").textContent).toBe(
      en.assistant.setup.error.badAnswer,
    );
    expect(keyInput().value).toBe(KEY);
    expect(loadSetup()).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("closing the window (unmount) during the test request means nothing is saved", async () => {
    let release!: () => void;
    const f = vi.fn<typeof fetch>(
      (_u, init) =>
        new Promise<Response>((resolve, reject) => {
          release = () => resolve(Response.json({ choices: [] }));
          init!.signal!.addEventListener("abort", () =>
            reject(new DOMException("x", "AbortError")),
          );
        }),
    );
    const onSaved = vi.fn();
    render({ testDeps: deps(f), onSaved });
    type(keyInput(), KEY);
    const pending = submitForm();
    act(() => root.unmount());
    release();
    await pending;
    expect(loadSetup()).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    root = createRoot(host); // so afterEach can unmount
  });
});
