// Shared setup for the node:test suites that need the real page logic (TypeScript, so it is
// bundled in memory with esbuild, as site-actions.test.mjs does) and the published data files.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const TODAY = "2026-06-10";

/** The data files exactly as the page fetches them (public/agent/data/). */
export function publishedData() {
  const read = (name) =>
    JSON.parse(readFileSync(path.join(root, "public/agent/data", name), "utf8"));
  return {
    rules: read("care-rules.json"),
    varieties: read("varieties.json"),
    seed: read("demo-garden.json"),
  };
}

let libPromise;
/** agent/src/page.js bundled for Node: createApp, DATA_FILES, App. */
export function loadPageModule() {
  libPromise ??= (async () => {
    const out = await build({
      absWorkingDir: root,
      entryPoints: [path.join(root, "agent/src/page.js")],
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      logLevel: "warning",
    });
    const code = Buffer.from(out.outputFiles[0].contents).toString("base64");
    return import(`data:text/javascript;base64,${code}`);
  })();
  return libPromise;
}

/** A fresh garden on a pinned day, kept in memory. */
export async function makeApp({ today = () => TODAY, locale = "en" } = {}) {
  const { createApp } = await loadPageModule();
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
  const app = createApp(publishedData(), { storage, today, locale });
  const garden = () => JSON.stringify(app.state.getState().garden);
  return { ...app, garden };
}
