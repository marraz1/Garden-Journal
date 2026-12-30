import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL as ABOUT_DEFAULT_MODEL } from "../../../agent/src/about-models.js";
import { OpenRouterConnect } from "../../../public/agent/runtime/openrouter-connect.js";
import { OtariConnect } from "../../../public/agent/runtime/otari-connect.js";
import {
  AI_PROVIDERS,
  DEFAULT_MODEL,
  DEFAULT_PROVIDER_ID,
  getProvider,
  normalizeRouter,
} from "./ai-providers";

const uiSource = readFileSync(
  new URL("../../../public/agent/runtime/ui.js", import.meta.url),
  "utf8",
);

/** The text of the runtime's API_KEY_PROVIDERS array, split into one chunk per entry. */
function runtimeEntries(): string[] {
  const start = uiSource.indexOf("export const API_KEY_PROVIDERS = [");
  const end = uiSource.indexOf("\n];", start);
  return uiSource
    .slice(start, end)
    .split(/\n  \{\n/)
    .slice(1);
}

describe("provider list", () => {
  it("preselects Otari with the demo's DEFAULT_MODEL", () => {
    expect(DEFAULT_PROVIDER_ID).toBe("otari");
    expect(AI_PROVIDERS[0].id).toBe("otari");
    expect(getProvider("otari")?.model).toBe(ABOUT_DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe(ABOUT_DEFAULT_MODEL);
  });

  it("has unique ids", () => {
    const ids = AI_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("guards against drift: every provider the runtime supports is listed with its router and model", () => {
    const resolve = (expr: string): string => {
      const literal = expr.match(/^"(.*)"$/);
      if (literal) return literal[1];
      const table: Record<string, string> = {
        "OtariConnect.NAME": OtariConnect.NAME,
        "OtariConnect.EU_NAME": OtariConnect.EU_NAME,
        "OtariConnect.ROUTER": OtariConnect.ROUTER,
        "OtariConnect.EU_ROUTER": OtariConnect.EU_ROUTER,
        "OtariConnect.MODEL": OtariConnect.MODEL,
        "OpenRouterConnect.NAME": OpenRouterConnect.NAME,
        "OpenRouterConnect.ROUTER": OpenRouterConnect.ROUTER,
        "OpenRouterConnect.MODEL": OpenRouterConnect.MODEL,
      };
      if (!(expr in table)) throw new Error(`unresolved runtime expression ${expr}`);
      return table[expr];
    };
    const entries = runtimeEntries();
    expect(entries.length).toBeGreaterThanOrEqual(7);
    for (const entry of entries) {
      const name = resolve(entry.match(/\bname: ([^,\n]+),/)![1]);
      const router = resolve(entry.match(/\brouter: ([^,\n]+),/)![1]);
      const model = resolve(entry.match(/\bmodel: ([^,\n]+),/)![1]);
      const ours = AI_PROVIDERS.find((p) => p.name === name);
      expect(ours, `runtime provider ${name} is missing from the app list`).toBeDefined();
      expect(ours!.router).toBe(router);
      // Otari's model is the demo's DEFAULT_MODEL; the runtime constant has the same value.
      expect(ours!.model).toBe(name.startsWith("Otari") ? ABOUT_DEFAULT_MODEL : model);
    }
    // And the other way round: no app provider (besides the custom one) the runtime lacks.
    const names = entries.map((e) => resolve(e.match(/\bname: ([^,\n]+),/)![1]));
    for (const p of AI_PROVIDERS.filter((x) => !x.custom)) expect(names).toContain(p.name);
    expect(OtariConnect.MODEL).toBe(ABOUT_DEFAULT_MODEL);
  });

  it("offers a connect button for Otari and OpenRouter only", () => {
    const withConnect = AI_PROVIDERS.filter((p) => p.connect).map((p) => p.id);
    expect(withConnect).toEqual(["otari", "otari-eu", "openrouter"]);
  });
});

describe("normalizeRouter", () => {
  it("accepts https and loopback http, strips trailing slashes", () => {
    expect(normalizeRouter("https://api.example.com/v1/")).toBe("https://api.example.com/v1");
    expect(normalizeRouter("http://127.0.0.1:8080/v1")).toBe("http://127.0.0.1:8080/v1");
    expect(normalizeRouter("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
  });

  it("refuses plain http elsewhere, credentials, query strings and junk", () => {
    for (const bad of [
      "",
      "not a url",
      "http://api.example.com/v1",
      "https://user:pw@api.example.com/v1",
      "https://api.example.com/v1?key=abc",
      "ftp://api.example.com",
      "javascript:alert(1)",
    ]) {
      expect(normalizeRouter(bad), bad).toBeNull();
    }
  });
});
