// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { PlanFirstRunHint } from "./plan-first-run-hint";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const tree = (show: boolean, onDismiss = () => {}, messages: typeof en = en, locale = "en") =>
  createElement(NextIntlClientProvider, {
    locale,
    messages,
    children: createElement(PlanFirstRunHint, { show, onDismiss }),
  });

const hint = () => container.querySelector("[data-testid=plan-first-run-hint]");

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("PlanFirstRunHint", () => {
  it("shows the copy in English and Lithuanian", async () => {
    await act(async () => root.render(tree(true)));
    expect(hint()?.textContent).toContain("Tap + to mark trees, beds and the greenhouse");
    await act(async () => root.render(tree(true, () => {}, lt as typeof en, "lt")));
    expect(hint()?.textContent).toContain("Bakstelėkite +");
  });

  it("renders nothing when not shown, but keeps the polite live region", async () => {
    await act(async () => root.render(tree(false)));
    expect(hint()).toBeNull();
    expect(container.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
  });

  it("is not in the server HTML, so returning users never see a flash", () => {
    const html = renderToString(tree(true));
    expect(html).not.toContain("plan-first-run-hint");
  });

  it("hydrates without a mismatch and then appears", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const el = document.createElement("div");
    el.innerHTML = renderToString(tree(true));
    document.body.appendChild(el);
    let r!: Root;
    await act(async () => {
      r = hydrateRoot(el, tree(true));
    });
    expect(errors).not.toHaveBeenCalled();
    expect(el.querySelector("[data-testid=plan-first-run-hint]")).not.toBeNull();
    await act(async () => r.unmount());
    el.remove();
    errors.mockRestore();
  });

  it("has a 44px dismiss button that works by click and by Escape", async () => {
    const onDismiss = vi.fn();
    await act(async () => root.render(tree(true, onDismiss)));
    const btn = container.querySelector("button")!;
    expect(btn.getAttribute("aria-label")).toBe("Dismiss the hint");
    expect(btn.className).toContain("size-11");
    await act(async () => {
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("leaves an Escape that belongs to an open dialog alone", async () => {
    const onDismiss = vi.fn();
    await act(async () => root.render(tree(true, onDismiss)));
    const dlg = document.createElement("div");
    dlg.setAttribute("role", "dialog");
    document.body.appendChild(dlg);
    await act(async () => {
      dlg.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onDismiss).not.toHaveBeenCalled();
    dlg.remove();
  });

  it("is not a modal", async () => {
    await act(async () => root.render(tree(true)));
    expect(container.querySelector('[role="dialog"], [aria-modal]')).toBeNull();
  });
});

describe("window Escape listener (QA)", () => {
  const esc = (target: EventTarget, prevent = false) => {
    const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    if (prevent) e.preventDefault();
    target.dispatchEvent(e);
  };

  it("ignores an Escape another handler already consumed", async () => {
    const onDismiss = vi.fn();
    await act(async () => root.render(tree(true, onDismiss)));
    await act(async () => esc(document.body, true));
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => esc(document.body));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("is removed on dismissal (show=false) and on unmount, with no leak across remounts", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const onDismiss = vi.fn();
    const keydown = (s: typeof add) => s.mock.calls.filter((c) => c[0] === "keydown").length;
    await act(async () => root.render(tree(true, onDismiss)));
    await act(async () => root.render(tree(false, onDismiss)));
    await act(async () => esc(document.body));
    expect(onDismiss).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) {
      await act(async () => root.render(tree(true, onDismiss)));
      await act(async () => root.render(tree(false, onDismiss)));
    }
    await act(async () => root.render(tree(true, onDismiss)));
    await act(async () => root.unmount());
    root = createRoot(container);
    expect(keydown(add)).toBe(keydown(remove));
    add.mockRestore();
    remove.mockRestore();
  });
});
