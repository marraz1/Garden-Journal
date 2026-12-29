// Builds the shared care entry (src/lib/care/demo/index.ts) as the browser would get it and
// fails when the minified JS exceeds the budget (AW-37: first load < 300 kB excluding the runtime).
// The spec does not say raw or gzip; raw minified bytes is the stricter reading, so it is the gate.
//   node scripts/measure-agent-bundle.mjs [--json]
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = await measureAgentBundle();
  console.log(`agent bundle: ${m.raw} B raw, ${m.gzip} B gzip (budget ${BUDGET_BYTES} B raw)`);
  for (const i of m.inputs.slice(0, 8)) console.log(`  ${String(i.bytes).padStart(7)}  ${i.file}`);
  if (m.raw > BUDGET_BYTES) {
    console.error("Over budget.");
    process.exit(1);
  }
}
