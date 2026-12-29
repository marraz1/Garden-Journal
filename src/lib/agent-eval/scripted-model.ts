/**
 * A deterministic fake model: replays a script, one step per model call, across every agent
 * of the network (the front agent and the specialist share one `ctx.llm`, so one script covers
 * a whole conversation in call order). No network, no key, no cost.
 *
 * A step may be a function of what the model has been shown so far, so scripts can quote ids,
 * dates and plan versions from real tool results instead of hard-coding them.
 */
import type { ChatModel, ChatReply, ChatRequest, ToolCall } from "./harness";

export type Step =
  | { tool: string; arguments?: Record<string, unknown> }
  | { text: string }
  | ((seen: Seen) => { tool: string; arguments?: Record<string, unknown> } | { text: string });

/** Tool results the model has been shown so far (parsed JSON of each receipt's `result`). */
export class Seen {
  private readonly byName = new Map<string, unknown[]>();
  private readonly ids = new Set<string>();
  /** Tool messages carry the runtime's receipt, e.g. {action, status, result}. */
  ingest(request: ChatRequest) {
    for (const m of request.messages) {
      if (m.role !== "tool" || !m.name || !m.content) continue;
      const key = `${m.name}:${(m as { tool_call_id?: string }).tool_call_id}:${m.content.length}`;
      if (this.ids.has(key)) continue;
      this.ids.add(key);
      let parsed: unknown = m.content;
      try {
        parsed = JSON.parse(m.content);
      } catch {
        /* an agent tool returns plain text */
      }
      const list = this.byName.get(m.name) ?? [];
      list.push(parsed);
      this.byName.set(m.name, list);
    }
  }
  /** The newest receipt's `result` for a site action (name without the `website_` prefix). */
  result<T = Record<string, unknown>>(action: string): T {
    const list = this.byName.get(`website_${action}`);
    const receipt = list?.at(-1) as { result?: T } | undefined;
    if (!receipt?.result) throw new Error(`script expected a result from ${action}`);
    return receipt.result;
  }
  /** The newest answer of an agent tool such as care_planner. */
  agentText(name: string): string {
    const v = this.byName.get(name)?.at(-1);
    return typeof v === "string" ? v : JSON.stringify(v ?? "");
  }
}

export class ScriptedModel implements ChatModel {
  readonly calls: ChatRequest[] = [];
  /** Scripted calls to tools the agent was not offered. The runtime turns the throw into a tool error, so keep a record. */
  readonly violations: string[] = [];
  private readonly seen = new Seen();
  constructor(private readonly steps: Step[]) {}

  async chat(request: ChatRequest): Promise<ChatReply> {
    this.calls.push({ ...request, messages: [...request.messages] });
    this.seen.ingest(request);
    const raw = this.steps[this.calls.length - 1];
    if (raw === undefined) {
      throw new Error(`ScriptedModel ran out of steps after ${this.steps.length} replies.`);
    }
    const step = typeof raw === "function" ? raw(this.seen) : raw;
    if ("tool" in step) {
      const offered = request.tools.map((t) => t.function.name);
      // A scripted call to a tool the agent was not given would hide a wiring bug.
      if (!offered.includes(step.tool)) {
        const message = `script calls ${step.tool}, which this agent is not offered (${offered.join(", ")})`;
        this.violations.push(message);
        throw new Error(message);
      }
      const call: ToolCall = {
        id: `call-${this.calls.length}`,
        type: "function",
        function: { name: step.tool, arguments: JSON.stringify(step.arguments ?? {}) },
      };
      return { content: "", toolCalls: [call] };
    }
    return { content: step.text, toolCalls: [] };
  }
}
