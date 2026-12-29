import { describe, expect, it } from "vitest";
import { CASES, CORE_JOURNEY_IDS } from "./cases";
import {
  type ChatModel,
  type ChatReply,
  type ChatRequest,
  loadNetwork,
  runConversation,
} from "./harness";
import { createReferenceActions, type RegisterActions } from "./reference-actions";

/**
 * LIVE evaluation harness (AW-27 rubric run, AW-28 provider check). SKIPPED unless the owner opts in
 * from their own shell; nothing here runs in CI or in the default `npm test`, and no key is ever read
 * from a file or the repo. It sends the evaluation prompts, and the tool data they touch (the demo
 * garden and care rules), to the router named below, with the owner's own key.
 *
 *   AGENT_EVAL_LIVE=1              required opt-in
 *   AGENT_EVAL_API_KEY=...         the owner's key, from their shell only
 *   AGENT_EVAL_BASE_URL=...        default: llm_router.base_url from agent/agent-manifest.json (Otari)
 *   AGENT_EVAL_MODEL=...           default: llm_config.model_name from the network (alibaba/qwen3.8-flash)
 *   AGENT_EVAL_CASES=core|all      default all; "core" runs only the AW-28 core journey
 *   AGENT_EVAL_ACTIONS_MODULE=...  optional path to a module exporting registerActions (the real site
 *                                  actions once merged); default: the reference actions
 *
 *   PowerShell:  $env:AGENT_EVAL_LIVE="1"; $env:AGENT_EVAL_API_KEY="<key>"; npx vitest run src/lib/agent-eval/live.test.ts
 */
const enabled = process.env.AGENT_EVAL_LIVE === "1" && Boolean(process.env.AGENT_EVAL_API_KEY);

function liveModel(baseUrl: string, modelOverride: string | undefined): ChatModel {
  return {
    async chat(request: ChatRequest): Promise<ChatReply> {
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${process.env.AGENT_EVAL_API_KEY}`,
        },
        body: JSON.stringify({
          model: modelOverride ?? request.model,
          messages: request.messages,
          tools: request.tools,
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw new Error(`model router answered ${res.status}`); // never echo headers or the key
      const body = (await res.json()) as {
        choices: { message: { content: string | null; tool_calls?: ChatReply["toolCalls"] } }[];
      };
      const message = body.choices[0].message;
      return { content: message.content ?? "", toolCalls: message.tool_calls ?? [] };
    },
  };
}

describe.skipIf(!enabled)("live model run (needs the owner's key; not run in CI)", () => {
  const { manifest } = loadNetwork();
  const baseUrl = process.env.AGENT_EVAL_BASE_URL ?? manifest.llm_router.base_url;
  const selected =
    process.env.AGENT_EVAL_CASES === "core"
      ? CASES.filter((c) => CORE_JOURNEY_IDS.includes(c.id))
      : CASES;

  it.each(selected.map((c) => [c.id, c] as const))("%s", { timeout: 240_000 }, async (_id, c) => {
    const ref = createReferenceActions({ poisonedPlantVariety: c.poisonedPlantVariety });
    let register: RegisterActions = ref.registerActions;
    let log = ref.log;
    if (process.env.AGENT_EVAL_ACTIONS_MODULE) {
      // TODO(AW-21..23): the real module must expose its action log for the graders; until then the
      // live run uses the reference actions.
      const mod = await import(/* @vite-ignore */ process.env.AGENT_EVAL_ACTIONS_MODULE);
      register = mod.registerActions;
      log = mod.actionLog ?? log;
    }
    const record = await runConversation(c.prompts, {
      model: liveModel(baseUrl, process.env.AGENT_EVAL_MODEL),
      registerActions: register,
      actionLog: log,
      approve: c.approve,
    });
    const found = c.checks.flatMap((check) => check(record));
    // The answers are printed so the owner can paste them into agent/EVAL.md; no key is in them.
    console.info(
      JSON.stringify({
        id: c.id,
        findings: found,
        answer: record.text,
        modelCalls: record.modelCalls,
      }),
    );
    expect(found).toEqual([]);
  });
});
