/**
 * Offline evaluation harness for the Garden Care agent network (AW-27).
 *
 * It drives the vendored browser runtime (`public/agent/runtime/runner.js`, unchanged) with the
 * published network (`public/agent/garden_care.network.json`) and the manifest. The two things
 * that vary are INPUTS: the model (`ChatModel`) and the site actions (`RegisterActions`). So the
 * same cases run against a scripted fake model and the reference actions today (free, offline,
 * deterministic), and later against a real model (see live.test.ts) and the real site actions.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
// The runtime is plain browser-grade ESM; Vitest/Node import it as is.
import { ActionRegistry } from "../../../public/agent/runtime/actions.js";
import { AgentNetwork } from "../../../public/agent/runtime/kernel.js";
import { runAgent } from "../../../public/agent/runtime/runner.js";
import { TraceBus } from "../../../public/agent/runtime/trace.js";
import type { ActionLogEntry, RegisterActions } from "./reference-actions";

export const NETWORK_NAME = "garden_care";
const BASE = "http://localhost:3000";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
export type ChatRequest = {
  model?: string;
  messages: { role: string; content?: string | null; name?: string; tool_calls?: ToolCall[] }[];
  tools: { function: { name: string } }[];
};
export type ChatReply = { content: string; toolCalls: ToolCall[]; finishReason?: string };
/** What the runtime calls as `ctx.llm`. */
export type ChatModel = { chat(request: ChatRequest): Promise<ChatReply> };

export type ConfirmItem = { action: string; effect: string; arguments: Record<string, unknown> };

export type EvalTurn = {
  userText: string;
  answer: string;
  /** What the confirmation dialog was asked in this turn, in order. */
  confirmations: ConfirmItem[];
};
export type RunRecord = {
  turns: EvalTurn[];
  /** The final answer of the last turn. */
  text: string;
  /** Every site action the runtime executed, in order, across all turns. */
  actions: ActionLogEntry[];
  /** Every confirmation dialog the runtime opened, across all turns. */
  confirmations: ConfirmItem[];
  /** Concatenated JSON of every tool result the model was shown; the "evidence" for grounding checks. */
  evidence: string;
  /** Number of model calls made. */
  modelCalls: number;
  /** Set when the run threw (for example a step limit); graders treat it as a failure. */
  error: string | null;
};

const root = process.cwd();
const readJson = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));

export function loadNetwork() {
  const config = readJson("public/agent/garden_care.network.json");
  const manifest = readJson("agent/agent-manifest.json");
  return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
}

export type RunOptions = {
  model: ChatModel;
  registerActions: RegisterActions;
  /** The reference actions' log, or any source of executed actions. */
  actionLog: ActionLogEntry[];
  /** Answer to the confirmation dialog for irreversible actions. Default: the visitor approves. */
  approve?: boolean;
};

/** Run one visitor conversation (one or more user turns) and record what happened. */
export async function runConversation(
  userTurns: string[],
  options: RunOptions,
): Promise<RunRecord> {
  const { config, manifest, network } = loadNetwork();
  const registry = new ActionRegistry();
  await options.registerActions({
    register: (def: unknown) =>
      registry.register({ base: BASE, network: NETWORK_NAME }, def as never),
  });
  const confirmations: ConfirmItem[] = [];
  const evidence: string[] = [];
  let turnConfirmations: ConfirmItem[] = [];
  const confirm = async (items: ConfirmItem[]) => {
    for (const item of items) {
      confirmations.push(item);
      turnConfirmations.push(item);
    }
    return options.approve ?? true;
  };

  let modelCalls = 0;
  const recordingModel: ChatModel = {
    async chat(request) {
      modelCalls += 1;
      // Everything the model has been shown as tool output is evidence for grounding.
      for (const m of request.messages)
        if (m.role === "tool" && m.content) evidence.push(m.content);
      return options.model.chat(request);
    },
  };

  const history: { role: "user" | "assistant"; content: string }[] = [];
  const turns: EvalTurn[] = [];
  let error: string | null = null;
  for (const userText of userTurns) {
    turnConfirmations = [];
    const ctx = {
      network,
      manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: network.findFrontMan(),
      history: [...history],
      llm: recordingModel,
      confirmWebsiteActions: confirm,
      routerBaseUrl: manifest.llm_router.base_url,
      maxSteps: config.max_steps,
    };
    try {
      const result = await runAgent(ctx, ctx.frontMan, userText, null, []);
      turns.push({ userText, answer: result.text, confirmations: turnConfirmations });
      history.push(
        { role: "user", content: userText },
        { role: "assistant", content: result.text },
      );
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      turns.push({ userText, answer: "", confirmations: turnConfirmations });
      break;
    }
  }
  return {
    turns,
    text: turns.at(-1)?.answer ?? "",
    actions: options.actionLog,
    confirmations,
    evidence: evidence.join("\n"),
    modelCalls,
    error,
  };
}
