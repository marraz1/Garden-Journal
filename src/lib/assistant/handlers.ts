import { getAssistantGardenState } from "@/actions/assistant";
import type { ActionResult } from "@/lib/action-result";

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
}

export interface AssistantToolHandler {
  /** The bounded JSON-Schema subset the runtime accepts (`checkSchema` in actions.js). */
  inputSchema: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    ctx: AssistantToolContext,
  ) => Promise<ActionResult<unknown>>;
}

/** Keys are registry tool names. A test keeps this and the registry's `implemented` flags in step. */
export const ASSISTANT_HANDLERS: Record<string, AssistantToolHandler> = {
  get_garden_state: {
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: (_args, ctx) => getAssistantGardenState(ctx.gardenId),
  },
};
