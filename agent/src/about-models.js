// Model guidance for the About drawer (AW-28). Plain data so the page script can render it
// and tests can check it against the network and the manifest.
//
// Honesty rule: `status` says what was actually verified. "not-run-live" means nobody has run the
// core journey against that provider with a real key yet (see agent/EVAL.md). Do not change it
// to "verified" without recording the run date and the model there.

/** Same value as llm_config.model_name in agent/garden_care.hocon. */
export const DEFAULT_MODEL = "alibaba/qwen3.8-flash";

export const ABOUT_MODELS = {
  recommended: {
    provider: "Otari",
    routerBaseUrl: "https://api.otari.ai/api/v1",
    model: DEFAULT_MODEL,
    status: "not-run-live",
  },
  fallbacks: [
    {
      provider: "OpenRouter",
      model: null,
      status: "not-run-live",
    },
  ],
  text: {
    en: {
      heading: "Which AI model to use",
      recommended:
        "Recommended: Otari with the model alibaba/qwen3.8-flash. It is the default, and you pay for it with your own key.",
      fallback:
        "Fallback: OpenRouter, or any other provider that allows calls from a web page. Choose a model that supports tool calling, because the assistant reads and changes your demo garden through tools.",
      status:
        "Status: the live check of these models with a real key has not been recorded yet. If the assistant does not call its tools, pick another model in AI model settings.",
    },
    lt: {
      heading: "Kokį dirbtinio intelekto modelį rinktis",
      recommended:
        "Rekomenduojama: Otari su modeliu alibaba/qwen3.8-flash. Jis nustatytas pagal numatytąją, o už jį mokate savo raktu.",
      fallback:
        "Atsarginis variantas: OpenRouter arba kitas tiekėjas, leidžiantis kreiptis iš tinklalapio. Rinkitės modelį, kuris palaiko įrankių naudojimą, nes asistentas skaito ir keičia jūsų demonstracinį sodą per įrankius.",
      status:
        "Būsena: šių modelių patikra su tikru raktu dar nėra užfiksuota. Jei asistentas nenaudoja įrankių, nustatymuose pasirinkite kitą modelį.",
    },
  },
};
