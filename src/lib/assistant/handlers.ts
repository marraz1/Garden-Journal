import { getAssistantGardenState } from "@/actions/assistant";
import { listCareRulesForAssistant } from "@/actions/assistant-care-rules";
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
