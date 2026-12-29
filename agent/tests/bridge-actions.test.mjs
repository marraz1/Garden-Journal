// node --test agent/tests/bridge-actions.test.mjs
// AW-43: the bridge shares only the list_care_rules read, and returns what the public page returns.
// Runs the committed bundle public/agent/bridge/bridge-actions.js (what other sites load) in the
// vendored runtime's ActionRegistry. No model is called, nothing goes over the network.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { ActionRegistry } from "../../public/agent/runtime/actions.js";
import { buildActions } from "../src/site-actions.js";
import { registerActions } from "../../public/agent/bridge/bridge-actions.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const json = (...p) => JSON.parse(readFileSync(path.join(root, ...p), "utf8"));
const SCOPE = { base: "http://localhost:8080", network: "garden_care" };

// The public page's object, built from the same sources as the page (see site-actions.test.mjs).
const bundled = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export { createGardenPage } from "./src/lib/care/agent-page";
export { createDemoState } from "./src/lib/care/demo";
export { careRuleSetSchema, varietiesFileSchema } from "./src/lib/care/schema";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "warning",
});
const lib = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`
);
const ruleFiles = readdirSync(path.join(root, "data/care-rules"))
  .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
  .sort();
const publicPage = () =>
  lib.createGardenPage({
    state: lib.createDemoState({
      seed: json("data/demo-garden.json"),
      today: () => "2026-06-10",
      storage: { getItem: () => null, setItem() {}, removeItem() {} },
    }),
    rules: lib.careRuleSetSchema.parse(ruleFiles.map((f) => json("data/care-rules", f))),
    varieties: lib.varietiesFileSchema.parse(json("data/varieties.json")),
  });

// The registry's catalog hides callerOrigins, so the definitions are recorded as they are registered.
function bridgeRegistry(definitions = []) {
  const registry = new ActionRegistry();
  registerActions({
    register: (definition) => {
      definitions.push(definition);
      return registry.register(SCOPE, definition);
    },
  });
  return registry;
}
const callRead = async (registry, args) => {
  const ref = registry.catalog(SCOPE).find((a) => a.name === "list_care_rules").ref;
  const plan = registry.prepare({ kind: "action", action: ref, arguments: args });
  const receipts = await registry.execute(plan, async () => true, "t-bridge");
  return receipts[0];
};

test("AW-43 AC-1: the bridge shares exactly one action, a read for any site", () => {
  const definitions = [];
  const catalog = bridgeRegistry(definitions).catalog(SCOPE);
  assert.equal(catalog.length, 1);
  assert.deepEqual(
    definitions.map((a) => ({
      name: a.name,
      effect: a.effect,
      availability: a.availability,
      callerOrigins: a.callerOrigins,
    })),
    [{ name: "list_care_rules", effect: "read", availability: "bridge", callerOrigins: ["*"] }],
  );
});

test("AW-43 AC-1: no write, no garden read and no dialog is reachable through the bridge", () => {
  const catalog = bridgeRegistry().catalog(SCOPE);
  for (const name of [
    "add_plant",
    "complete_task",
    "reschedule_task",
    "apply_care_plan",
    "get_garden_state",
    "preview_care_plan",
  ]) {
    assert.ok(!catalog.some((a) => a.name === name), `${name} must not be shared`);
  }
  assert.ok(catalog.every((a) => a.effect === "read" && !a.confirmsInWindow));
  // The module's own source (not the bundled libraries) imports no page code, and the garden's
  // storage is never reached: see the localStorage test below.
  const code = readFileSync(path.join(root, "agent/src/bridge/bridge-actions.js"), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
    .join("\n");
  assert.doesNotMatch(code, /site-actions|page\.js|localStorage|sessionStorage|fetch\(|document\./);
});

test("AW-43: the bridge manifest names the module and the page manifest lists the read", () => {
  const bridge = json("public/agent/bridge/agent-manifest.json");
  assert.equal(bridge.actions.module, "./bridge-actions.js");
  const manifest = json("agent/agent-manifest.json");
  assert.ok(manifest.actions.agentTools.includes("list_care_rules"));
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
});

test("AW-43 AC-3: the shared read returns what the public page's list_care_rules returns", async () => {
  const registry = bridgeRegistry();
  const page = publicPage();
  const pageAction = buildActions(page).find((d) => d.name === "list_care_rules");
  const queries = [
    {},
    { species: "apple" },
    { species: "apple", varietyGroup: "winter" },
    { taskType: "spraying" },
    { month: 4 },
    { species: "tomato", taskType: "watering", month: 7 },
    { species: "carrot", month: 12 },
  ];
  for (const args of queries) {
    const shared = await callRead(registry, args);
    assert.equal(shared.status, "succeeded", JSON.stringify(args));
    assert.deepEqual(shared.result, pageAction.execute(args), JSON.stringify(args));
  }
  // The dataset is not empty and spraying rules keep their label notice.
  const spraying = await callRead(registry, { taskType: "spraying" });
  assert.ok(spraying.result.rules.length > 0);
  assert.ok(spraying.result.rules.every((r) => typeof r.safetyNotice === "string"));
});

test("AW-43: the shared input schema matches the page's, and bad input is refused", async () => {
  const registry = bridgeRegistry();
  const pageAction = buildActions(publicPage()).find((d) => d.name === "list_care_rules");
  const shared = registry.catalog(SCOPE)[0];
  for (const key of ["species", "varietyGroup", "taskType", "month"]) {
    const strip = (schema) => ({ ...schema, description: undefined }); // wording differs on purpose
    assert.deepEqual(
      strip(shared.inputSchema.properties[key]),
      strip(pageAction.inputSchema.properties[key]),
      key,
    );
  }
  assert.equal(shared.inputSchema.additionalProperties, false);
  for (const args of [{ species: "banana" }, { month: 13 }, { extra: 1 }]) {
    await assert.rejects(() => callRead(registry, args), JSON.stringify(args));
  }
});

test("AW-43: the bridge never reads or writes the visitor's saved garden", async () => {
  const writes = [];
  globalThis.localStorage = {
    getItem: (k) => (writes.push(["get", k]), null),
    setItem: (k) => writes.push(["set", k]),
    removeItem: (k) => writes.push(["remove", k]),
  };
  try {
    await callRead(bridgeRegistry(), { species: "pear" });
  } finally {
    delete globalThis.localStorage;
  }
  assert.deepEqual(writes, []);
});

test("AW-43: care-data.js lists every rule file in data/care-rules", () => {
  const source = readFileSync(path.join(root, "agent/src/bridge/care-data.js"), "utf8");
  const imported = [...source.matchAll(/care-rules\/([^"]+\.json)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(imported, ruleFiles);
});
