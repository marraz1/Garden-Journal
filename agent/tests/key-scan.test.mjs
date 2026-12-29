// AW-41 (#83): no key in any published file, the scanner catches what it should, and the
// vendored checker's files.secrets check passes over a local copy of public/agent.
// Offline: a loopback server only, no model, no router, no real key.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  ALLOWED_LITERALS,
  isBinary,
  root,
  scanRepo,
  scanText,
} from "../../scripts/agent-key-scan.mjs";

// Fake keys are assembled at run time so this file never holds a key-shaped literal.
const tail = (n) => "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5".repeat(3).slice(0, n);
const hex = (n) => "0123456789abcdef".repeat(8).slice(0, n);
const lower = (n) => "qwertyuiopasdfghjklzxcvbnm".repeat(2).slice(0, n);
const uuid = () => [hex(8), hex(4), hex(4), hex(4), hex(12)].join("-");
const FAKES = {
  openai: "sk-" + tail(40),
  openrouter: "sk-or-v1-" + hex(64),
  google: "AIza" + tail(35),
  anthropic: "sk-ant-" + tail(30),
  otari: "otk_" + tail(30),
  bearer: "Authorization: Bearer " + tail(40),
  assignment: 'apiKey: "' + tail(30) + '"',
  // D1: shapes with no prefix and no entropy to lean on.
  assignHex: 'const token = "' + hex(32) + '"',
  assignLower: 'api_key = "' + "abcdefghijklmnopqrst" + '"',
  assignLetters: 'secret: "' + "qwertyuiopasdfghjklzxcvb" + '"',
  urlParamKey: "https://x.example/v1?key=" + lower(20),
  urlParamK: "/p?a=1&k=" + hex(24),
  urlParamAccessToken: "?access_token=" + hex(30),
  uuidKey: 'apiKey: "' + uuid() + '"',
  // R1/R2: camelCase and other names, setters, headers, auth/sig parameters.
  camelRouterKey: 'routerKey = "' + lower(24) + '"',
  camelSecretKey: 'const secretKey = "' + hex(32) + '"',
  camelProviderKey: "providerKey: '" + lower(22) + "'",
  camelMyKey: 'myKey="' + lower(20) + '"',
  camelOtariKey: 'otariKey: "' + hex(40) + '"',
  credential: 'credential: "' + lower(24) + '"',
  authorization: 'authorization: "' + lower(24) + '"',
  auth: 'auth = "' + lower(24) + '"',
  pwd: 'pwd: "' + lower(24) + '"',
  passwd: 'passwd = "' + lower(24) + '"',
  bearerName: 'bearer: "' + lower(24) + '"',
  signature: 'signature: "' + hex(40) + '"',
  sig: 'sig = "' + hex(32) + '"',
  setKeyCall: 'client.setKey("' + lower(24) + '")',
  setApiKeyCall: 'setApiKey("' + lower(24) + '")',
  headerSet: 'headers.set("authorization", "Bearer ' + lower(24) + '")',
  headerSetXApi: "h.set('x-api-key', '" + lower(24) + "')",
  urlAuth: "/x?auth=" + hex(30),
  urlSig: "/x?a=1&sig=" + hex(30),
  urlSignature: "/x?signature=" + hex(30),
  hex64: "digest " + hex(64),
  entropy: "x=" + "q8Zr2Lm9Xv4Tn7Bc1Wd6Ys3Kh5Gf0JpA",
};

test("no key-like string in any published file, bundle, agent source or tests", () => {
  const { scanned, findings } = scanRepo();
  assert.ok(scanned > 50, `scanned only ${scanned} files`);
  assert.deepEqual(findings, []);
});

test("scanner catches each key shape (positive controls)", () => {
  for (const [name, text] of Object.entries(FAKES)) {
    assert.ok(scanText(text, { entropy: name === "entropy" }).length > 0, `${name} not detected`);
  }
});

test("a key split into adjacent string literals is joined (D3)", () => {
  const half = tail(16);
  const other = tail(16).split("").reverse().join("");
  const src = (q) => "const k = " + q + "sk-" + half + q + " + " + q + other + q + ";";
  for (const q of ['"', "'", "`"]) {
    assert.ok(scanText(src(q), { code: true }).length > 0, "split with " + q);
    assert.deepEqual(scanText(src(q)), [], "not joined for non-code");
  }
  assert.ok(scanText('x("sk-" + "' + tail(32) + '")', { code: true }).length > 0);
});

test("binary detection: known extension or mostly NUL; a stray NUL in text is scanned (R5)", () => {
  assert.equal(isBinary(Buffer.from("text"), ".png"), true);
  assert.equal(isBinary(Buffer.from("text"), ".WOFF2"), true);
  assert.equal(isBinary(Buffer.alloc(100), ".js"), true);
  assert.equal(
    isBinary(Buffer.concat([Buffer.from("const a = 1;"), Buffer.from([0])]), ".js"),
    false,
  );
  assert.equal(isBinary(Buffer.from("plain text"), ".txt"), false);
  assert.equal(isBinary(Buffer.alloc(0), ".js"), false);
});

test("scanner reports masked values only", () => {
  const [hit] = scanText(FAKES.openai);
  assert.ok(hit.masked.length < FAKES.openai.length);
  assert.ok(!JSON.stringify(hit).includes(FAKES.openai));
});

test("allow-listed stand-in keys are ignored, near-misses are not", () => {
  assert.deepEqual(ALLOWED_LITERALS, ["test-not-a-key"]);
  assert.deepEqual(scanText("type test-not-a-key into the field"), []);
  assert.ok(scanText("sk-" + tail(40) + "test-not-a-key").length > 0);
});

test("ordinary text is not flagged (hashes, urls, kebab ids, templates)", () => {
  const clean = [
    "git blob " + "a1b2c3d4".repeat(5),
    "see https://example.lt/media/viesa/saugykla/2024/1/3w7zBheECNE",
    "garden-assistant-region-plan-preview-table-heading",
    "Authorization: `Bearer ${key}`",
  ].join("\n");
  assert.deepEqual(scanText(clean), []);
});

test("checker files.secrets passes on public/agent", async () => {
  const base = path.join(root, "public/agent");
  const server = createServer((req, res) => {
    let p = path.join(base, decodeURIComponent(new URL(req.url, "http://x").pathname));
    try {
      if (statSync(p).isDirectory()) p = path.join(p, "index.html");
      const body = readFileSync(p);
      const type =
        {
          ".js": "text/javascript",
          ".json": "application/json",
          ".html": "text/html",
          ".css": "text/css",
        }[path.extname(p)] ?? "application/octet-stream";
      res.writeHead(200, { "content-type": type, "access-control-allow-origin": "*" });
      res.end(body);
    } catch {
      res.writeHead(404, { "access-control-allow-origin": "*" });
      res.end("not found");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const out = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["agent/vendor/agentic-web/conformance/check_site.mjs", url, "--files-only", "--json"],
        { cwd: root, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } },
      );
      let stdout = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.on("error", reject);
      child.on("close", () => resolve(stdout));
    });
    const report = JSON.parse(out);
    const check = report.checks.find((c) => c.id === "files.secrets");
    assert.equal(check?.status, "pass", JSON.stringify(check));
  } finally {
    server.close();
  }
});
