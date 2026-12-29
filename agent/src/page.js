// The page module: builds the demo garden and App.page, the one object that the page's
// buttons AND the agent's actions call (spec §6.4). site-actions.js, site.js and ui.js all
// import this file by the same URL, so they share one garden instead of three copies.
//
// Data (care rules, variety map, demo garden) is published as JSON under data/ and fetched at
// start, so the 300 kB JS budget buys code, not content. Rules and varieties are parsed with
// their schemas: raw JSON would crash the plan engine.
import { createGardenPage } from "../../src/lib/care/agent-page";
import { createDemoState } from "../../src/lib/care/demo";
import { careRuleSetSchema, varietiesFileSchema } from "../../src/lib/care/schema";
import { todayInAppZone } from "../../src/lib/dates";
import { getLocale, setLocale } from "./i18n.js";

/** Files under data/ that page.js needs. */
export const DATA_FILES = ["care-rules.json", "varieties.json", "demo-garden.json"];

/**
 * Build the garden state and the page object from already-loaded data.
 *
 * :param data: {rules, varieties, seed}: the three data files, parsed from JSON but not yet validated.
 * :param options: {storage, today, locale}: overrides for tests; the browser uses its own.
 * :return: {state, page}.
 */
export function createApp(data, options = {}) {
  const rules = careRuleSetSchema.parse(data.rules);
  const varieties = varietiesFileSchema.parse(data.varieties);
  const state = createDemoState({
    seed: data.seed,
    today: options.today ?? (() => todayInAppZone()),
    locale: options.locale ?? getLocale(),
    ...(options.storage === undefined ? {} : { storage: options.storage }),
  });
  // A garden saved in another language must follow the visitor's language from the first preview.
  state.setLocale(options.locale ?? getLocale());
  return { state, page: createGardenPage({ state, rules, varieties }), rules };
}

/** Fetch the data files next to this module. */
export async function loadData(baseUrl = import.meta.url, fetchImpl = globalThis.fetch) {
  const [rules, varieties, seed] = await Promise.all(
    DATA_FILES.map(async (name) => {
      const response = await fetchImpl(new URL(`data/${name}`, baseUrl));
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      return response.json();
    }),
  );
  return { rules, varieties, seed };
}

/**
 * Shared page object. `page` stays null (and `error` is set) when the data could not load, so
 * the shell can say why instead of the whole module failing to import.
 */
export const App = {
  page: null,
  state: null,
  /** The parsed care rules; the garden view reads species names and variety group labels. */
  rules: null,
  error: null,
  /**
   * Switch the visitor's language: the UI copy and the language of new plans and previews.
   * Existing tasks keep the language they were written in.
   */
  setLanguage(locale) {
    setLocale(locale);
    return App.state ? App.state.setLocale(locale) : { ok: false, reason: "internal" };
  },
  /** Start over from the seed, in the visitor's language. */
  reset() {
    return App.state ? App.state.reset({ locale: getLocale() }) : { ok: false, reason: "internal" };
  },
};

// Only in a browser: Node tests import this file's helpers without fetching anything.
if (typeof window !== "undefined") {
  try {
    const built = createApp(await loadData());
    App.state = built.state;
    App.page = built.page;
    App.rules = built.rules;
  } catch (error) {
    App.error = error instanceof Error ? error.message : String(error);
    console.error("Garden data failed to load", error);
  }
}
