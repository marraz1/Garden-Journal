import type { HeaderRule } from "./agent-hosting";

/**
 * Response headers for the app (AI-13). The decision and its limits are written up in
 * docs/decisions/ai-13-content-security-policy.md; read it before widening this.
 *
 * Enforced: only directives that cannot break a page that does not use them.
 * Report-only: an image policy, so a regression (or a reply that sneaks an image in) shows up in
 * the console without ever blocking the app. Nothing here limits `script-src` or `connect-src`:
 * the first needs per-request nonces, the second must allow the user's own AI provider.
 */
export const APP_CSP_ENFORCED = "object-src 'none'; base-uri 'self'";

export const APP_CSP_REPORT_ONLY_IMAGES =
  "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://lh3.googleusercontent.com";

/**
 * Next anchors the pattern to the whole path. The lookahead leaves the public static agent site
 * (`/agent`, `/agent/*`) exactly as it was served before: its pages and the sandbox worker carry
 * their own policy, and the demo must not change. `/agentx` is not part of it and is included.
 */
export const APP_HEADERS_SOURCE = "/:path((?!agent(?:/|$)).*)";

export function appSecurityHeaders(): HeaderRule[] {
  return [
    {
      source: APP_HEADERS_SOURCE,
      headers: [
        { key: "Content-Security-Policy", value: APP_CSP_ENFORCED },
        { key: "Content-Security-Policy-Report-Only", value: APP_CSP_REPORT_ONLY_IMAGES },
      ],
    },
  ];
}
