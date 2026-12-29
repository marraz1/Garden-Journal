// Bundles browser modules from agent/src/ into public/agent/ with esbuild.
//   node scripts/build-agent.mjs           build
//   node scripts/build-agent.mjs --check   build into memory, fail if committed output is stale
// Later stories extend this with the skill's build_network.mjs step.
import { build } from "esbuild";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`agent build needs Node >= 22 (running ${process.version}).`);
  process.exit(1);
}

const check = process.argv.includes("--check");
const entries = { hello: "agent/src/hello.js" };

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
