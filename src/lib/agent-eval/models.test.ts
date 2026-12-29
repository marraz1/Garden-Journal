import { describe, expect, it } from "vitest";
// Plain data module shared with the page bundle (agent/src); no DOM use.
import { ABOUT_MODELS, DEFAULT_MODEL } from "../../../agent/src/about-models.js";
import { loadNetwork } from "./harness";

// AW-28: the About drawer lists the recommended and fallback models, consistently with the network
// and the manifest, and never claims a live verification that is not on record.
describe("About drawer model guidance (AW-28)", () => {
  const { config, manifest } = loadNetwork();

  it("recommends the network's default model on the manifest's router", () => {
    expect(ABOUT_MODELS.recommended.model).toBe(DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe(config.llm_config.model_name);
    expect(ABOUT_MODELS.recommended.routerBaseUrl).toBe(manifest.llm_router.base_url);
  });

  it("lists at least one fallback and mentions every listed provider and model in both languages", () => {
    expect(ABOUT_MODELS.fallbacks.length).toBeGreaterThanOrEqual(1);
    for (const lang of ["en", "lt"] as const) {
      const all = Object.values(ABOUT_MODELS.text[lang]).join(" ");
      expect(all).toContain(ABOUT_MODELS.recommended.model);
      for (const f of ABOUT_MODELS.fallbacks) expect(all).toContain(f.provider);
    }
  });

  it("has the same text keys in English and Lithuanian, none empty", () => {
    expect(Object.keys(ABOUT_MODELS.text.lt).sort()).toEqual(
      Object.keys(ABOUT_MODELS.text.en).sort(),
    );
    for (const lang of ["en", "lt"] as const) {
      for (const v of Object.values(ABOUT_MODELS.text[lang]))
        expect(v.trim().length).toBeGreaterThan(20);
    }
  });

  it("claims no live verification (none has been run; see agent/EVAL.md)", () => {
    for (const m of [ABOUT_MODELS.recommended, ...ABOUT_MODELS.fallbacks])
      expect(m.status).toBe("not-run-live");
  });
});
