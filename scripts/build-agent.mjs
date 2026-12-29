// Bundles browser modules from agent/src/ into public/agent/ with esbuild.
//   node scripts/build-agent.mjs           build
//   node scripts/build-agent.mjs --check   build into memory, fail if committed output is stale
// It also publishes the network: agent/garden_care.hocon and agent/agent-manifest.json go through the
// vendored skill script build_network.mjs, which writes the .network.json, discovery files and bridge/.
import { build } from "esbuild";
import { readFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`agent build needs Node >= 22 (running ${process.version}).`);
  process.exit(1);
}

const check = process.argv.includes("--check");
const entries = {
  hello: "agent/src/hello.js",
  "bridge/bridge-actions": "agent/src/bridge/bridge-actions.js",
};

const result = await build({
  absWorkingDir: root,
  entryPoints: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, path.join(root, v)])),
  outdir: "public/agent",
  bundle: true,
  format: "esm",
  target: "es2022",
  platform: "browser",
  sourcemap: false,
  legalComments: "none",
  write: !check,
  logLevel: "warning",
});

if (check) {
  const stale = result.outputFiles.filter((f) => {
    if (!existsSync(f.path)) return true;
    return !Buffer.from(f.contents).equals(readFileSync(f.path));
  });
  if (stale.length) {
    console.error(
      `Stale generated agent output (run \`npm run agent:build\`):\n  ${stale.map((f) => path.relative(root, f.path)).join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("Agent output is up to date.");
} else {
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
