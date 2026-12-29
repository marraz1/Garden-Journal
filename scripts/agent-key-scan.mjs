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
  "public",
  "agent/src",
  "agent/tests",
  "agent/garden_care.hocon",
  "agent/agent-manifest.json",
  "agent/links.json",
  "scripts",
  "src/lib/care",
  "data/care-rules",
];

/** Files whose string literals are joined before scanning (a key can be split with +). */
const CODE_EXT = new Set([".js", ".mjs", ".ts", ".html"]);

const BINARY_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".wasm",
  ".zip",
  ".gz",
  ".pdf",
]);

/** Binary: a known binary extension, or more than 10% NUL bytes in the first 8 kB. A stray NUL in text is scanned. */
export function isBinary(buf, ext = "") {
  if (BINARY_EXT.has(ext.toLowerCase())) return true;
  const head = buf.subarray(0, 8000);
  if (head.length === 0) return false;
  let nul = 0;
  for (const b of head) if (b === 0) nul += 1;
  return nul / head.length > 0.1;
}

/** "sk-aaa" + "bbb" -> "sk-aaabbb", repeated until nothing joins. */
export function joinLiterals(text) {
  const re = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1\s*\+\s*\1((?:(?!\1)[^\\\n]|\\.)*)\1/g;
  let prev;
  do {
    prev = text;
    text = text.replace(re, (_m, q, a, b) => q + a + b + q);
  } while (text !== prev);
  return text;
}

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
    // No entropy test: hex, UUID-like, lowercase-only and letters-only values all count.
    name: "key-like assignment",
    pattern:
      /(?:api[_-]?key|access[_-]?token|secret|token|passw(?:or)?d|pwd|credential|authorization|auth|bearer|sig(?:nature)?|key|\bk)["']?\s*[:=]\s*["'`]?(?:Bearer\s+)?[A-Za-z0-9_\-+/=]{20,}/gi,
  },
  {
    name: "key setter or header literal",
    pattern:
      /(?:\bset\w*(?:key|token|secret)\(\s*|\.(?:set|append|setHeader)\(\s*["'`](?:authorization|x-api-key|api-key)["'`]\s*,\s*)["'`](?:Bearer\s+)?[A-Za-z0-9_\-+/=]{20,}/gi,
  },
  {
    name: "key-like URL parameter",
    pattern:
      /[?&;](?:api[_-]?key|apikey|access[_-]?token|token|secret|key|k|auth|authorization|sig|signature|credential|password|pwd|bearer)=[A-Za-z0-9_\-./+=%]{20,}/gi,
  },
  {
    name: "UUID assigned to a key-like name",
    pattern:
      /(?:key|token|secret|passw(?:or)?d|pwd|credential|auth|sig(?:nature)?)["']?\s*[:=]\s*["'`]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  },
  { name: "64-character hex string", pattern: /(?<![0-9A-Za-z])[0-9a-fA-F]{64}(?![0-9A-Za-z])/g },
];

/**
 * Current files that legitimately match a rule. Exact path and exact matched text only,
 * each with the reason. Add nothing here without checking the string is not a key.
 */
export const ALLOWED_MATCHES = [
  {
    file: "public/agent/runtime/byok.js",
    text: ["KEY", ' = "nsweb-byok-profiles-v1'].join(""), // split so this file does not match itself
    reason:
      "STORE_KEY: the localStorage item name the runtime keeps its profiles under, not a secret.",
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
function scanRaw(text, { entropy = true, code = false } = {}) {
  let clean = code ? joinLiterals(text) : text;
  for (const lit of ALLOWED_LITERALS) clean = clean.split(lit).join("");
  const found = [];
  for (const m of SecretScan.matches(clean)) found.push({ name: m.entry.name, text: m.text });
  for (const e of EXTRA_PATTERNS) {
    for (const m of clean.matchAll(e.pattern)) found.push({ name: e.name, text: m[0] });
  }
  if (entropy) found.push(...entropyHits(clean));
  return found.map((f) => ({ name: f.name, text: f.text, masked: SecretScan.mask(f.text) }));
}

/** Findings in one text, masked (the raw text never leaves this module). */
export function scanText(text, options) {
  return scanRaw(text, options).map(({ name, masked }) => ({ name, masked }));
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
      const buf = readFileSync(file);
      if (isBinary(buf, path.extname(file))) continue;
      const text = buf.toString("utf8");
      scanned += 1;
      // Fixtures in tests may look random; they still get every prefix pattern.
      const entropy = !rel.startsWith("agent/tests");
      for (const f of scanRaw(text, {
        entropy,
        code: CODE_EXT.has(path.extname(file).toLowerCase()),
      })) {
        const rel2 = path.relative(base, file).split(path.sep).join("/");
        if (ALLOWED_MATCHES.some((a) => a.file === rel2 && a.text === f.text)) continue;
        findings.push({ file: rel2, name: f.name, masked: f.masked });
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
