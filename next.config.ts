import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import {
  agentHeaders,
  agentRedirects,
  agentRewrites,
  trailingSlashRedirects,
} from "./src/lib/agent-hosting";
import { appSecurityHeaders } from "./src/lib/security-headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // See trailingSlashRedirects(): lets /agent/ return 200 instead of 308.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [...agentRedirects(), ...trailingSlashRedirects()];
  },
  images: {
    remotePatterns: [
      // Vercel Blob store for progress photos.
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
      // Google account avatars.
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  async rewrites() {
    return agentRewrites();
  },
  async headers() {
    return [
      {
        // The manifest locale is negotiated from the NEXT_LOCALE cookie and
        // Accept-Language (src/app/manifest.ts), so no shared cache may reuse
        // one language's copy for another.
        source: "/manifest.webmanifest",
        headers: [
          { key: "Vary", value: "Cookie, Accept-Language" },
          { key: "Cache-Control", value: "private, no-cache" },
        ],
      },
      ...agentHeaders(),
      // Not for /agent/*; see src/lib/security-headers.ts.
      ...appSecurityHeaders(),
    ];
  },
};

export default withNextIntl(nextConfig);
