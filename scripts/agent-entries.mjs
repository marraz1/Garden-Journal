// The browser entries of the agent site, shared by the build (build-agent.mjs) and the size gate
// (measure-agent-bundle.mjs), so both measure what is really shipped.
import path from "node:path";

// Each entry is bundled on its own. The modules the page shares by URL stay external: otherwise
// page.js (the garden state) would be copied into site.js, ui.js and site-actions.js, and each
// copy would hold its own garden.
export const ENTRIES = {
  page: "agent/src/page.js",
  i18n: "agent/src/i18n.js",
  "site-actions": "agent/src/site-actions.js",
  site: "agent/src/site.js",
  ui: "agent/src/ui.js",
  "load-guard": "agent/src/load-guard.js",
};
export const SHARED_EXTERNAL = ["./page.js", "./i18n.js", "./runtime/*"];

/** esbuild options for the shipped files; the JS budget (AW-37) is measured minified. */
export function shippedBuildOptions(root) {
  return {
    absWorkingDir: root,
    entryPoints: Object.fromEntries(
      Object.entries(ENTRIES).map(([name, file]) => [name, path.join(root, file)]),
    ),
    outdir: "public/agent",
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    platform: "browser",
    external: SHARED_EXTERNAL,
    sourcemap: false,
    legalComments: "none",
    write: false,
    logLevel: "warning",
  };
}
