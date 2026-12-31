import { describe, expect, it } from "vitest";
import {
  classifyError,
  offersSettings,
  RuntimeLoadError,
  TurnTimeoutError,
  type ChatErrorKind,
} from "./chat-errors";

const http = (status: number, body = "") =>
  Object.assign(new Error(`HTTP ${status}`), { name: "ProviderHttpError", status, body });

describe("classifyError", () => {
  it("401 and 403 mean the key was rejected", () => {
    expect(classifyError(http(401))).toBe("keyRejected");
    expect(classifyError(http(403, "forbidden"))).toBe("keyRejected");
  });

  it("429 means rate limited", () => {
    expect(classifyError(http(429))).toBe("rateLimited");
  });

  it("a failed fetch or a CORS refusal is a network failure", () => {
    expect(classifyError(Object.assign(new Error("x"), { code: "LLM_NETWORK_ERROR" }))).toBe(
      "network",
    );
    expect(classifyError(new TypeError("Failed to fetch"))).toBe("network");
  });

  it("our 90 second limit and a platform TimeoutError are timeouts", () => {
    expect(classifyError(new TurnTimeoutError())).toBe("timeout");
    expect(classifyError(new DOMException("timed out", "TimeoutError"))).toBe("timeout");
  });

  it("a model that cannot use tools is told apart from other refusals", () => {
    expect(classifyError(http(404, "No endpoints found that support tool use"))).toBe("noTools");
    expect(classifyError(http(400, "registry.ollama.ai/x does not support tools"))).toBe("noTools");
    expect(classifyError(http(422, '{"error":"tools is not supported for this model"}'))).toBe(
      "noTools",
    );
    // A 400 that is not about tools, and a 404 for a wrong model, stay generic.
    expect(classifyError(http(400, "max_tokens is too large"))).toBe("generic");
    expect(classifyError(http(404, "model not found"))).toBe("generic");
  });

  it("a key or rate status wins over words about tools in the body", () => {
    expect(classifyError(http(401, "tools are not supported without a key"))).toBe("keyRejected");
    expect(classifyError(http(429, "tools not supported"))).toBe("rateLimited");
  });

  it("a runtime that did not load is its own kind", () => {
    expect(classifyError(new RuntimeLoadError(new TypeError("Failed to fetch")))).toBe(
      "runtimeLoad",
    );
  });

  it("anything else is generic", () => {
    expect(classifyError(http(500))).toBe("generic");
    expect(classifyError(new Error("boom"))).toBe("generic");
    expect(classifyError(null)).toBe("generic");
    expect(classifyError("text")).toBe("generic");
  });

  it("never carries the key or the provider's text into the kind", () => {
    const kind = classifyError(http(401, "bad key test-not-a-key"));
    expect(kind).toBe("keyRejected");
    expect(kind).not.toContain("test-not-a-key");
  });
});

describe("offersSettings", () => {
  it("offers the settings where a key, model or provider can fix it", () => {
    const yes: ChatErrorKind[] = ["keyRejected", "rateLimited", "network", "timeout", "noTools"];
    const no: ChatErrorKind[] = ["notConnected", "noGarden", "runtimeLoad", "empty", "generic"];
    for (const k of yes) expect(offersSettings(k)).toBe(true);
    for (const k of no) expect(offersSettings(k)).toBe(false);
  });
});
