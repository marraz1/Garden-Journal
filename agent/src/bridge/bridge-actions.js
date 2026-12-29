// The actions this site shares with other agent sites through its action bridge (AW-43).
// Bundled by scripts/build-agent.mjs into public/agent/bridge/bridge-actions.js; the skill's
// build then names that file in bridge/agent-manifest.json (never edit that file by hand).
//
// The bridge loads this module in a hidden frame on OUR origin, which has no page. So:
//   - it shares exactly one action, list_care_rules: a read of the public dataset. No write,
//     no read of any visitor's garden, no page code;
//   - it builds its own page object over a fresh in-memory demo state. The state uses a throw-away
//     storage so it can never read or overwrite the visitor's real demo garden, which lives in
//     this origin's localStorage;
//   - the answer comes from the same page method (listCareRules) the public page's own
//     list_care_rules calls, so both return the same data.
import { createGardenPage } from "../../../src/lib/care/agent-page";
import { createDemoState } from "../../../src/lib/care/demo";
import { careRuleSetSchema, varietiesFileSchema } from "../../../src/lib/care/schema";
import { todayInAppZone } from "../../../src/lib/dates";
import demoGarden from "../../../data/demo-garden.json";
import varietiesData from "../../../data/varieties.json";
import { RULE_FILES } from "./care-data.js";

/**
 * Every site on the web. Allowed here because the read returns only what the public page
 * already shows (the care-rules dataset). The spec (section 6.7) accepts "*" for exactly this case;
 * the owner still has to confirm it (agent/OPEN-ASSETS.md). A write must never use this.
 */
export const EVERY_SITE = ["*"];

/** Throw-away storage: the bridge frame shares localStorage with the page and must not touch it. */
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

/**
 * Build the page object the read runs on: fresh state, the full rule set.
 *
 * :return: The page object (createGardenPage).
 */
export function createBridgePage() {
  const state = createDemoState({
    seed: demoGarden,
    today: () => todayInAppZone(),
    storage: memoryStorage(),
  });
  return createGardenPage({
    state,
    rules: careRuleSetSchema.parse(RULE_FILES),
    varieties: varietiesFileSchema.parse(varietiesData),
  });
}

/**
 * Describe the shared read.
 *
 * :param page: The page object.
 * :return: The action definition.
 */
export function buildBridgeActions(page) {
  const facts = page.schemaFacts();
  return [
    {
      // The page's own action has the same name and input, so the network's instructions fit both.
      name: "list_care_rules",
      description:
        "Look up the care rules in the Garden Care dataset: when each task is done for a fruit tree, berry or vegetable, why, and the source. Use it to answer how or when to care for a species instead of answering from memory; every rule has a source. All filters are optional and combine. Returns ok true with rules, or an empty list with a note when nothing matches: then say no rule exists. Spraying rules carry a label notice; repeat it, and never name a product or dose. Changes nothing and reads nothing about any visitor.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          species: {
            type: "string",
            enum: facts.species,
            description: "Only rules for this species.",
          },
          varietyGroup: {
            type: "string",
            enum: facts.varietyGroups,
            description:
              "Only rules that apply to this variety group (rules for all varieties are included).",
          },
          taskType: {
            type: "string",
            enum: facts.taskTypes,
            description: "Only rules that create this type of task.",
          },
          month: {
            type: "integer",
            minimum: 1,
            maximum: 12,
            description: "Only rules whose window includes this month (1 = January).",
          },
        },
      },
      execute: (args) => page.listCareRules(args),
    },
  ];
}

/**
 * The bridge calls this export.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  for (const definition of buildBridgeActions(createBridgePage())) actions.register(definition);
}
