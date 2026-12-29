/**
 * Hosting rules for the public, static agent site under `public/agent/`.
 *
 * Kept free of Next imports so next.config.ts can load it and unit tests can
 * assert on it directly. Spec: app_requirements/agentic-web-challenge-implementation.md
 * sections 5.4 and 7.
 */

export type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

export type RewriteRule = { source: string; destination: string };

const CORS_ANY_ORIGIN = [{ key: "Access-Control-Allow-Origin", value: "*" }];

/** Locks the sandbox worker down: it may run blob: scripts and nothing else. */
export const SANDBOX_WORKER_CSP =
  "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * Discovery files other agentic sites and the conformance check read
 * cross-origin. The `.well-known` names depend on the manifest's
 * `protocol_name`, so the pattern covers any `*.json` in that folder.
 */
export const AGENT_CORS_SOURCES = [
  "/agent/agent-manifest.json",
  "/agent/:network.network.json",
  "/agent/links.json",
  "/agent/agent-mcp.json",
  "/agent/.well-known/:file.json",
] as const;

/**
 * `bridge/*` is deliberately absent from every rule below: the action bridge
 * is embedded in an iframe by caller sites, so it must never receive
 * X-Frame-Options or frame-ancestors, and nothing here adds any.
 */
export function agentHeaders(): HeaderRule[] {
  return [
    ...AGENT_CORS_SOURCES.map((source) => ({ source, headers: CORS_ANY_ORIGIN })),
    {
      source: "/agent/runtime/sandbox-worker.js",
      headers: [{ key: "Content-Security-Policy", value: SANDBOX_WORKER_CSP }],
    },
  ];
}

/**
 * Next does not serve `index.html` for a bare folder, so map the folder URL to
 * it. Rewrites run after the filesystem check, so real files are unaffected.
 */
export function agentRewrites(): RewriteRule[] {
  return [{ source: "/agent/", destination: "/agent/index.html" }];
}

/**
 * Bare `/agent` must not serve the page itself: its relative URLs
 * (`./style.css`, `./ui.js`) would resolve against `/` and 404. Redirect to
 * the folder URL with a 308 (`permanent: true`). Next appends an optional trailing slash to every
 * source, so the `(?!/)` lookahead is what keeps `/agent/` out (without it the
 * rule matches `/agent/` and loops). With it, `/agent/` (served by the rewrite) never loops, and
 * `/agentx` is untouched. Next carries the query string over.
 */
export function agentRedirects(): { source: string; destination: string; permanent: boolean }[] {
  return [{ source: "/:path(agent(?!/))", destination: "/agent/", permanent: true }];
}

/**
 * `skipTrailingSlashRedirect` is on so `/agent/` can serve the page directly
 * (the default 308 to `/agent` would break the page's relative URLs); `/agent` itself redirects the other way via agentRedirects(). This
 * restores the default redirect for every other path, so the main app and
 * API routes behave exactly as before. Query strings are carried over by Next.
 * The negative lookahead keeps `/agent` and `/agent/*` out, but not `/agentx/`.
 */
export function trailingSlashRedirects(): {
  source: string;
  destination: string;
  permanent: boolean;
}[] {
  return [{ source: "/:path((?!agent(?:/|$)).+)/", destination: "/:path", permanent: true }];
}
