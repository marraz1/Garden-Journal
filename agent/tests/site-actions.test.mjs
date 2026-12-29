// node --test agent/tests/site-actions.test.mjs
// Registers the real site actions in the vendored runtime's ActionRegistry (so its schema
// checks and 64 KB limit apply) over the real page logic (src/lib/care/agent-page.ts,
// bundled in memory with esbuild). No model is called.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { ActionRegistry } from "../../public/agent/runtime/actions.js";
import { buildActions, registerActions } from "../src/site-actions.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const json = (...p) => JSON.parse(readFileSync(path.join(root, ...p), "utf8"));
const TODAY = "2026-06-10";

// Bundle the TypeScript page logic once; node cannot import it directly (path alias, no extensions).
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

const rawRules = readdirSync(path.join(root, "data/care-rules"))
  .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "rules.schema.json")
  .sort()
  .map((f) => json("data/care-rules", f));
const rules = lib.careRuleSetSchema.parse(rawRules);
const varieties = lib.varietiesFileSchema.parse(json("data/varieties.json"));
const seed = json("data/demo-garden.json");

const SCOPE = { base: "http://localhost:8080", network: "garden_care" };
const approve = async () => true;
const decline = async () => false;

async function setup() {
  const storage = new Map();
  const state = lib.createDemoState({
    seed,
    today: () => TODAY,
    storage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => void storage.set(k, v),
      removeItem: (k) => void storage.delete(k),
    },
  });
  const page = lib.createGardenPage({ state, rules, varieties });
  const registry = new ActionRegistry();
  await registerActions({ register: registry.register.bind(registry, SCOPE) }, page);
  const ref = (name) => registry.catalog(SCOPE).find((a) => a.name === name).ref;
  const call = async (name, args = {}, confirm = approve) => {
    const plan = registry.prepare({ kind: "action", action: ref(name), arguments: args });
    const receipts = await registry.execute(plan, confirm, `t-${name}`);
    return receipts === null ? null : receipts[0];
  };
  const stateJson = () => JSON.stringify(state.getState().garden);
  return { state, page, registry, call, ref, stateJson };
}

const EXPECTED = {
  get_garden_state: "read",
  list_care_rules: "read",
  preview_care_plan: "read",
  add_plant: "write",
  complete_task: "write",
  reschedule_task: "write",
  apply_care_plan: "irreversible",
};

test("AW-21/22/23: every action is registered, local-only, with the right effect", async () => {
  const { registry } = await setup();
  const catalog = registry.catalog(SCOPE);
  assert.deepEqual(Object.fromEntries(catalog.map((a) => [a.name, a.effect])), EXPECTED);
  for (const a of catalog) {
    assert.equal(a.availability, "local-only");
    assert.equal(a.inputSchema.additionalProperties, false);
    assert.ok(a.description.length > 60, a.name);
    for (const [key, prop] of Object.entries(a.inputSchema.properties)) {
      assert.ok(prop.description || prop.enum, `${a.name}.${key} needs a description`);
    }
  }
});

test("schemas carry enums built from the data", async () => {
  const { page } = await setup();
  const defs = Object.fromEntries(buildActions(page).map((d) => [d.name, d.inputSchema]));
  assert.ok(defs.add_plant.properties.species.enum.includes("apple"));
  assert.ok(defs.add_plant.properties.bedId.enum.includes("bed-orchard"));
  assert.ok(defs.list_care_rules.properties.varietyGroup.enum.includes("summer"));
  assert.ok(defs.list_care_rules.properties.taskType.enum.includes("spraying"));
  assert.ok(defs.preview_care_plan.properties.species.items.enum.includes("tomato"));
});

test("invalid arguments are rejected by schema validation before anything runs", async () => {
  const { call, stateJson } = await setup();
  const before = stateJson();
  const bad = [
    ["list_care_rules", { species: "banana" }],
    ["list_care_rules", { month: 13 }],
    ["list_care_rules", { month: "7" }],
    ["list_care_rules", { extra: true }],
    ["preview_care_plan", { from: "2026-02-30" }],
    ["preview_care_plan", { plantIds: [] }],
    ["preview_care_plan", { taskTypes: ["dancing"] }],
    ["add_plant", { species: "apple", plantedYear: 2020 }],
    ["add_plant", { bedId: "bed-nope", species: "apple", plantedYear: 2020 }],
    ["add_plant", { bedId: "bed-orchard", species: "apple", plantedYear: "2020" }],
    ["add_plant", { bedId: "bed-orchard", species: "apple", plantedYear: 2020, quantity: 0 }],
    ["complete_task", {}],
    ["complete_task", { taskId: "x".repeat(65) }],
    ["reschedule_task", { taskId: "seed-water-tomato" }],
    ["reschedule_task", { taskId: "seed-water-tomato", date: "2026-13-01" }],
    ["apply_care_plan", {}],
    ["apply_care_plan", { planVersion: "pv1-x", selectedProposalIds: [] }],
  ];
  for (const [name, args] of bad) {
    await assert.rejects(() => call(name, args), `${name} ${JSON.stringify(args)}`);
  }
  assert.equal(before, stateJson());
});

test("read actions return the documented shape under 64 KB and change nothing", async () => {
  const { call, stateJson } = await setup();
  const before = stateJson();
  const s = await call("get_garden_state");
  assert.equal(s.status, "succeeded");
  assert.equal(s.result.today, TODAY);
  assert.ok(s.result.plants.length > 0 && s.result.tasks.length > 0 && s.result.beds.length > 0);
  const r = await call("list_care_rules", { species: "apple", taskType: "pruning" });
  assert.ok(r.result.rules.length > 0);
  const none = await call("list_care_rules", { species: "carrot", taskType: "spraying", month: 1 });
  assert.deepEqual(none.result.rules, []);
  assert.match(none.result.note, /No care rule/);
  const p = await call("preview_care_plan", {});
  assert.match(p.result.planVersion, /^pv1-[0-9a-f]{14}$/);
  for (const k of ["proposed", "skipped", "warnings"]) assert.ok(Array.isArray(p.result[k]), k);
  for (const rec of [s, r, none, p]) assert.ok(JSON.stringify(rec.result).length < 65536);
  assert.equal(before, stateJson());
});

test("add_plant resolves the variety group or reports unmapped", async () => {
  const { call } = await setup();
  const mapped = await call("add_plant", {
    bedId: "bed-orchard",
    species: "apple",
    variety: "Melba",
    plantedYear: 2020,
  });
  assert.equal(mapped.result.plant.varietyGroup, "summer");
  const unmapped = await call("add_plant", {
    bedId: "bed-orchard",
    species: "apple",
    variety: "Nonesuch",
    plantedYear: 2020,
  });
  assert.equal(unmapped.result.plant.varietyGroup, "unmapped");
});

test("unknown ids and invalid dates are refused with a reason and change nothing", async () => {
  const { call, stateJson, state } = await setup();
  const open = state.getState().garden.tasks.find((t) => t.status === "open");
  const before = stateJson();
  const cases = [
    ["complete_task", { taskId: "task-nope" }, "not-found"],
    ["reschedule_task", { taskId: "task-nope", date: "2026-09-01" }, "not-found"],
    ["reschedule_task", { taskId: open.id, date: "3000-01-01" }, "invalid-date"],
    ["reschedule_task", { taskId: open.id, date: "2026-02-29" }, "invalid-date"],
  ];
  for (const [name, args, reason] of cases) {
    const out = await call(name, args).catch((e) => ({
      result: { ok: false, reason: "schema", e },
    }));
    assert.equal(out.result.ok, false, name);
    assert.ok(
      out.result.reason === reason || out.result.reason === "schema",
      `${name}: ${out.result.reason}`,
    );
  }
  assert.equal(before, stateJson());
});

test("complete_task and reschedule_task update the garden like the buttons", async () => {
  const { call, state } = await setup();
  const g = () => state.getState().garden;
  const open = g().tasks.find((t) => t.status === "open" && t.recurrence === null);
  const moved = await call("reschedule_task", { taskId: open.id, date: "2026-09-01" });
  assert.equal(moved.result.task.dueDate, "2026-09-01");
  const done = await call("complete_task", { taskId: open.id });
  assert.equal(done.result.task.status, "done");
  assert.equal(g().tasks.find((t) => t.id === open.id).status, "done");
});

test("apply_care_plan: declined confirmation writes nothing", async () => {
  const { call, stateJson } = await setup();
  const p = await call("preview_care_plan", {});
  const before = stateJson();
  const out = await call("apply_care_plan", { planVersion: p.result.planVersion }, decline);
  assert.equal(out, null);
  assert.equal(before, stateJson());
});

test("apply_care_plan: refuses unknown and stale versions without writing", async () => {
  const { call, stateJson } = await setup();
  const before = stateJson();
  const unknown = await call("apply_care_plan", { planVersion: "pv1-00000000000000" });
  assert.equal(unknown.result.reason, "unknown-plan");
  const p = await call("preview_care_plan", {});
  await call("add_plant", { bedId: "bed-orchard", species: "pear", plantedYear: 2020 });
  const after = stateJson();
  const stale = await call("apply_care_plan", { planVersion: p.result.planVersion });
  assert.equal(stale.result.reason, "stale-plan");
  assert.equal(after, stateJson());
  assert.notEqual(before, after);
});

test("apply_care_plan: idempotent, selectable, with recurrence, reasons and spraying notice", async () => {
  const { call, state } = await setup();
  const p = await call("preview_care_plan", {});
  const pick = p.result.proposed.slice(0, 3).map((x) => x.proposalId);
  const some = await call("apply_care_plan", {
    planVersion: p.result.planVersion,
    selectedProposalIds: pick,
  });
  assert.equal(some.result.createdCount, 3);
  const again = await call("apply_care_plan", {
    planVersion: p.result.planVersion,
    selectedProposalIds: pick,
  });
  assert.equal(again.result.createdCount, 0);
  assert.equal(again.result.alreadyApplied, 3);
  assert.equal(state.getState().garden.tasks.filter((t) => t.proposalId).length, 3);

  // Fresh garden: whole plan, twice.
  const s2 = await setup();
  const p2 = await s2.call("preview_care_plan", {});
  const full = await s2.call("apply_care_plan", { planVersion: p2.result.planVersion });
  assert.equal(full.result.createdCount, p2.result.proposedCount);
  const dup = await s2.call("apply_care_plan", { planVersion: p2.result.planVersion });
  assert.equal(dup.result.createdCount, 0);
  const tasks = s2.state.getState().garden.tasks.filter((t) => t.proposalId);
  assert.equal(tasks.length, p2.result.proposedCount);
  assert.ok(tasks.some((t) => t.recurrence !== null));
  assert.ok(tasks.every((t) => /Source: /.test(t.notes)));
  const spray = tasks.filter((t) => t.type === "spraying");
  assert.ok(spray.length > 0);
  assert.ok(spray.every((t) => t.notes.includes("follow its label")));
});

for (const count of [60, 100]) {
  test(`results stay under 64 KB through the registry with ${count} plants`, async () => {
    const { call, state } = await setup();
    const species = ["apple", "tomato", "pear", "cucumber", "carrot", "raspberry"];
    for (let i = 0; state.getState().garden.plants.length < count; i++) {
      const r = state.addPlant({
        species: species[i % species.length],
        variety: i % 3 === 0 ? "Unknown cultivar" : null,
        plantedYear: 2020,
        bedId: "bed-orchard",
      });
      assert.ok(r.ok, JSON.stringify(r));
    }
    const p = await call("preview_care_plan", {});
    assert.equal(p.status, "succeeded");
    assert.match(p.result.planVersion, /^pv1-/);
    assert.ok(JSON.stringify(p.result).length <= 60000);
    for (const [name, args] of [
      ["get_garden_state", {}],
      ["list_care_rules", {}],
    ]) {
      const out = await call(name, args);
      assert.equal(out.status, "succeeded", name);
      assert.equal(out.result.ok, true, name);
    }
    // A plan over the 200-task batch limit is refused cleanly; a selection applies.
    if (p.result.proposedCount > 200) {
      const tooMany = await call("apply_care_plan", { planVersion: p.result.planVersion });
      assert.equal(tooMany.result.reason, "limit-exceeded");
    }
    const ok = await call("apply_care_plan", {
      planVersion: p.result.planVersion,
      selectedProposalIds: p.result.proposed.slice(0, 3).map((x) => x.proposalId),
    });
    assert.equal(ok.result.createdCount, 3);
  });
}

test("after a partial apply the old planVersion is stale; a re-preview works", async () => {
  const { call } = await setup();
  const p = await call("preview_care_plan", {});
  const first = p.result.proposed[0].proposalId;
  const part = await call("apply_care_plan", {
    planVersion: p.result.planVersion,
    selectedProposalIds: [first],
  });
  assert.equal(part.result.createdCount, 1);
  const stale = await call("apply_care_plan", { planVersion: p.result.planVersion });
  assert.equal(stale.result.reason, "stale-plan");
  const again = await call("preview_care_plan", {});
  assert.notEqual(again.result.planVersion, p.result.planVersion);
  const rest = await call("apply_care_plan", { planVersion: again.result.planVersion });
  assert.equal(rest.result.createdCount, p.result.proposedCount - 1);
});
