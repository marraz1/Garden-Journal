/**
 * Public base URL of the app, used for links that leave the app (password-reset
 * emails, invite links).
 *
 * The request Host header is deliberately never consulted: it is attacker
 * controlled, and echoing it into an emailed reset link is host-header
 * poisoning. Resolution order:
 *   1. NEXT_PUBLIC_APP_URL, when it is a valid http(s) URL (in production it
 *      must also not point at localhost, e.g. copied from .env.example)
 *   2. production only: https://$VERCEL_PROJECT_PRODUCTION_URL (Vercel system
 *      variable, host only, stable production domain)
 *   3. development only: http://localhost:3000
 * Returns null in production when nothing trustworthy resolves; callers must
 * not fall back to a guessed value.
 */

const DEV_URL = "http://localhost:3000";

type Env = Record<string, string | undefined>;

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // IPv4-mapped IPv6 (::ffff:127.0.0.1 is normalised by URL to ::ffff:7f00:1).
  // Only the loopback/unspecified IPv4 ranges matter here.
  const mapped = h.match(/^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (mapped) {
    const hi = mapped[1] ? Number(mapped[1].split(".")[0]) : parseInt(mapped[2], 16) >> 8;
    return hi === 127 || hi === 0;
  }
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "::" ||
    /^127\./.test(h)
  );
}

/** Returns the URL without a trailing slash, or null when unusable. */
function normalise(raw: string | undefined, allowLocal: boolean): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!allowLocal && isLocalHostname(url.hostname)) return null;
  return value.replace(/\/+$/, "");
}

export function resolveAppUrl(env: Env = process.env): string | null {
  const production = env.NODE_ENV === "production";

  const configured = normalise(env.NEXT_PUBLIC_APP_URL, !production);
  if (configured) return configured;

  if (production) {
    const host = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    // Host only: a scheme or path here means the value is not what we expect.
    if (host && !/[/\s@]/.test(host)) return normalise(`https://${host}`, false);
    return null;
  }

  return DEV_URL;
}
