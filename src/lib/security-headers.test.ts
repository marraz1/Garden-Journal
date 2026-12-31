import { describe, expect, it } from "vitest";
import { agentHeaders } from "./agent-hosting";
import {
  APP_CSP_ENFORCED,
  APP_CSP_REPORT_ONLY_IMAGES,
  APP_HEADERS_SOURCE,
  appSecurityHeaders,
} from "./security-headers";

// The source is `/:path(<regex>)`; Next matches the regex against the whole path after the slash.
const inner = APP_HEADERS_SOURCE.slice("/:path(".length, -1);
const applies = (pathname: string) => new RegExp(`^/${inner}$`).test(pathname);

describe("app security headers", () => {
  it.each(["/", "/en/plan", "/plan", "/sign-in", "/agentx", "/agents-x/y", "/en/agent"])(
    "applies to %s",
    (p) => expect(applies(p)).toBe(true),
  );

  it.each(["/agent", "/agent/", "/agent/index.html", "/agent/runtime/engine.js", "/agent/bridge/"])(
    "leaves %s untouched",
    (p) => expect(applies(p)).toBe(false),
  );

  it("never restricts scripts or the model connection, and never sets frame rules", () => {
    for (const value of [APP_CSP_ENFORCED, APP_CSP_REPORT_ONLY_IMAGES]) {
      expect(value).not.toMatch(/script-src|default-src|connect-src|frame-ancestors|form-action/);
    }
  });

  it("does not collide with the agent worker policy", () => {
    expect(agentHeaders().some((r) => r.source === APP_HEADERS_SOURCE)).toBe(false);
    expect(appSecurityHeaders()[0].headers.map((h) => h.key)).toEqual([
      "Content-Security-Policy",
      "Content-Security-Policy-Report-Only",
    ]);
  });
});
