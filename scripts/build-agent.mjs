// Bundles browser modules from agent/src/ into public/agent/ with esbuild.
//   node scripts/build-agent.mjs           build
//   node scripts/build-agent.mjs --check   build into memory, fail if committed output is stale
// It also publishes the network: agent/garden_care.hocon and agent/agent-manifest.json go through the
// vendored skill script build_network.mjs, which writes the .network.json, discovery files and bridge/.
import { build } from "esbuild";
import {
  readFileSync,
  existsSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shippedBuildOptions } from "./agent-entries.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`agent build needs Node >= 22 (running ${process.version}).`);
  process.exit(1);
}

const check = process.argv.includes("--check");
// The cross-origin bridge is built on its own: it is not part of the page, so it is neither minified
// with the page entries nor counted in the page JS budget (AW-43).
const bridgeEntries = {
  "bridge/bridge-actions": "agent/src/bridge/bridge-actions.js",
};

/** Static files copied as they are from agent/src to public/agent. */
const STATIC_FILES = ["index.html", "style.css"];

/**
 * The data the page fetches (public/agent/data/): the care rules of every species as one array,
 * the variety map and the demo garden. Same file selection as src/lib/care/rule-files.test.ts.
 */
export function dataOutputs() {
  const read = (...p) => JSON.parse(readFileSync(path.join(root, ...p), "utf8"));
  const rules = readdirSync(path.join(root, "data/care-rules"))
    .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
    .sort()
    .map((f) => read("data/care-rules", f));
  const files = {
    "care-rules.json": rules,
    "varieties.json": read("data/varieties.json"),
    "demo-garden.json": read("data/demo-garden.json"),
  };
  return Object.entries(files).map(([name, value]) => ({
    path: path.join(root, "public/agent/data", name),
    contents: Buffer.from(`${JSON.stringify(value)}\n`),
  }));
}

const result = await build(shippedBuildOptions(root));
const bridgeResult = await build({
  absWorkingDir: root,
  entryPoints: Object.fromEntries(
    Object.entries(bridgeEntries).map(([k, v]) => [k, path.join(root, v)]),
  ),
  outdir: "public/agent",
  bundle: true,
  format: "esm",
  target: "es2022",
  platform: "browser",
  sourcemap: false,
  legalComments: "none",
  write: false,
  logLevel: "warning",
});

const outputs = [
  ...[...result.outputFiles, ...bridgeResult.outputFiles].map((f) => ({
    path: f.path,
    contents: Buffer.from(f.contents),
  })),
  ...STATIC_FILES.map((name) => ({
    path: path.join(root, "public/agent", name),
    contents: readFileSync(path.join(root, "agent/src", name)),
  })),
  ...dataOutputs(),
];

if (check) {
  const stale = outputs.filter(
    (f) => !existsSync(f.path) || !readFileSync(f.path).equals(f.contents),
  );
  if (stale.length) {
    console.error(
      `Stale generated agent output (run \`npm run agent:build\`):\n  ${stale.map((f) => path.relative(root, f.path)).join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("Agent output is up to date.");
} else {
  for (const f of outputs) {
    mkdirSync(path.dirname(f.path), { recursive: true });
    writeFileSync(f.path, f.contents);
  }
  console.log("Built agent bundles into public/agent/.");
}

// ---- Network: manifest, links and the skill's build_network.mjs ----
const NETWORK = "garden_care";
const publishDir = path.join(root, "public/agent");
const buildNetwork = path.join(
  root,
  "agent/vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs",
);

// The skill script writes its discovery files next to the manifest it is given, so the
// hand-written sources are copied into public/agent first and the build runs on the copies.
const sources = ["agent-manifest.json", "links.json"];
const staleCopies = [];
for (const name of sources) {
  const from = path.join(root, "agent", name);
  const to = path.join(publishDir, name);
  if (check) {
    if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to)))
      staleCopies.push(path.relative(root, to));
  } else {
    mkdirSync(publishDir, { recursive: true });
    copyFileSync(from, to);
  }
}
if (staleCopies.length) {
  console.error(
    `Stale generated agent output (run \`npm run agent:build\`):\n  ${staleCopies.join("\n  ")}`,
  );
  process.exit(1);
}

const networkArgs = [
  buildNetwork,
  `agent/${NETWORK}.hocon`,
  "--manifest",
  "public/agent/agent-manifest.json",
  "--runtime",
  "public/agent/runtime",
  "--out",
  `public/agent/${NETWORK}.network.json`,
  ...(check ? ["--check"] : []),
];
// MODULE_TYPELESS_PACKAGE_JSON is expected (see agent/CONFORMANCE.md); keep it out of the log.
const network = spawnSync(
  process.execPath,
  ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ...networkArgs],
  {
    cwd: root,
    stdio: "inherit",
  },
);
if (network.status !== 0) {
  console.error("build_network.mjs reported errors (see above).");
  process.exit(network.status ?? 1);
}
