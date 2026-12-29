import { describe, expect, it, vi } from "vitest";
import {
  agentHeaders,
  agentRedirects,
  agentRewrites,
  SANDBOX_WORKER_CSP,
  trailingSlashRedirects,
} from "./agent-hosting";
import { config } from "@/proxy";

// Only `config` is under test; stub the runtime imports of src/proxy.ts.
vi.mock("next-intl/middleware", () => ({ default: () => () => undefined }));
vi.mock("next/server", () => ({ NextResponse: {} }));

/** Mirrors how Next anchors a proxy matcher regex to the request path. */
function proxyRuns(pathname: string): boolean {
  return config.matcher.some((m) => new RegExp(`^${m}$`).test(pathname));
}

/**
 * Minimal stand-in for Next's path-to-regexp: supports the only syntax these
 * sources use, a `:name` segment parameter matching one path segment. The real
 * matching is exercised by the manual next build/start check.
 */
function sourceToRegExp(source: string): RegExp {
  const body = source
    .split(/(:\w+)/)
    .map((part) => (part.startsWith(":") ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${body}$`);
}

/** Header rules whose `source` pattern matches the path, as Next resolves them. */
function headersFor(pathname: string) {
  return agentHeaders()
    .filter((rule) => sourceToRegExp(rule.source).test(pathname))
    .flatMap((rule) => rule.headers);
}

describe("proxy matcher", () => {
  it.each(["/agent", "/agent/", "/agent/x", "/agent/bridge/", "/agent/garden_care"])(
    "skips %s",
    (p) => expect(proxyRuns(p)).toBe(false),
  );

  it.each(["/agents-x", "/agent-x", "/agentx/y", "/en/agent", "/plan/agent"])(
    "still runs for %s (only /agent and /agent/* are public)",
    (p) => expect(proxyRuns(p)).toBe(true),
  );

  it.each(["/", "/en", "/en/plan", "/plan", "/sign-in", "/join/abc", "/gardens/1/beds"])(
    "still runs for existing route %s",
    (p) => expect(proxyRuns(p)).toBe(true),
  );

  it.each([
    "/api/auth/session",
    "/api/anything",
    "/_next/static/chunk.js",
    "/_vercel/insights",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/icons/a.png",
  ])("still skips %s", (p) => expect(proxyRuns(p)).toBe(false));
});

describe("agent rewrites", () => {
  it("serves index.html for /agent/ only (bare /agent redirects instead)", () => {
    expect(agentRewrites()).toEqual([{ source: "/agent/", destination: "/agent/index.html" }]);
  });
});

describe("agent redirect (bare /agent would break the page's relative assets)", () => {
  it("is one permanent (308) redirect from /agent to /agent/", () => {
    expect(agentRedirects()).toEqual([
      { source: "/:path(agent(?!/))", destination: "/agent/", permanent: true },
    ]);
  });

  it("matches only the slashless path, never /agent/ or lookalikes", () => {
    const [rule] = agentRedirects();
    const inner = /^\/:path\((.+)\)$/.exec(rule.source)![1];
    const matches = (p: string) => new RegExp(`^/(${inner})(?:/)?$`).test(p); // Next adds the optional slash
    expect(matches("/agent")).toBe(true);
    for (const p of ["/agent/", "/agentx", "/agents-x", "/en/agent", "/agent/x"]) {
      expect(matches(p)).toBe(false);
    }
  });
});

describe("agent headers", () => {
  const cors = { key: "Access-Control-Allow-Origin", value: "*" };

  it.each([
    "/agent/agent-manifest.json",
    "/agent/garden_care.network.json",
    "/agent/links.json",
    "/agent/agent-mcp.json",
    "/agent/.well-known/nsdeploy.json",
    "/agent/.well-known/nsdeploy-agent.json",
  ])("sends CORS * on %s", (p) => expect(headersFor(p)).toContainEqual(cors));

  it("sends the sandbox-worker CSP exactly", () => {
    expect(SANDBOX_WORKER_CSP).toBe(
      "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
    );
    expect(headersFor("/agent/runtime/sandbox-worker.js")).toEqual([
      { key: "Content-Security-Policy", value: SANDBOX_WORKER_CSP },
    ]);
  });

  it.each([
    "/agent/bridge/action-bridge.html",
    "/agent/bridge/bridge-actions.js",
    "/agent/bridge/",
  ])("adds no headers at all on %s (no frame blocking, no CORS)", (p) =>
    expect(headersFor(p)).toEqual([]),
  );

  it.each([
    "/",
    "/en",
    "/plan",
    "/api/auth/session",
    "/manifest.webmanifest",
    "/links.json",
    "/agent-manifest.json",
    "/agentx/links.json",
    "/agent/index.html",
    "/agent/runtime/agent-runner.js",
    "/agent/other/links.json",
  ])("adds no agent headers on %s", (p) => expect(headersFor(p)).toEqual([]));

  it("never configures frame-blocking headers", () => {
    const all = JSON.stringify(agentHeaders()).toLowerCase();
    expect(all).not.toContain("x-frame-options");
    expect(all).not.toContain("frame-ancestors");
  });
});

describe("trailing-slash redirect (replaces Next's default so /agent/ can return 200)", () => {
  // `:path(<re>)` + literal slashes, as in the single rule's source.
  const [rule] = trailingSlashRedirects();
  const re = /^\/:path\((.+)\)\/$/.exec(rule.source);
  const redirects = (p: string) => new RegExp(`^/(${re![1]})/$`).test(p);

  it("is a single permanent redirect that drops the slash", () => {
    expect(re).not.toBeNull();
    expect(rule).toMatchObject({ destination: "/:path", permanent: true });
  });

  it.each([
    "/plan/",
    "/en/",
    "/en/plan/",
    "/api/auth/session/",
    "/agentx/",
    "/agents-x/",
    "/en/agent/",
  ])("redirects %s as before", (p) => expect(redirects(p)).toBe(true));

  it.each(["/agent/", "/agent/bridge/", "/agent/x/"])("leaves %s alone", (p) =>
    expect(redirects(p)).toBe(false),
  );
});
