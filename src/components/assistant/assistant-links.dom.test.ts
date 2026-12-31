// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import type { ChatSnapshot } from "@/lib/assistant/conversation";
import { ConversationLog } from "./assistant-conversation";

/** AI-17: following a link in a reply reports the navigation (the phone sheet steps aside) and nothing else. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const REPLY =
  "[Tree on the plan](/en/plan?add=tree), [tasks](/en/tasks) and [site](https://example.com/x).";

function render(onNavigate?: () => void) {
  const snapshot: ChatSnapshot = {
    messages: [{ id: "m1", role: "assistant", kind: "text", text: REPLY, steps: [] }],
    busy: false,
    steps: [],
    pending: null,
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(ConversationLog, { snapshot, onNavigate }),
      }),
    ),
  );
  return container;
}

function click(el: Element, init: MouseEventInit = {}) {
  // jsdom has no navigation; swallow the default action after React has seen the click.
  const swallow = (e: Event) => e.preventDefault();
  document.addEventListener("click", swallow);
  act(() => {
    el.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  });
  document.removeEventListener("click", swallow);
}

describe("links in a reply keep the conversation (AI-17)", () => {
  it("renders the in-app paths as in-app links, with the locale prefix kept as is", () => {
    const c = render();
    const hrefs = [...c.querySelectorAll("a")]
      .filter((a) => !a.closest(`[data-testid="reply-links"]`))
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/en/plan?add=tree", "/en/tasks", "https://example.com/x"]);
    expect(c.querySelectorAll("a")[0].hasAttribute("target")).toBe(false);
  });

  it("an in-app link reports the navigation once; the message list is not re-created", () => {
    const onNavigate = vi.fn();
    const c = render(onNavigate);
    const log = c.querySelector('[role="log"]');
    click(c.querySelectorAll("a")[0]);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    // The same DOM node: the conversation view was not unmounted by the click.
    expect(c.querySelector('[role="log"]')).toBe(log);
    expect(c.textContent).toContain("Tree on the plan");
  });

  it("an external link, a modified click and a click on plain text do not report a navigation", () => {
    const onNavigate = vi.fn();
    const c = render(onNavigate);
    click(c.querySelectorAll("a")[2]);
    click(c.querySelectorAll("a")[1], { ctrlKey: true });
    click(c.querySelectorAll("a")[1], { metaKey: true });
    click(c.querySelector('[data-testid="assistant-message"]')!);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("works without a handler", () => {
    const c = render();
    expect(() => click(c.querySelectorAll("a")[0])).not.toThrow();
  });
});
