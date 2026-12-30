"use client";

import { useRef, useState } from "react";
import { getGardenSummary } from "@/actions/agent-trial";
import { TRIAL_BASE_PATH, TRIAL_TOOL } from "@/lib/agent-trial/config";

// AI-01 (#327) throwaway trial. Drives the engine in public/agent/runtime/ WITHOUT ui.js:
// only engine.js and trace.js are imported (index.js would pull in ui.js). The key is kept in
// component state only (never stored), and is passed to the engine, which sends it as an
// Authorization header to the provider URL typed here.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Engine = any;

// The runtime is a static asset, not part of the bundle: the bundler must leave the URL alone.
const RUNTIME = "/agent/runtime";

async function loadEngineModules(): Promise<{ Engine: any; TraceBus: any }> {
  const [engine, trace] = await Promise.all([
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${RUNTIME}/engine.js`),
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${RUNTIME}/trace.js`),
  ]);
  return { Engine: engine.Engine, TraceBus: trace.TraceBus };
}

export function AgentTrial({ gardenId }: { gardenId: string | null }) {
  const [router, setRouter] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("What is in my garden?");
  const [reply, setReply] = useState("");
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const engineRef = useRef<{ engine: Engine; signature: string } | null>(null);

  async function getEngine(): Promise<Engine> {
    const signature = JSON.stringify([router, model, key]);
    if (engineRef.current?.signature === signature) return engineRef.current.engine;
    const { Engine, TraceBus } = await loadEngineModules();
    const trace = new TraceBus();
    trace.addEventListener("event", (event: CustomEvent) => {
      const e = event.detail;
      if (e.phase === "start" && (e.kind === "model_call" || e.kind === "tool")) {
        setSteps((prev) => [...prev, `${e.kind}${e.tool ? `: ${e.tool}` : ""}`]);
      }
    });
    const engine = new Engine({
      originUrl: `${location.origin}${TRIAL_BASE_PATH}`,
      trace,
      sandboxWorkerUrl: `${RUNTIME}/sandbox-worker.js`,
      byokKey: key,
      routerOverride: router,
      modelOverride: model,
    });
    await engine.loadTop();
    // The tool the model may call. It runs a server action, which re-checks membership.
    engine.actions.register(
      { base: engine.top.base, network: engine.top.network.name },
      {
        name: TRIAL_TOOL,
        description:
          "Read a short summary of the user's active garden: its name, the user's role, and counts of beds, objects and open tasks. Changes nothing.",
        effect: "read",
        inputSchema: { type: "object", additionalProperties: false, properties: {} },
        execute: async () => {
          if (!gardenId) return { ok: false, error: "noGarden" };
          return getGardenSummary(gardenId);
        },
      },
    );
    engineRef.current = { engine, signature };
    return engine;
  }

  async function send() {
    setBusy(true);
    setError("");
    setReply("");
    setSteps([]);
    try {
      const engine = await getEngine();
      const result = await engine.runTurn(message);
      setReply(result.text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border bg-background px-3 py-2 text-base";
  return (
    <section className="mx-auto flex max-w-xl flex-col gap-3 py-6">
      <p className="rounded-md border border-dashed p-2 text-base text-muted-foreground">
        AI-01 runtime trial. Development only; returns 404 in production. The key stays in this
        page&apos;s memory and goes only to the provider URL below.
      </p>
      {!gardenId && <p role="alert">No active garden. Pick or create one first.</p>}
      <label className="flex flex-col gap-1">
        Provider URL (OpenAI-compatible, ends before /chat/completions)
        <input
          id="trial-router"
          className={field}
          value={router}
          onChange={(e) => setRouter(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        Model
        <input
          id="trial-model"
          className={field}
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        API key
        <input
          id="trial-key"
          type="password"
          autoComplete="off"
          className={field}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        Message
        <input
          id="trial-message"
          className={field}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
      <button
        id="trial-send"
        type="button"
        className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground disabled:opacity-50"
        disabled={busy || !router || !model || !key || !message}
        onClick={send}
      >
        {busy ? "Working" : "Send"}
      </button>
      {steps.length > 0 && (
        <pre id="trial-steps" className="text-base">
          {steps.join("\n")}
        </pre>
      )}
      {reply && (
        <p id="trial-reply" className="rounded-md border p-3">
          {reply}
        </p>
      )}
      {error && (
        <p id="trial-error" role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
