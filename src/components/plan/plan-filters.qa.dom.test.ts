// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { PlanShell } from "./plan-shell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tree = () =>
  createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(PlanShell, {
      gardenId: "g1",
      image: {
        src: "https://abc123.public.blob.vercel-storage.com/backgrounds/u1/plan.jpg",
        widthPx: 2000,
        heightPx: 1500,
        mpp: 0.05,
      },
      kindCounts: { bed: 1, tree: 2 },
    }),
  });

describe("QA: hydration with stored prefs", () => {
  it("no hydration mismatch, and background:false hides the picture", async () => {
    window.localStorage.setItem(
      "gj:plan:g1",
      JSON.stringify({ background: false, hiddenKinds: ["tree", "bogus", "lawn"] }),
    );
    const html = renderToString(tree()); // server: no storage
    const el = document.createElement("div");
    el.innerHTML = html;
    document.body.appendChild(el);
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(el, tree(), { onRecoverableError: (e) => errors.push(e) });
    });
    for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(errors).toEqual([]);
    const trees = [...el.querySelectorAll("button[aria-pressed]")].find((b) =>
      b.textContent?.startsWith("Trees"),
    );
    expect(trees?.getAttribute("aria-pressed")).toBe("false");
    expect(el.querySelector<HTMLElement>("[data-testid=image-background]")!.style.display).toBe(
      "none",
    );
  });
});
