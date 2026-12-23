// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
// #219: the outline step is sized like the scale step, so Back/Next never sit under the tab bar.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/components/boundary/boundary-editor", () => ({ BoundaryEditor: () => null }));

import { OutlineStep } from "./outline-step";
import { WIZARD_ROOT, WIZARD_PANEL } from "./wizard-layout";

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(OutlineStep, {
          image: { previewUrl: "blob:plot", widthPx: 1000, heightPx: 800 },
          mpp: 0.05,
          ringPx: null,
          onRing: () => {},
          onBack: () => {},
          onNext: () => {},
        }),
      }),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("outline step layout (#219)", () => {
  it("uses the shared fit-between-the-bars sizing, not the old fixed one", () => {
    const panel = host.querySelector<HTMLElement>('[data-testid="outline-panel"]')!;
    const rootEl = panel.parentElement!;
    expect(rootEl.className).toContain(WIZARD_ROOT);
    expect(rootEl.className).not.toContain("min-h-[30rem]");
    expect(rootEl.className).not.toContain("9rem");
    expect(rootEl.className).toContain("min-h-0");
    expect(rootEl.className).toContain("landscape-short:flex-row");
    expect(panel.className).toBe(WIZARD_PANEL);
  });

  it("hides the step counter on short screens and pins Back/Next below the scroller", () => {
    const panel = host.querySelector<HTMLElement>('[data-testid="outline-panel"]')!;
    expect(panel.querySelector(".short\\:hidden")!.textContent).toContain("Step 3 of 4");
    const scroller = panel.firstElementChild!;
    expect(scroller.className).toContain("overflow-y-auto");
    const next = [...panel.querySelectorAll("button")].find((b) => b.textContent === "Next")!;
    expect(scroller.contains(next)).toBe(false);
  });
});
