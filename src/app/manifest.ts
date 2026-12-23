import type { MetadataRoute } from "next";
import { cookies, headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { negotiateLocale } from "@/i18n/negotiate";
import { routing } from "@/i18n/routing";

// Installable to the home screen. No offline service worker in v1 — the spec
// keeps offline support for a later phase.
//
// The manifest lives at a fixed URL with no locale segment (and the proxy
// skips it), so the locale is negotiated from the request: the NEXT_LOCALE
// cookie, then Accept-Language, then the default (Lithuanian). next-intl only
// writes the cookie when the locale differs from what Accept-Language would
// pick, so an English browser on /en never gets one; the header covers that.
// The response therefore varies by Cookie and Accept-Language. It is dynamic
// (not cached by Next); do not add shared caching without a matching Vary.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const locale = negotiateLocale(
    (await cookies()).get("NEXT_LOCALE")?.value,
    (await headers()).get("accept-language"),
  );
  const [common, meta] = await Promise.all([
    getTranslations({ locale, namespace: "common" }),
    getTranslations({ locale, namespace: "meta" }),
  ]);

  return {
    name: common("appName"),
    short_name: meta("shortName"),
    description: meta("description"),
    // Lithuanian is unprefixed; English lives under /en.
    start_url: locale === routing.defaultLocale ? "/" : `/${locale}`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#faf8f3",
    theme_color: "#faf8f3",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
