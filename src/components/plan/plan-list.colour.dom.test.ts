// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { FAMILY_COLOR_VAR } from "@/lib/plant-families";
import { PlanList } from "./plan-list";

vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
  };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// #241: the list row icon shows the colour the plan draws the bed in (family), not the kind colour.
it("a bed row is coloured by its family", async () => {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        children: createElement(PlanList, {
          objects: [
            {
              id: "b1",
              kind: "bed",
              name: "Carrots",
              family: "root",
              geometry: { type: "rect", x: 0, y: 0, w: 2, h: 1, rot: 0 },
            },
          ],
          gardenAreaM2: null,
        }),
      }),
    );
  });
  const icon = c.querySelector('a[href="/objects/b1"] svg') as SVGElement;
  expect(icon.style.color).toBe(FAMILY_COLOR_VAR.root);
  await act(async () => root.unmount());
  c.remove();
});
