// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { PlanMapLayer } from "./plan-map-layer";

const view = { center: { lat: 54.7, lng: 25.3 }, zoom: 19 };

function render(props: Partial<Parameters<typeof PlanMapLayer>[0]>) {
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      children: createElement(
        PlanMapLayer,
        { showBackground: true, ...view, ...props },
        createElement("span", null, "OBJECTS"),
      ),
    }),
  );
}

describe("PlanMapLayer without a Maps API key", () => {
  it("renders objects and the no-map notice, no map, no veil", () => {
    const html = render({ config: null });
    expect(html).toContain("OBJECTS");
    expect(html).toContain(en.map.unavailableNotice);
    expect(html).not.toContain("map-veil");
  });
});

describe("PlanMapLayer with the background off", () => {
  it("renders only objects: no map, no veil, no notice", () => {
    const html = render({ showBackground: false, config: { apiKey: "test-not-real" } });
    expect(html).toContain("OBJECTS");
    expect(html).not.toContain(en.map.unavailableNotice);
    expect(html).not.toContain("map-veil");
  });
});

describe("Maps code isolation", () => {
  const dir = __dirname;
  it("PlanMapLayer only reaches Maps code through a dynamic import", () => {
    const src = readFileSync(path.join(dir, "plan-map-layer.tsx"), "utf8");
    expect(src).not.toMatch(/from ["']@vis\.gl\/react-google-maps["']/);
    expect(src).not.toMatch(/from ["']\.\/(map-scene|map-provider|google-map-background)["']/);
    expect(src).toMatch(/lazy\(\(\) => import\("\.\/map-scene"\)\)/);
  });
});

describe("messages", () => {
  it("map.unavailableNotice exists in both locales", () => {
    expect(lt.map.unavailableNotice).toBeTruthy();
    expect(en.map.unavailableNotice).toBeTruthy();
  });
});
