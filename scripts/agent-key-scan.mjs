// Repeatable key audit for the agentic site (AW-41, #83).
// Scans every file the site publishes (public/agent/**, including the runtime and the
// bundle) and the agent source for strings that look like API keys, using the vendored
// checker's own files.secrets patterns plus extra shapes. Exit 1 on any finding.
// Offline; reads files only.
//
//   node scripts/agent-key-scan.mjs [--json]
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SecretScan } from "../agent/vendor/agentic-web/conformance/secret_scan.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Files and folders scanned, relative to the repository root. */
export const SCAN_ROOTS = [
  "public/agent",
  "agent/src",
  "agent/tests",
  "agent/garden_care.hocon",
  "agent/agent-manifest.json",
  "agent/links.json",
  "scripts",
  "src/lib/care",
  "data/care-rules",
];

const TEXT_EXT = new Set([
  ".js",
  ".mjs",
  ".ts",
  ".json",
  ".html",
  ".css",
  ".hocon",
  ".md",
  ".txt",
  ".svg",
  ".yml",
  ".yaml",
  ".map",
]);

/** Stand-in keys that tests and the checker type on purpose. Exact strings, not patterns. */
export const ALLOWED_LITERALS = ["test-not-a-key"];

/** Extra key shapes beyond SecretScan.PATTERNS (which the vendored checker also uses). */
export const EXTRA_PATTERNS = [
  { name: "sk- key (short)", pattern: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { name: "Google AIza key", pattern: /\bAIza[0-9A-Za-z_-]{30,}/g },
  {
    name: "Otari-style key",
    pattern: /\b(?:otk|otari)[_-](?:live|test|key|eu|us)?[_-]?[A-Za-z0-9]{20,}/gi,
  },
  { name: "Bearer literal", pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g },
  {
    name: "key assignment literal",
    pattern: /\b(?:api[_-]?key|apikey|secret|token)["']?\s*[:=]\s*["'][A-Za-z0-9_\-./+]{24,}["']/gi,
  },
];

const ENTROPY_MIN_BITS = 4.2;

export function shannon(s) {
  const counts = new Map();
  for (const ch of s) counts.set(ch, (counts.get(ch) || 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Long random-looking strings that are not hashes, identifiers or paths. */
function entropyHits(text) {
  const hits = [];
  // Addresses carry long path segments (photo ids); a key in a URL is still caught by the prefix patterns.
  text = text.replace(/https?:\/\/[^\s"'<>)\\]+/g, " ");
  for (const m of text.matchAll(/[A-Za-z0-9+/_-]{32,}={0,2}/g)) {
    const t = m[0];
    if (/^[0-9a-f]+$/i.test(t)) continue; // hex digests and git blob ids
    if (/^[A-Za-z]+$/.test(t)) continue; // letters only: words and identifiers
    if (!/\d/.test(t) || !/[A-Za-z]/.test(t)) continue;
    if (/^[a-z0-9/_.-]+$/.test(t)) continue; // lowercase kebab, snake, URL paths
    if (/ABCDEFGH|abcdefgh|01234567/.test(t)) continue; // alphabet constants
    if (shannon(t) < ENTROPY_MIN_BITS) continue;
    hits.push({ name: "high-entropy token", text: t, index: m.index });
  }
  return hits;
}

/** Findings in one text. Allow-listed stand-ins are removed first. */
export function scanText(text, { entropy = true } = {}) {
  let clean = text;
  for (const lit of ALLOWED_LITERALS) clean = clean.split(lit).join("");
  const found = [];
  for (const m of SecretScan.matches(clean)) found.push({ name: m.entry.name, text: m.text });
  for (const e of EXTRA_PATTERNS) {
    for (const m of clean.matchAll(e.pattern)) found.push({ name: e.name, text: m[0] });
  }
  if (entropy) found.push(...entropyHits(clean));
  return found.map((f) => ({ name: f.name, masked: SecretScan.mask(f.text) }));
}

function* walk(p) {
  const st = statSync(p, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isFile()) return yield p;
  for (const name of readdirSync(p)) {
    if (name === "node_modules" || name === ".git") continue;
    yield* walk(path.join(p, name));
  }
}

/** Scan the repository; returns { scanned, findings }. */
export function scanRepo(base = root) {
  const findings = [];
  let scanned = 0;
  for (const rel of SCAN_ROOTS) {
    for (const file of walk(path.join(base, rel))) {
      if (!TEXT_EXT.has(path.extname(file).toLowerCase())) continue;
      const text = readFileSync(file, "utf8");
      scanned += 1;
      // Fixtures in tests may look random; they still get every prefix pattern.
      const entropy = !rel.startsWith("agent/tests");
      for (const f of scanText(text, { entropy })) {
        findings.push({ file: path.relative(base, file).split(path.sep).join("/"), ...f });
      }
    }
  }
  return { scanned, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { scanned, findings } = scanRepo();
  if (process.argv.includes("--json")) console.log(JSON.stringify({ scanned, findings }, null, 2));
  else {
    for (const f of findings) console.error(`${f.file}: ${f.name} ${f.masked}`);
    console.log(`agent key scan: ${scanned} files, ${findings.length} finding(s).`);
  }
  process.exit(findings.length ? 1 : 0);
}
