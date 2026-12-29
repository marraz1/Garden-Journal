// Builds the shared care entry (src/lib/care/demo/index.ts) as the browser would get it and
// fails when the minified JS exceeds the budget (AW-37: first load < 300 kB excluding the runtime).
// The spec does not say raw or gzip; raw minified bytes is the stricter reading, so it is the gate.
//   node scripts/measure-agent-bundle.mjs [--json]
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shippedBuildOptions } from "./agent-entries.mjs";

export const BUDGET_BYTES = 300 * 1000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function measureAgentBundle(entry = "src/lib/care/demo/index.ts") {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [path.join(root, entry)],
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    platform: "browser",
    write: false,
    legalComments: "none",
    metafile: true,
    logLevel: "silent",
  });
  const [out] = result.outputFiles;
  const inputs = Object.entries(Object.values(result.metafile.outputs)[0].inputs)
    .map(([file, v]) => ({ file, bytes: v.bytesInOutput }))
    .sort((a, b) => b.bytes - a.bytes);
  return { raw: out.contents.length, gzip: gzipSync(out.contents).length, inputs };
}

/**
 * Measure the files the page really loads (everything in agent-entries.mjs, minified, runtime
 * excluded). The 300 kB budget applies to their sum; the care data is fetched as JSON, not JS.
 */
export async function measureShippedBundles() {
  const result = await build(shippedBuildOptions(root));
  const files = result.outputFiles
    .map((f) => ({
      file: path.basename(f.path),
      raw: f.contents.length,
      gzip: gzipSync(f.contents).length,
    }))
    .sort((a, b) => b.raw - a.raw);
  return {
    raw: files.reduce((n, f) => n + f.raw, 0),
    gzip: files.reduce((n, f) => n + f.gzip, 0),
    files,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = await measureAgentBundle();
  console.log(`agent bundle: ${m.raw} B raw, ${m.gzip} B gzip (budget ${BUDGET_BYTES} B raw)`);
  for (const i of m.inputs.slice(0, 8)) console.log(`  ${String(i.bytes).padStart(7)}  ${i.file}`);
  const shipped = await measureShippedBundles();
  console.log(
    `shipped JS (page, i18n, site-actions, site, ui): ${shipped.raw} B raw, ${shipped.gzip} B gzip`,
  );
  for (const f of shipped.files) console.log(`  ${String(f.raw).padStart(7)}  ${f.file}`);
  if (m.raw > BUDGET_BYTES || shipped.raw > BUDGET_BYTES) {
    console.error("Over budget.");
    process.exit(1);
  }
}
