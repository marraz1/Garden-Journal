import { getAssistantGardenState } from "@/actions/assistant";
import { listCareRulesForAssistant } from "@/actions/assistant-care-rules";
import { acceptCarePlanReport, suggestCarePlan } from "@/actions/care-plan";
import { openPageForAssistant } from "@/actions/assistant-links";
import { addPlantFromAssistant } from "@/actions/assistant-plants";
import {
  completeTaskForAssistant,
  createTaskForAssistant,
  undoCompleteTaskForAssistant,
} from "@/actions/assistant-tasks";
import { rescheduleTask } from "@/actions/tasks";
import { TASK_TYPES } from "@/lib/task-types";
import { CARE_SPECIES, CARE_TASK_TYPES } from "@/lib/care/schema";
import type { ActionResult } from "@/lib/action-result";
import type { CarePlanSuggestion } from "@/lib/care/app-plan";
import type { CarePlanFilters } from "@/lib/validation";
import {
  modelPlanSummary,
  modelSavedSummary,
  saveSelection,
  taskListPath,
  type SavedPlan,
} from "./care-review";
import { USER_CREATABLE_KINDS } from "@/lib/garden-objects";

/**
 * Browser-side handlers of the assistant's tools (AI-08, #334). The chat (AI-03) registers each with
 * `engine.actions.register({ name, description, effect, inputSchema, execute })`, taking the
 * description and effect from the registry in `tools.ts`.
 *
 * A handler gets the active garden from the app, never from the model: the model cannot pick a
 * garden id. Every handler calls a server action that runs `requireGardenAccess`.
 */
export interface AssistantToolContext {
  gardenId: string;
  /** App locale (`lt` or `en`); anything but `en` answers in Lithuanian. */
  locale?: string;
  /** True when the user's role may save (`editContent`). Decides what the model is told to do next. */
  canEdit?: boolean;
  /** A plan the model asked for; the chat decides whether to draw it as a list (AI-20). */
  onPlan?: (plan: CarePlanSuggestion, filters: CarePlanFilters | undefined) => void;
  /**
   * The selection the user approved on the review card (AI-20). Set by the conversation controller
   * and by nothing else: the model's arguments never reach it. `null` when no card was approved.
   */
  approval?: CarePlanApproval | null;
  /** An `errors.*` key when no review card could be shown (the plan could not be built). */
  reviewError?: string | null;
  /** Called with what was saved, also after a partial save, so the chat can list it. */
  onSaved?: (saved: SavedPlan) => void;
}

/** What the user ticked on the card: the plan they saw, its filters and the ticked proposal ids. */
export interface CarePlanApproval {
  plan: CarePlanSuggestion;
  filters: CarePlanFilters | undefined;
  ids: string[];
}

/** Arguments of the two care plan tools: the model names a period and filters, nothing else. */
const CARE_PLAN_INPUT = {
  type: "object",
  properties: {
    from: { type: "string", format: "date", description: "yyyy-MM-dd" },
    to: { type: "string", format: "date", description: "yyyy-MM-dd" },
    plantIds: {
      type: "array",
      items: { type: "string", minLength: 1, maxLength: 64 },
      minItems: 1,
      maxItems: 100,
    },
    taskTypes: {
      type: "array",
      items: { type: "string", enum: [...CARE_TASK_TYPES] },
      minItems: 1,
      maxItems: CARE_TASK_TYPES.length,
    },
  },
  additionalProperties: false,
};

/** `{}` means "no filters" (today's behaviour); the action validates anything else strictly. */
function filtersOf(args: Record<string, unknown>): Record<string, unknown> | undefined {
  return Object.keys(args).length > 0 ? args : undefined;
}

/** What the Undo button needs to take a finished change back (AI-15). Ids only, never shown. */
export interface UndoTarget {
  taskId: string;
  nextId: string | null;
}

/** The page of the task list in the app language (`lt` is unprefixed, `en` is prefixed). */
export function tasksPath(locale?: string): string {
  return locale === "en" ? "/en/tasks" : "/tasks";
}

export interface AssistantToolHandler {
  /** The bounded JSON-Schema subset the runtime accepts (`checkSchema` in actions.js). */
  inputSchema: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    ctx: AssistantToolContext,
  ) => Promise<ActionResult<unknown>>;
  /**
   * A change the user can take back with a button. `target` reads what to undo from a successful
   * result (null: nothing to undo, e.g. the task was already done); `run` undoes it.
   */
  undo?: {
    target: (data: unknown) => UndoTarget | null;
    run: (target: UndoTarget, ctx: AssistantToolContext) => Promise<ActionResult<unknown>>;
  };
}

function withLink<T extends object>(result: ActionResult<T>, locale?: string) {
  return result.ok ? { ...result, data: { ...result.data, tasksPath: tasksPath(locale) } } : result;
}

/** Keys are registry tool names. A test keeps this and the registry's `implemented` flags in step. */
export const ASSISTANT_HANDLERS: Record<string, AssistantToolHandler> = {
  get_garden_state: {
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: (_args, ctx) => getAssistantGardenState(ctx.gardenId),
  },
  list_care_rules: {
    // The model supplies the filters; `listCareRulesForAssistant` validates them strictly.
    inputSchema: {
      type: "object",
      properties: {
        species: { type: "string", enum: [...CARE_SPECIES] },
        varietyGroup: { type: "string", maxLength: 40 },
        taskType: { type: "string", enum: [...CARE_TASK_TYPES] },
        month: { type: "integer", minimum: 1, maximum: 12 },
      },
      additionalProperties: false,
    },
    execute: (args, ctx) => listCareRulesForAssistant(args, ctx.locale),
  },
  preview_care_plan: {
    inputSchema: CARE_PLAN_INPUT,
    execute: async (args, ctx) => {
      const filters = filtersOf(args);
      const result = await suggestCarePlan(ctx.gardenId, ctx.locale, filters);
      if (!result.ok) return result;
      ctx.onPlan?.(result.data, filters as CarePlanFilters | undefined);
      return {
        ok: true,
        data: modelPlanSummary(
          result.data,
          ctx.canEdit === true,
          filters as CarePlanFilters | undefined,
        ),
      };
    },
  },
  apply_care_plan: {
    // The model passes the same period and filters as the preview. What is saved is what the user
    // ticked on the card (`ctx.approval`): the model's arguments are not read here at all.
    inputSchema: CARE_PLAN_INPUT,
    execute: async (_args, ctx) => {
      const approval = ctx.approval;
      if (!approval) {
        // No card was approved: nothing runs, however the call came about.
        return { ok: false, error: ctx.reviewError ?? "reviewRequired" };
      }
      const outcome = await saveSelection(
        { plan: approval.plan, filters: approval.filters, ids: approval.ids },
        {
          suggest: (f) => suggestCarePlan(ctx.gardenId, ctx.locale, f),
          accept: (selection) =>
            acceptCarePlanReport(ctx.gardenId, { ...selection, locale: ctx.locale }),
        },
      );
      ctx.onSaved?.(outcome.saved);
      // Nothing saved: a plain failure. Something saved and then a failure: the model must hear the
      // truth (some tasks are in, some are not), so that is an ok result with notSaved above 0.
      if (!outcome.ok && outcome.saved.created === 0 && outcome.saved.alreadyAdded === 0)
        return { ok: false, error: outcome.error };
      return {
        ok: true,
        data: {
          ...modelSavedSummary(outcome.saved, taskListPath(ctx.locale ?? "lt")),
          ...(outcome.ok ? {} : { stoppedBecause: outcome.error }),
        },
      };
    },
  },
  create_task: {
    // `dueDate` is required so the model has to ask when the user gave none. Ids come from get_garden_state;
    // the server action refuses any that are not in this garden.
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 120 },
        dueDate: { type: "string", format: "date" },
        type: { type: "string", enum: [...TASK_TYPES] },
        notes: { type: "string", maxLength: 1500 },
        bedId: { type: "string", maxLength: 64 },
        plantId: { type: "string", maxLength: 64 },
        objectId: { type: "string", maxLength: 64 },
      },
      required: ["title", "dueDate"],
      additionalProperties: false,
    },
    execute: async (args, ctx) =>
      withLink(await createTaskForAssistant(ctx.gardenId, args), ctx.locale),
  },
  complete_task: {
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string", minLength: 1, maxLength: 64 } },
      required: ["taskId"],
      additionalProperties: false,
    },
    execute: async (args, ctx) =>
      withLink(await completeTaskForAssistant(ctx.gardenId, args), ctx.locale),
    undo: {
      target: (data) => {
        const d = data as {
          taskId?: unknown;
          alreadyDone?: unknown;
          next?: { id?: unknown } | null;
        };
        if (typeof d?.taskId !== "string" || d.alreadyDone === true) return null;
        return { taskId: d.taskId, nextId: typeof d.next?.id === "string" ? d.next.id : null };
      },
      run: (target, ctx) =>
        undoCompleteTaskForAssistant(ctx.gardenId, target.taskId, target.nextId),
    },
  },
  reschedule_task: {
    // The model names the task and the day; the garden is taken from the task by the action.
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string", minLength: 1, maxLength: 64 },
        dueDate: { type: "string", format: "date", description: "yyyy-MM-dd" },
      },
      required: ["taskId", "dueDate"],
      additionalProperties: false,
    },
    execute: (args) => rescheduleTask(String(args.taskId ?? ""), String(args.dueDate ?? "")),
  },
  add_plant: {
    // The garden is the app's active one; the action checks that the bed belongs to it.
    inputSchema: {
      type: "object",
      properties: {
        bedId: { type: "string", minLength: 1, maxLength: 64 },
        name: { type: "string", minLength: 1, maxLength: 80 },
        variety: { type: "string", maxLength: 80 },
        quantity: { type: "integer", minimum: 1, maximum: 10000 },
        plantedDate: { type: "string", format: "date", description: "yyyy-MM-dd" },
        status: { type: "string", enum: ["planned", "planted"] },
      },
      required: ["bedId", "name"],
      additionalProperties: false,
    },
    execute: (args, ctx) => addPlantFromAssistant(ctx.gardenId, args),
  },
  open_page: {
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["task", "object", "bed", "plan"] },
        id: { type: "string", minLength: 1, maxLength: 64 },
        addKind: { type: "string", enum: [...USER_CREATABLE_KINDS] },
      },
      required: ["target"],
      additionalProperties: false,
    },
    execute: (args, ctx) => openPageForAssistant(ctx.gardenId, args, ctx.locale),
  },
};
