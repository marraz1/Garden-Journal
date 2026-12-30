import { normalizeRouter } from "./ai-providers";

/**
 * Why a test request failed. The setup screen maps each to a translated message; the
 * provider's own reply text is never shown or logged (it can echo the key).
 */
export type TestFailure =
  | "invalidUrl"
  | "invalidKey"
  | "keyChars"
  | "keyTooLong"
  | "ownOrigin"
  | "badAnswer"
  | "aborted"
  | "unauthorized"
  | "forbidden"
  | "notFound"
  | "wrongRegion"
  | "rateLimited"
  | "serverError"
  | "timeout"
  | "network"
  | "unexpected";

export type TestResult = { ok: true } | { ok: false; reason: TestFailure; status?: number };

export interface TestRequestInput {
  router: string;
  model: string;
  key: string;
}

export interface TestRequestDeps {
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Our own origin; a key must never be sent there. Defaults to `location.origin`. */
  ownOrigin?: string;
  timeoutMs?: number;
  /** Aborts the request, e.g. when the window closes; the result is then `aborted`. */
  signal?: AbortSignal;
}

export const MAX_KEY_LENGTH = 512;

/**
 * Checks a key before anything is sent: header values must be printable ASCII (otherwise
 * `fetch` throws a TypeError that would look like a network failure), and no spaces.
 */
export function validateKey(key: string): "invalidKey" | "keyChars" | "keyTooLong" | null {
  if (key.length > MAX_KEY_LENGTH) return "keyTooLong";
  if (/\s/.test(key)) return "invalidKey";
  if (!/^[\x21-\x7e]+$/.test(key)) return "keyChars";
  return null;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `localhost`, its IP forms, and any `*.localhost` name (all resolve to this machine). */
function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/** True when the router would reach this app's own server (exact origin, or a loopback alias of it). */
export function pointsAtOwnServer(router: URL, ownOrigin: string): boolean {
  if (!ownOrigin) return false;
  let own: URL;
  try {
    own = new URL(ownOrigin);
  } catch {
    return false;
  }
  if (router.origin === own.origin) return true;
  return (
    isLoopbackHost(own.hostname) && isLoopbackHost(router.hostname) && router.port === own.port
  );
}

export const TEST_TIMEOUT_MS = 20_000;

/**
 * The one-token chat call that proves router, model and key work together. Sent BEFORE
 * anything is saved ("Save and start"). Same endpoint the engine uses later
 * (`POST <router>/chat/completions`, Bearer key), so a pass here means a chat will work.
 *
 * The key goes only in the `Authorization` header to the provider: not in the URL, not in
 * the body, no cookies (`credentials: "omit"`), no referrer. Nothing is logged.
 */
export async function testConnection(
  input: TestRequestInput,
  deps: TestRequestDeps = {},
): Promise<TestResult> {
  const router = normalizeRouter(input.router);
  if (!router) return { ok: false, reason: "invalidUrl" };
  const keyProblem = validateKey(input.key);
  if (keyProblem) return { ok: false, reason: keyProblem };
  const own = deps.ownOrigin ?? (typeof location !== "undefined" ? location.origin : "");
  if (pointsAtOwnServer(new URL(router), own)) return { ok: false, reason: "ownOrigin" };

  const doFetch = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${input.key}`,
  };
  // The runtime sets the same header for Anthropic (browser calls are otherwise refused).
  if (new URL(router).hostname === "api.anthropic.com") {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }
  const timeout = AbortSignal.timeout(deps.timeoutMs ?? TEST_TIMEOUT_MS);
  try {
    const res = await doFetch(`${router}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: input.model,
        max_tokens: 1,
        stream: false,
        messages: [{ role: "user", content: "ping" }],
      }),
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout,
    });
    if (deps.signal?.aborted) return { ok: false, reason: "aborted" };
    if (res.ok)
      return (await looksLikeChat(res)) ? { ok: true } : { ok: false, reason: "badAnswer" };
    return { ok: false, reason: reasonForStatus(res.status), status: res.status };
  } catch (error) {
    if (deps.signal?.aborted) return { ok: false, reason: "aborted" };
    const name = (error as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") return { ok: false, reason: "timeout" };
    return { ok: false, reason: "network" };
  }
}

function reasonForStatus(status: number): TestFailure {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  // Otari answers 421 when a key belongs to the other region.
  if (status === 421) return "wrongRegion";
  if (status === 429) return "rateLimited";
  if (status >= 500) return "serverError";
  return "unexpected";
}

/** A 2xx only counts when the body is JSON with a `choices` array, as a chat service answers. */
async function looksLikeChat(res: Response): Promise<boolean> {
  try {
    const body: unknown = await res.json();
    return (
      Boolean(body) &&
      typeof body === "object" &&
      Array.isArray((body as { choices?: unknown }).choices)
    );
  } catch {
    return false;
  }
}
