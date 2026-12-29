// Registers the Garden Care site actions with the agent runtime (spec §6.4, AW-21..23).
// agent-manifest.json loads this module through "actions.module"; only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps one method of the page object (App.page, built from
// src/lib/care/agent-page.ts), the same method the page's buttons call. No business
// rules live here: this file only describes the actions, builds the enums from real
// data and forwards the call. Page methods return {ok:false, reason, field} to refuse.
//
// Not exposed to the model: reset, deleting the garden, anything reading the key or storage.

/** Largest argument the schemas below accept for ids (page ids are at most 64 characters). */
const ID_MAX = 64;

const id = (description) => ({ type: "string", minLength: 1, maxLength: ID_MAX, description });

/**
 * Describe the site's actions.
 *
 * :param page: The page object (App.page).
 * :return: The action definitions in registration order.
 */
export function buildActions(page) {
  // Enums come from the data, so the model cannot invent a species, bed or group.
  const facts = page.schemaFacts();

  return [
    {
      name: "get_garden_state",
      description:
        "Read the visitor's demo garden: today's date and weekday, beds, plants (species, variety, variety group, age), open and recently done tasks with ids, and the task types. Call it before answering anything about the garden and again in each turn that needs it, because the visitor can also change the garden on the page. Returns ok true with the state. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => page.getGardenState(),
    },
    {
      name: "list_care_rules",
      description:
        "Look up the care rules in the dataset: when each task is done, why, and the source. Use it to answer how or when to care for a species instead of answering from memory; every rule has a source. All filters are optional and combine. Returns ok true with rules, or an empty list with a note when nothing matches: then say no rule exists. Spraying rules carry a label notice; repeat it, and never name a product or dose. Changes nothing.",
      effect: "read",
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
              "Only rules that apply to this variety group (rules for all varieties are included). Plants list their group in website_get_garden_state.",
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
    {
      name: "preview_care_plan",
      description:
        "Build a care plan for the visitor's plants from the rules, without changing anything. Returns ok true, a planVersion token, proposed tasks (each with a proposalId, date, plant, type, title and source), skipped plants with the reason, and warnings. Call it when the visitor asks what to do or for a plan; present the proposals, then wait for the visitor's yes before website_apply_care_plan. Plan inputs left out mean all plants, task types and the rest of this year.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          plantIds: {
            type: "array",
            minItems: 1,
            maxItems: 100,
            items: id("A plant id."),
            description: "Only these plants; ids from website_get_garden_state.",
          },
          species: {
            type: "array",
            minItems: 1,
            maxItems: facts.species.length,
            items: { type: "string", enum: facts.species },
            description: "Only plants of these species.",
          },
          taskTypes: {
            type: "array",
            minItems: 1,
            maxItems: facts.taskTypes.length,
            items: { type: "string", enum: facts.taskTypes },
            description: "Only these task types.",
          },
          from: {
            type: "string",
            format: "date",
            description: "First day to plan, yyyy-MM-dd. Default today.",
          },
          to: {
            type: "string",
            format: "date",
            description: "Last day to plan, yyyy-MM-dd. Default 180 days or the end of the year.",
          },
        },
      },
      execute: (args) => page.previewCarePlan(args),
    },
    {
      name: "add_plant",
      description:
        "Add a plant to a bed in the demo garden when the visitor asks. The variety is matched to a variety group; if it is not in the list the result says unmapped and only rules for all varieties apply, so tell the visitor. Ask for any missing value, never guess. Returns ok true with the new plant (id and varietyGroup), or ok false with a reason and the field. The visitor can remove it on the page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["bedId", "species", "plantedYear"],
        properties: {
          bedId: {
            type: "string",
            enum: facts.bedIds,
            description: "Bed id from website_get_garden_state.",
          },
          species: {
            type: "string",
            enum: facts.species,
            description: "Species of the plant.",
          },
          variety: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Cultivar name as the visitor gave it, if any.",
          },
          plantedYear: {
            type: "integer",
            minimum: 1900,
            maximum: 2200,
            description: "Year the plant was planted, not after this year.",
          },
          quantity: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "How many plants. Default 1.",
          },
        },
      },
      execute: (args) => page.addPlant(args),
    },
    {
      name: "complete_task",
      description:
        "Mark one open task done when the visitor says it is done. Use a task id from website_get_garden_state. Returns ok true with the updated task and next, the following occurrence when the task repeats (otherwise null), or ok false with a reason for an unknown id. Completing a done task changes nothing.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["taskId"],
        properties: { taskId: id("Task id from website_get_garden_state.") },
      },
      execute: (args) => page.completeTask(args),
    },
    {
      name: "reschedule_task",
      description:
        "Move one open task to another date when the visitor asks. Use a task id from website_get_garden_state. Returns ok true with the updated task, or ok false with a reason and field for an unknown id, a done task or an invalid date. Nothing changes on a refusal.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["taskId", "date"],
        properties: {
          taskId: id("Task id from website_get_garden_state."),
          date: { type: "string", format: "date", description: "New due date, yyyy-MM-dd." },
        },
      },
      execute: (args) => page.rescheduleTask(args),
    },
    {
      name: "apply_care_plan",
      description:
        "Add the tasks of a previewed plan to the visitor's calendar. The browser asks the visitor to confirm first; call it only after the visitor agreed to the plan you presented. In the turn you call it, first call website_preview_care_plan and wait for its result: it needs that planVersion, and one from earlier turns may be stale. Refuses a stale or unknown planVersion and writes nothing; applying the same plan twice adds nothing twice. At most 200 tasks per call: narrow the preview or pass selectedProposalIds. After a partial apply the old planVersion is stale, so call website_preview_care_plan again before applying more. selectedProposalIds limits it to those proposals. Returns the created tasks, or ok false with a reason.",
      // Adds many tasks to the calendar that the visitor cannot undo in one step: irreversible,
      // so the runtime opens the confirmation dialog before execute runs.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["planVersion"],
        properties: {
          planVersion: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "The planVersion from website_preview_care_plan in this turn.",
          },
          selectedProposalIds: {
            type: "array",
            minItems: 1,
            maxItems: 200,
            items: { type: "string", minLength: 1, maxLength: 120 },
            description:
              "proposalIds from that preview to add. Leave out to add every proposal of the plan.",
          },
        },
      },
      execute: (args) => page.applyCarePlan(args),
    },
  ];
}

/**
 * Register every site action with the runtime.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 * :param page: The page object; defaults to App.page from the page module.
 */
export async function registerActions(actions, page) {
  // Imported by the same URL the page uses (no ?v= query) so the actions share the
  // page's state instead of getting a second copy. Dynamic so tests can inject a page.
  const target = page ?? (await import("./page.js")).App.page;
  for (const definition of buildActions(target)) actions.register(definition);
}
