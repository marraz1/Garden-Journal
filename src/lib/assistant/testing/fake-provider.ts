import { appAgentFiles } from "../network";
import type { AssistantToolSpec } from "../tools";

/**
 * A scripted stand-in for the app origin and an OpenAI-compatible provider (AI-10 tests).
 * No network, no real key, no cost: `fetch` is replaced by `fakeFetch`, which serves the app's
 * public manifest and network, answers `POST <router>/chat/completions` from a script, and
 * records every request so tests can check what went where.
 */
export const APP_ORIGIN = "http://app.test";
export const PROVIDER_ROUTER = "https://provider.test/v1";
export const FAKE_KEY = "test-not-a-key";

export type ScriptedReply =
  | { text: string }
  | { tool: string; args?: Record<string, unknown> }
  | { tools: { tool: string; args?: Record<string, unknown> }[] }
  /** Never answers until the request is aborted (a slow model). */
  | { hang: true }
  | { status: number; body?: string }
  /** The request fails before any answer, as when the device is offline. */
  | { offline: true };

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

const sse = (chunks: unknown[]) =>
  chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";

function toolChunks(calls: { tool: string; args?: Record<string, unknown> }[], turn: number) {
  return sse([
    {
      model: "fake-model",
      choices: [
        {
          delta: {
            tool_calls: calls.map((c, index) => ({
              index,
              id: `call_${turn}_${index}`,
              type: "function",
              function: { name: `website_${c.tool}`, arguments: JSON.stringify(c.args ?? {}) },
            })),
          },
          finish_reason: null,
        },
      ],
    },
    { model: "fake-model", choices: [{ delta: {}, finish_reason: "tool_calls" }] },
  ]);
}

function textChunks(text: string) {
  return sse([
    { model: "fake-model", choices: [{ delta: { content: text }, finish_reason: null }] },
    { model: "fake-model", choices: [{ delta: {}, finish_reason: "stop" }] },
  ]);
}

export class FakeProvider {
  readonly requests: RecordedRequest[] = [];
  /** Replies for successive model calls. */
  script: ScriptedReply[] = [];
  private turn = 0;

  /** The registry the fake app serves; defaults to the real one. */
  constructor(
    private readonly tools?: readonly AssistantToolSpec[],
    private readonly appOrigin: string = APP_ORIGIN,
  ) {}

  /** Model calls received so far (the POSTs to chat/completions). */
  get modelCalls(): RecordedRequest[] {
    return this.requests.filter((r) => r.method === "POST" && r.url.endsWith("/chat/completions"));
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // Like a browser, resolve "/./" and "/../" before the request goes out.
    const url = new URL(raw).href;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : "";
    this.requests.push({ url, method, headers, body });

    if (url.startsWith(`${this.appOrigin}/api/assistant/agent/`)) {
      const file = url.slice(`${this.appOrigin}/api/assistant/agent/`.length);
      const files = appAgentFiles(this.tools);
      if (!Object.hasOwn(files, file)) return new Response("Not found", { status: 404 });
      return Response.json(files[file]);
    }
    if (url.endsWith("/chat/completions") && method === "POST") return this.chat(init?.signal);
    return new Response("Not found", { status: 404 });
  };

  private async chat(signal?: AbortSignal | null): Promise<Response> {
    const reply = this.script.shift();
    if (!reply) return new Response("script exhausted", { status: 500 });
    const turn = ++this.turn;
    if ("hang" in reply) {
      await new Promise<never>((_, reject) => {
        const abort = () => reject(signal?.reason ?? new DOMException("aborted", "AbortError"));
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    }
    if ("offline" in reply) throw new TypeError("Failed to fetch");
    if ("status" in reply) return new Response(reply.body ?? "error", { status: reply.status });
    const payload =
      "text" in reply
        ? textChunks(reply.text)
        : toolChunks("tools" in reply ? reply.tools : [reply as { tool: string }], turn);
    return new Response(payload, { headers: { "Content-Type": "text/event-stream" } });
  }
}
