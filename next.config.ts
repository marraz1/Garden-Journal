import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      // Vercel Blob store for progress photos.
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
      // Google account avatars.
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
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
    ];
  },
};

export default withNextIntl(nextConfig);
