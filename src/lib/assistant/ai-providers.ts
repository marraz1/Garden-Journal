import { DEFAULT_MODEL } from "../../../agent/src/about-models.js";

/**
 * The providers the setup screen offers (AI-05). The runtime keeps its own copy in
 * `ui.js` (`API_KEY_PROVIDERS`), but importing that file loads the demo's whole UI
 * (AI-01 decision), so the list is mirrored here and `ai-providers.test.ts` fails when
 * the two drift apart. `DEFAULT_MODEL` is plain data and is imported, not copied.
 */
export type ConnectKind = "otari-us" | "otari-eu" | "openrouter";

export interface AiProvider {
  id: string;
  /** Shown as is: provider names are not translated. */
  name: string;
  /** OpenAI-compatible base URL (no trailing slash). Empty for the custom provider. */
  router: string;
  model: string;
  /** Where the user creates a key. */
  keyUrl: string;
  /** Present when the provider can hand the app a key without pasting. */
  connect?: ConnectKind;
  /** The user types the base URL (own or local model). */
  custom?: boolean;
}

export { DEFAULT_MODEL };

export const OTARI_ROUTER = "https://api.otari.ai/api/v1";
export const OTARI_EU_ROUTER = "https://eu.api.otari.ai/api/v1";
export const OPENROUTER_ROUTER = "https://openrouter.ai/api/v1";
export const OPENROUTER_MODEL = "google/gemma-4-31b-it:free";

/** Otari first and preselected (AC: provider and model preselected). */
export const AI_PROVIDERS: readonly AiProvider[] = [
  {
    id: "otari",
    name: "Otari",
    router: OTARI_ROUTER,
    model: DEFAULT_MODEL,
    keyUrl: "https://otari.ai/dashboard#/keys",
    connect: "otari-us",
  },
  {
    id: "otari-eu",
    name: "Otari EU",
    router: OTARI_EU_ROUTER,
    model: DEFAULT_MODEL,
    keyUrl: "https://otari.ai/dashboard#/keys",
    connect: "otari-eu",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    router: OPENROUTER_ROUTER,
    model: OPENROUTER_MODEL,
    keyUrl: "https://openrouter.ai/settings/keys",
    connect: "openrouter",
  },
  {
    id: "google",
    name: "Google AI Studio",
    router: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "models/gemini-3.8-flash",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "groq",
    name: "Groq",
    router: "https://api.groq.com/openai/v1",
    model: "openai/gpt-oss-120b",
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    router: "https://api.openai.com/v1",
    model: "gpt-5.5",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    router: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-6",
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "custom",
    name: "",
    router: "",
    model: "",
    keyUrl: "",
    custom: true,
  },
];

export const DEFAULT_PROVIDER_ID = "otari";

export function getProvider(id: string): AiProvider | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

/**
 * A router URL the app may send a key to: https, or http on this computer's own
 * loopback address (a local model). Returns the normalised base URL, or null.
 */
export function normalizeRouter(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const loopback =
    url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
  return url.toString().replace(/\/+$/, "");
}
