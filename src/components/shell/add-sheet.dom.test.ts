// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { AddSheetMode } from "@/lib/add-sheet";
import { AddSheet } from "./add-sheet";

const h = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: h.push }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let onOpenChange: Mock<(open: boolean) => void>;

function render(mode: AddSheetMode, messages: typeof en = en, locale = "en") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        children: createElement(AddSheet, { open: true, onOpenChange, mode }),
      }),
    );
  });
}

const q = (sel: string) => document.body.querySelector<HTMLElement>(sel);
const byText = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>("button")].find((b) =>
    b.textContent?.includes(text),
  );
const click = (el: HTMLElement | undefined) => act(() => el?.click());

beforeEach(() => {
  h.push.mockReset();
  onOpenChange = vi.fn<(open: boolean) => void>();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AddSheet", () => {
  it("mark mode: labelled dialog, 6 primary chips, 5 hidden more chips, task and entry", () => {
    render("mark");
    const dialog = q('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(dialog!.getAttribute("aria-labelledby")!)?.textContent).toBe(
      "What to mark?",
    );
    expect(q("[data-testid=add-sheet-types]")?.querySelectorAll("button")).toHaveLength(6);
    const more = q("[data-testid=add-sheet-more]");
    expect(more?.hidden).toBe(true);
    expect(more?.querySelectorAll("button")).toHaveLength(5);
    expect(byText("New task")).toBeTruthy();
    expect(byText("New entry")).toBeTruthy();
    expect(byText("New object on plan")).toBeUndefined();
  });

  it("mark mode: More types toggles and exposes aria-expanded", () => {
    render("mark");
    const toggle = byText("More types")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    click(toggle);
    expect(q("[data-testid=add-sheet-more]")?.hidden).toBe(false);
    expect(byText("Fewer types")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("picking a type closes and navigates with the pending intent", () => {
    render("mark");
    click(q("[data-kind=tree]") ?? undefined);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(h.push).toHaveBeenCalledWith("/plan?add=tree");
  });

  it("a more-type also hands off", () => {
    render("mark");
    click(q("[data-kind=hedge]") ?? undefined);
    expect(h.push).toHaveBeenCalledWith("/plan?add=hedge");
  });

  it("new task and new entry navigate to the existing forms", () => {
    render("mark");
    click(byText("New task"));
    click(byText("New entry"));
    expect(h.push).toHaveBeenNthCalledWith(1, "/tasks?new=1");
    expect(h.push).toHaveBeenNthCalledWith(2, "/progress?new=1");
  });

  it("add mode: three actions, no chips until New object on plan, then back", () => {
    render("add");
    expect(q("[data-testid=add-sheet-types]")).toBeNull();
    expect(byText("New task")).toBeTruthy();
    expect(byText("New entry")).toBeTruthy();
    click(byText("New object on plan"));
    expect(q("[data-testid=add-sheet-types]")?.querySelectorAll("button")).toHaveLength(6);
    expect(byText("New task")).toBeUndefined();
    click(q("[data-kind=bush]") ?? undefined);
    expect(h.push).toHaveBeenCalledWith("/plan?add=bush");

    click(q('button[aria-label="Back"]') ?? undefined);
  });

  it("legacy mode: old three actions, bed goes to /plan?new=1, no type chips", () => {
    render("legacy");
    expect(q("[data-kind]")).toBeNull();
    click(byText("New bed"));
    expect(h.push).toHaveBeenCalledWith("/plan?new=1");
  });

  it("hidden mode renders nothing", () => {
    render("hidden");
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("closes on Escape", () => {
    render("mark");
    act(() => {
      q('[role="dialog"]')?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("close button closes", () => {
    render("mark");
    click(q('button[aria-label="Close"]') ?? undefined);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("on the plan the backdrop stops above the attribution strip; elsewhere it is full", () => {
    render("mark");
    expect(q("[data-testid=add-sheet-overlay]")?.className).toContain("bottom-[calc(7.75rem");
    render("add");
    expect(q("[data-testid=add-sheet-overlay]")?.className).toContain("bottom-0");
  });

  it("renders Lithuanian copy", () => {
    render("mark", lt as unknown as typeof en, "lt");
    expect(q('[role="dialog"]')?.textContent).toContain("Ką pažymėti?");
    expect(byText("Medis")).toBeTruthy();
  });

  it("gives every control a 44px touch target", () => {
    render("mark");
    for (const b of document.body.querySelectorAll("button")) {
      expect(b.className).toMatch(/min-h-11|size-11/);
    }
  });

  it("returns focus to the opener when it closes", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    const ref = { current: opener };
    const renderOpen = (open: boolean) =>
      act(() => {
        root.render(
          createElement(NextIntlClientProvider, {
            locale: "en",
            messages: en,
            children: createElement(AddSheet, {
              open,
              onOpenChange,
              mode: "mark",
              returnFocusRef: ref,
            }),
          }),
        );
      });
    renderOpen(true);
    expect(document.activeElement).not.toBe(opener);
    renderOpen(false);
    // Radix restores focus on a timer after the content unmounts.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
