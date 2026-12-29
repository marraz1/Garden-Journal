// Records / verifies SHA-256 hashes of the vendored third-party agent code.
//   node scripts/agent-vendor-manifest.mjs          rewrite agent/vendor/MANIFEST.json
//   node scripts/agent-vendor-manifest.mjs --check  fail if any vendored file differs
// Only run `rewrite` when deliberately re-pinning upstream (see agent/README.md).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "agent/vendor/MANIFEST.json");
const trees = {
  // Served to browsers; must equal skills/agentify-website/runtime upstream.
  runtime: "public/agent/runtime",
  // Skill scripts/templates/references, the runtime copy they import, and conformance.
  vendor: "agent/vendor/agentic-web",
};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

export function hashTree(rel) {
  const base = path.join(root, rel);
  const out = {};
  for (const file of walk(base).sort()) {
    if (path.basename(file) === "UPSTREAM.md") continue; // our provenance note, not upstream bytes
    const key = path.relative(base, file).split(path.sep).join("/");
    const bytes = readFileSync(file);
    out[key] = {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      // Same as `git hash-object --no-filters`: the upstream git blob id.
      gitBlob: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
    };
  }
  return out;
}

const current = Object.fromEntries(Object.entries(trees).map(([k, v]) => [k, hashTree(v)]));

if (process.argv.includes("--check")) {
  const recorded = JSON.parse(readFileSync(manifestPath, "utf8"));
  const problems = [];
  for (const k of Object.keys(trees)) {
    const a = recorded[k] ?? {};
    const b = current[k];
    for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[f]) !== JSON.stringify(b[f]))
        problems.push(`${trees[k]}/${f}: ${a[f] ? (b[f] ? "modified" : "missing") : "unexpected"}`);
    }
  }
  if (problems.length) {
    console.error(
      `Vendored agent code differs from the recorded manifest:\n  ${problems.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("Vendored agent code matches the manifest.");
} else {
  const { upstream } = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(manifestPath, JSON.stringify({ upstream, ...current }, null, 2) + "\n");
  console.log(`Wrote ${path.relative(root, manifestPath)}`);
}
