import {
  DEFAULT_MODEL,
  OPENROUTER_MODEL,
  OPENROUTER_ROUTER,
  OTARI_EU_ROUTER,
  OTARI_ROUTER,
  type ConnectKind,
} from "./ai-providers";
import { OPENROUTER_PENDING_KEY, OTARI_PENDING_KEY, saveSetup, type AiSetup } from "./ai-storage";

/**
 * "Connect through the provider" for Otari and OpenRouter (AI-05, R2.4, R2.5).
 *
 * Own implementation of the PKCE redirect flow, because the runtime's `otari-connect.js`
 * and `openrouter-connect.js` save into the demo's `nsweb-byok-*` store, which the app must
 * not touch. Only the redirect protocol is mirrored; storage names and the saved shape are
 * ours. The provider returns a one-time `code`, never a key, in the URL; the key arrives in
 * the body of a POST made by the browser straight to the provider.
 *
 * Everything the flow touches is injected so tests run with stubs and no network.
 */
export const OTARI_ENDPOINTS = {
  "otari-us": {
    region: "us",
    issuer: "https://api.otari.ai",
    authorize: "https://api.otari.ai/api/v1/oauth/apps/authorize",
    token: "https://api.otari.ai/api/v1/oauth/apps/token",
    router: OTARI_ROUTER,
    name: "Otari",
    providerId: "otari",
  },
  "otari-eu": {
    region: "eu",
    issuer: "https://eu.api.otari.ai",
    authorize: "https://eu.api.otari.ai/api/v1/oauth/apps/authorize",
    token: "https://eu.api.otari.ai/api/v1/oauth/apps/token",
    router: OTARI_EU_ROUTER,
    name: "Otari EU",
    providerId: "otari-eu",
  },
} as const;
export const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth";
export const OPENROUTER_KEYS_URL = "https://openrouter.ai/api/v1/auth/keys";

/** Spending limit (USD) and lifetime the consent screen suggests; the user may change them. */
export const SUGGESTED_LIMIT = "5";
export const SUGGESTED_EXPIRATION = "30-days";
export const SIGN_IN_LIFETIME_MS = 30 * 60 * 1000;
export const EXCHANGE_TIMEOUT_MS = 15_000;

export interface PageLike {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

export interface ConnectDeps {
  session: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  page: PageLike;
  /** Navigates the browser to the provider. */
  assign: (url: string) => void;
  /** Rewrites the address bar without navigating. */
  replaceAddress: (address: string) => void;
  fetch: typeof fetch;
  crypto: Crypto;
  now: () => number;
  /** Save target for the finished setup. */
  save?: (setup: AiSetup) => boolean;
  /** Cannot run in a frame or an insecure page (the PKCE challenge needs crypto.subtle). */
  available: boolean;
}

export function browserConnectDeps(): ConnectDeps {
  return {
    session: sessionStorage,
    page: {
      origin: location.origin,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    },
    assign: (url) => location.assign(url),
    replaceAddress: (address) => history.replaceState(null, "", address),
    fetch: globalThis.fetch.bind(globalThis),
    crypto: globalThis.crypto,
    now: () => Date.now(),
    available: isConnectAvailable(),
  };
}

export function isConnectAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.isSecureContext && globalThis.crypto?.subtle && window.top === window.self);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomText(crypto: Crypto, byteCount: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteCount)));
}

async function challengeFor(crypto: Crypto, verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

interface Pending {
  kind: ConnectKind;
  verifier: string;
  state: string;
  /** Model the user chose before leaving, so the return keeps it. Not secret. */
  model: string;
  path: string;
  search: string;
  hash: string;
  startedAt: number;
}

function pendingKeyFor(kind: ConnectKind): string {
  return kind === "openrouter" ? OPENROUTER_PENDING_KEY : OTARI_PENDING_KEY;
}

export type StartResult = { ok: true } | { ok: false; reason: "unavailable" | "storage" };

/**
 * Sends the user to the provider. The PKCE verifier stays in this tab's sessionStorage
 * (never in a URL); the redirect returns to the current page path.
 */
export async function startConnect(
  kind: ConnectKind,
  model: string,
  deps: ConnectDeps,
): Promise<StartResult> {
  if (!deps.available) return { ok: false, reason: "unavailable" };
  const verifier = randomText(deps.crypto, 32);
  const state = randomText(deps.crypto, 16);
  const challenge = await challengeFor(deps.crypto, verifier);
  const pending: Pending = {
    kind,
    verifier,
    state,
    model,
    path: deps.page.pathname,
    search: deps.page.search,
    hash: deps.page.hash,
    startedAt: deps.now(),
  };
  try {
    deps.session.setItem(pendingKeyFor(kind), JSON.stringify(pending));
  } catch {
    return { ok: false, reason: "storage" };
  }
  const returnTo = deps.page.origin + deps.page.pathname;
  let url: URL;
  if (kind === "openrouter") {
    url = new URL(OPENROUTER_AUTH_URL);
    url.searchParams.set("callback_url", returnTo);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", state);
    url.searchParams.set("key_label", `Garden Journal (${new URL(deps.page.origin).host})`);
  } else {
    url = new URL(OTARI_ENDPOINTS[kind].authorize);
    url.searchParams.set("client_id", deps.page.origin);
    url.searchParams.set("redirect_uri", returnTo);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("limit", SUGGESTED_LIMIT);
    url.searchParams.set("expiration", SUGGESTED_EXPIRATION);
  }
  deps.assign(url.toString());
  return { ok: true };
}

export type ConnectFailure =
  | "cancelled"
  | "stateMismatch"
  | "wrongIssuer"
  | "expired"
  | "network"
  | "refused"
  | "noKey"
  | "storage";

export type FinishResult =
  | { status: "connected"; setup: AiSetup }
  | { status: "cancelled" | "failed"; reason: ConnectFailure; kind: ConnectKind };

/** True when this tab started a sign-in that has not been finished (cheap, no side effects). */
export function hasPendingConnect(session: Pick<Storage, "getItem">): boolean {
  try {
    return Boolean(session.getItem(OTARI_PENDING_KEY) || session.getItem(OPENROUTER_PENDING_KEY));
  } catch {
    return false;
  }
}

function takePending(session: ConnectDeps["session"], key: string): Pending | null {
  let raw: string | null = null;
  try {
    raw = session.getItem(key);
    session.removeItem(key); // used at most once
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Pending>;
    const strings = [p.verifier, p.state, p.model, p.path, p.search, p.hash];
    if (strings.some((s) => typeof s !== "string")) return null;
    if (typeof p.startedAt !== "number") return null;
    if (p.kind !== "otari-us" && p.kind !== "otari-eu" && p.kind !== "openrouter") return null;
    return p as Pending;
  } catch {
    return null;
  }
}

function restoreAddress(pending: Pending, params: URLSearchParams, deps: ConnectDeps) {
  let address: string;
  if (deps.page.pathname === pending.path) {
    address = pending.path + pending.search + pending.hash;
  } else {
    for (const name of ["code", "state", "iss", "error", "error_description"]) params.delete(name);
    const query = params.toString();
    address = deps.page.pathname + (query ? `?${query}` : "") + deps.page.hash;
  }
  try {
    deps.replaceAddress(address);
  } catch {
    // The code is useless without the verifier, which never left this tab.
  }
}

/**
 * Completes a sign-in when the provider has sent the user back. Returns null when this tab
 * started none (a page's own `code` parameter is left alone). The address is cleaned before
 * anything else, so the one-time code never stays in the URL or history.
 */
export async function finishConnect(deps: ConnectDeps): Promise<FinishResult | null> {
  let pending: Pending | null = null;
  let kind: ConnectKind | null = null;
  for (const k of ["otari-us", "openrouter"] as const) {
    // Otari US and EU share one pending slot; the kind is inside the record.
    const taken = takePending(deps.session, pendingKeyFor(k));
    if (taken) {
      pending = taken;
      kind = taken.kind;
      break;
    }
  }
  if (!pending || !kind) return null;

  const params = new URLSearchParams(deps.page.search);
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";
  const issuer = params.get("iss") ?? "";
  restoreAddress(pending, params, deps);

  const expired =
    deps.now() - pending.startedAt > (kind === "openrouter" ? 10 * 60 * 1000 : SIGN_IN_LIFETIME_MS);
  const fail = (reason: ConnectFailure): FinishResult => ({ status: "failed", reason, kind });
  if (!code) {
    if (expired) return null; // an old, unfinished sign-in is dropped silently
    return { status: "cancelled", reason: "cancelled", kind };
  }
  if (state !== pending.state) return fail("stateMismatch");
  if (kind !== "openrouter" && issuer !== OTARI_ENDPOINTS[kind].issuer) return fail("wrongIssuer");
  if (expired) return fail("expired");

  let key: string;
  try {
    key =
      kind === "openrouter"
        ? await exchangeOpenRouter(code, pending, deps)
        : await exchangeOtari(kind, code, pending, deps);
  } catch (error) {
    return fail(error instanceof ExchangeError ? error.reason : "network");
  }

  const setup: AiSetup =
    kind === "openrouter"
      ? {
          providerId: "openrouter",
          providerName: "OpenRouter",
          router: OPENROUTER_ROUTER,
          model: pending.model || OPENROUTER_MODEL,
          key,
        }
      : {
          providerId: OTARI_ENDPOINTS[kind].providerId,
          providerName: OTARI_ENDPOINTS[kind].name,
          router: OTARI_ENDPOINTS[kind].router,
          model: pending.model || DEFAULT_MODEL,
          key,
        };
  const saved = (deps.save ?? ((s: AiSetup) => saveSetup(s)))(setup);
  if (!saved) return fail("storage");
  return { status: "connected", setup };
}

class ExchangeError extends Error {
  constructor(readonly reason: ConnectFailure) {
    super(reason);
  }
}

async function post(
  url: string,
  init: { headers: Record<string, string>; body: string },
  deps: ConnectDeps,
): Promise<Response> {
  try {
    return await deps.fetch(url, {
      method: "POST",
      ...init,
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    });
  } catch {
    throw new ExchangeError("network");
  }
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await res.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function exchangeOtari(
  kind: "otari-us" | "otari-eu",
  code: string,
  pending: Pending,
  deps: ConnectDeps,
): Promise<string> {
  const res = await post(
    OTARI_ENDPOINTS[kind].token,
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: deps.page.origin,
        redirect_uri: deps.page.origin + pending.path,
        code,
        code_verifier: pending.verifier,
      }).toString(),
    },
    deps,
  );
  const reply = await readJson(res);
  if (!res.ok) throw new ExchangeError("refused");
  const key = typeof reply?.access_token === "string" ? reply.access_token.trim() : "";
  if (!key) throw new ExchangeError("noKey");
  return key;
}

async function exchangeOpenRouter(
  code: string,
  pending: Pending,
  deps: ConnectDeps,
): Promise<string> {
  const res = await post(
    OPENROUTER_KEYS_URL,
    {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        code_verifier: pending.verifier,
        code_challenge_method: "S256",
      }),
    },
    deps,
  );
  const reply = await readJson(res);
  if (!res.ok) throw new ExchangeError("refused");
  const key = typeof reply?.key === "string" ? reply.key.trim() : "";
  if (!key) throw new ExchangeError("noKey");
  return key;
}
