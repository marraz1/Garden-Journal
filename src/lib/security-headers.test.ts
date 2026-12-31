import { describe, expect, it } from "vitest";
import { agentHeaders } from "./agent-hosting";
import {
  APP_CSP_ENFORCED,
  APP_CSP_REPORT_ONLY_IMAGES,
  APP_HEADERS_SOURCE,
  appSecurityHeaders,
} from "./security-headers";

// The rule actually handed to next.config; Next anchors the `:path(<regex>)` group to the whole path.
const rule = appSecurityHeaders()[0];
const match = /^\/:path\((.*)\)$/.exec(rule.source);
const applies = (pathname: string) => new RegExp(`^/${match![1]}$`).test(pathname);

describe("app security headers", () => {
  it("uses the exported source and has the expected shape", () => {
    expect(appSecurityHeaders()).toHaveLength(1);
    expect(rule.source).toBe(APP_HEADERS_SOURCE);
    expect(match).not.toBeNull();
  });

  it("has exactly the agreed policies", () => {
    expect(APP_CSP_ENFORCED).toBe("object-src 'none'; base-uri 'self'");
    expect(APP_CSP_REPORT_ONLY_IMAGES).toBe(
      "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://lh3.googleusercontent.com",
    );
    expect(rule.headers).toEqual([
      { key: "Content-Security-Policy", value: APP_CSP_ENFORCED },
      { key: "Content-Security-Policy-Report-Only", value: APP_CSP_REPORT_ONLY_IMAGES },
    ]);
  });

  it.each([
    "/",
    "/en/plan",
    "/plan",
    "/sign-in",
    "/agentx",
    "/agentx/y",
    "/agents-x/y",
    "/en/agent",
  ])("applies to %s", (p) => expect(applies(p)).toBe(true));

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
  });
});
