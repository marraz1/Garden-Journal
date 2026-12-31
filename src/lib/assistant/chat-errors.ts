/**
 * Why a chat turn failed (AI-12, #338), and the pure rules that decide it.
 *
 * Each kind maps to a fixed, translated sentence in `assistant.chatError.*`. The provider's own
 * reply text is never shown, logged or stored: it can echo the key. Only the kind (a string
 * literal) leaves this module.
 */
export type ChatErrorKind =
  | "notConnected"
  | "noGarden"
  | "keyRejected"
  | "rateLimited"
  | "network"
  | "timeout"
  | "noTools"
  | "runtimeLoad"
  | "empty"
  | "generic";

/** Kinds for which the error card offers a button to the settings (key, model or provider). */
const SETTINGS_KINDS: ReadonlySet<ChatErrorKind> = new Set([
  "keyRejected",
  "rateLimited",
  "network",
  "timeout",
  "noTools",
]);

export function offersSettings(kind: ChatErrorKind): boolean {
  return SETTINGS_KINDS.has(kind);
}

/** R3.5: a request without an answer for 90 seconds ends with a timeout message. */
export const MODEL_TIMEOUT_MS = 90_000;

/** R3.5: a failed server action is repeated at most 2 times (so 3 attempts in all). */
export const MAX_ACTION_RETRIES = 2;

/** A model call that got no answer within the time limit. */
export class TurnTimeoutError extends Error {
  constructor() {
    super("model call timed out");
    this.name = "TurnTimeoutError";
  }
}

/** The runtime files could not be loaded (offline, a deploy replaced them). */
export class RuntimeLoadError extends Error {
  constructor(cause?: unknown) {
    super("assistant runtime could not be loaded", { cause });
    this.name = "RuntimeLoadError";
  }
}

const TOOLS_WORD = /\btools?\b|function[ _-]?call/i;
const UNSUPPORTED =
  /not support|unsupported|no endpoints? found|does not (?:allow|accept)|doesn'?t (?:support|allow)/i;

/**
 * True when a provider's refusal says the chosen model cannot use tools (OpenRouter answers 404
 * "No endpoints found that support tool use", Ollama 400 "does not support tools", OpenAI-style
 * routers 400/422 "tools is not supported"). Only HTTP errors that are not about the key or the
 * rate qualify; the text is read, never shown.
 */
function refusesTools(error: unknown): boolean {
  const e = error as { status?: unknown; body?: unknown; message?: unknown } | null;
  const status = typeof e?.status === "number" ? e.status : 0;
  if (![400, 404, 405, 415, 422, 501].includes(status)) return false;
  const text = `${typeof e?.body === "string" ? e.body : ""} ${typeof e?.message === "string" ? e.message : ""}`;
  return TOOLS_WORD.test(text) && UNSUPPORTED.test(text);
}

export function classifyError(error: unknown): ChatErrorKind {
  if (error instanceof RuntimeLoadError) return "runtimeLoad";
  if (error instanceof TurnTimeoutError) return "timeout";
  const e = error as { status?: unknown; code?: unknown; name?: unknown } | null;
  const status = e?.status;
  if (status === 401 || status === 403) return "keyRejected";
  if (status === 429) return "rateLimited";
  if (refusesTools(error)) return "noTools";
  if (e?.name === "TimeoutError") return "timeout";
  // The runtime wraps a failed fetch (offline, or CORS refused) in a ProviderError with this code;
  // a bare TypeError is the same failure.
  if (e?.code === "LLM_NETWORK_ERROR") return "network";
  if (error instanceof TypeError) return "network";
  return "generic";
}
