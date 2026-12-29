// @vitest-environment jsdom
// next-intl types require `children` in the provider props; createElement overloads cannot express that.
/* eslint-disable react/no-children-prop */
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
import { AGENT_DEMO_PATH, AgentDemoLink } from "./agent-demo-link";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(locale: "en" | "lt") {
  act(() =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(AgentDemoLink),
      }),
    ),
  );
  return host.querySelector("a") as HTMLAnchorElement;
}

describe("AgentDemoLink", () => {
  it("is a plain anchor to /agent/ with no locale prefix, in either locale", () => {
    for (const locale of ["en", "lt"] as const) {
      const a = render(locale);
      expect(a.getAttribute("href")).toBe("/agent/");
      expect(AGENT_DEMO_PATH).toBe("/agent/");
      expect(a.target).toBe("");
    }
  });

  it("uses the translated label", () => {
    expect(render("en").textContent).toBe("Try the AI demo");
    expect(render("lt").textContent).toBe(lt.agentDemo.link);
    expect(lt.agentDemo.link).not.toBe(en.agentDemo.link);
  });

  it("keeps a 44px touch target, 16px text and works in dark mode via theme tokens", () => {
    const cls = render("en").className;
    expect(cls).toContain("h-11");
    expect(cls).toContain("text-base");
    // Only semantic tokens (no hard-coded colours) so dark mode follows the theme.
    expect(cls).not.toMatch(/\b(bg|text|border)-(white|black|\[#)/);
  });
});

describe("entry points", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

  it("is offered on the sign-in and sign-up pages", () => {
    expect(read("../app/[locale]/sign-in/page.tsx")).toContain("<AgentDemoLink />");
    expect(read("../app/[locale]/sign-up/page.tsx")).toContain("<AgentDemoLink />");
  });

  it("is offered in the signed-in profile menu as a plain anchor", () => {
    const src = read("./shell/profile-menu.tsx");
    expect(src).toContain("<a href={AGENT_DEMO_PATH}>");
    expect(src).not.toMatch(/router\.push\(["'`]\/agent/);
  });
});
