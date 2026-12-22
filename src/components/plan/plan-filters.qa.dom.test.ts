// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { PlanShell } from "./plan-shell";

const h = vi.hoisted(() => ({ mapMounts: 0 }));
vi.mock("@vis.gl/react-google-maps", async () => {
  const React = await import("react");
  return {
    APIProvider: (p: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, p.children),
    useApiLoadingStatus: () => "LOADED",
    useMap: () => null,
    Map: () => {
      React.useEffect(() => {
        h.mapMounts++;
      }, []);
      return React.createElement("div");
    },
  };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tree = () =>
  createElement(NextIntlClientProvider, {
    locale: "en",
    messages: en,
    children: createElement(PlanShell, {
      gardenId: "g1",
      center: { lat: 54.7, lng: 25.3 },
      zoom: 19,
      mapsConfig: { apiKey: "x" },
      kindCounts: { bed: 1, tree: 2 },
    }),
  });

describe("QA: hydration with stored prefs", () => {
  it("no hydration mismatch, and background:false never mounts the map", async () => {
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
    expect(h.mapMounts).toBe(0);
  });
});
