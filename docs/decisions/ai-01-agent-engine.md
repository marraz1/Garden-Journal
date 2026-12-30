# AI-01: the agent engine for the in-app assistant

- Status: **Proposed.** One acceptance criterion is open for the owner (the trial with a real key, see "Owner steps").
- Date: 2026-12-30
- Issue: #327 (epic #326). Requirements: `app_requirements/sodo-app-ai-padejejas.en.md` section 6.
- Repo convention: the repo had no decision-record folder; `docs/decisions/` starts here.

## Decision

**Reuse the engine.** The in-app assistant imports `engine.js` and `trace.js` from `public/agent/runtime/` directly and builds its own interface in React. It never loads `ui.js` and never calls `boot()` or imports `index.js` (both pull in `ui.js`). We do not write a thin client and do not add a library.

Reasons:

1. It works headless. The trial ran a full turn (model call, tool call to a server action, second model call, reply) with no `ui.js`.
2. The code we would otherwise write is the same code: a streaming OpenAI-compatible client, a tool loop with a step limit and deadline, JSON-schema validation of tool arguments, a confirmation hook for irreversible actions. All of it is in the vendored runtime and is exercised by the `/agent/` demo.
3. The runtime stays byte-identical (`npm run agent:check` passes), so the demo is untouched.
4. The extra weight is small: 76.5 kB gzip for the engine modules loaded on the first message (below).

The price: the engine's public surface is thin and undocumented for headless use, and a few things need small adapters from our side (stop, provider list, event stream). These are listed under "Findings".

## What was built (throwaway, delete after AI-04)

| Part | Path |
| --- | --- |
| Trial page (404 in production) | `src/app/[locale]/(app)/dev/agent-trial/page.tsx`, `src/components/dev/agent-trial.tsx` |
| Separate manifest and one-agent network | `src/lib/agent-trial/config.ts`, served by `src/app/api/dev/agent-trial/[file]/route.ts` (404 in production) |
| Read-only tool, server action with `requireGardenAccess(id, "view")` | `src/actions/agent-trial.ts` (`getGardenSummary`: name, role, counts of beds, objects, open tasks) |
| Tests | `src/actions/agent-trial.test.ts`, `src/lib/agent-trial/config.test.ts` |

Nothing under `public/agent/` or `agent/vendor/` changed. The manifest is a route handler, not a file in `public/`, so it does not ship in production. The gate is `NODE_ENV !== "production"`, or `AGENT_TRIAL=1` for a local `next build && next start` (used for the size measurement; never set it on Vercel).

## Findings about the runtime's API

How a headless turn works (this is what the trial page does):

```js
const { Engine } = await import("/agent/runtime/engine.js");
const { TraceBus } = await import("/agent/runtime/trace.js");
const engine = new Engine({
  originUrl: location.origin + "/api/dev/agent-trial", // folder that holds agent-manifest.json
  trace: new TraceBus(),
  sandboxWorkerUrl: "/agent/runtime/sandbox-worker.js", // the default "/runtime/..." is wrong for us
  byokKey, routerOverride, modelOverride,
});
await engine.loadTop();                       // fetches <originUrl>/agent-manifest.json, the network, links.json
engine.actions.register({ base: engine.top.base, network: engine.top.network.name },
  { name, description, effect: "read", inputSchema, execute });  // the tool; no module file needed
const result = await engine.runTurn(text);    // { text, turnId, ... }; history is kept in engine.history
```

- **Headless exports.** `index.js` re-exports `ui.js` and `boot()` mounts it, so it cannot be used. Importing `engine.js` (and `trace.js`) deep by URL works. Loaded for a turn: 23 files, none of them `ui.js`, `index.js` or `byok.js`. `byok.js`, `openrouter-connect.js`, `otari-connect.js`, `model.js` import nothing from `ui.js` and can be imported on their own for key storage and the "connect" flows.
- **Manifest loading.** `fetchManifest` is hard-wired to `<originUrl>/agent-manifest.json` (no way to name another file). `links.json` is requested too and may 404. Fetches use `credentials: "omit"`.
- **Tools.** `engine.actions.register(...)` works without an action module file. A tool becomes a model tool only if (a) the manifest's `actions.agentTools` lists it, (b) the network has a `{ name: "website_<tool>", toolbox: "website_<tool>" }` entry, and (c) the agent's `tools` lists `website_<tool>`. Missing any one silently drops the tool (the runtime only notes `toolbox_skip` in the trace). Argument schemas are a bounded JSON-Schema subset (`checkSchema` in `actions.js`; unsupported keywords throw). Effects: `read`, `write`, `irreversible`; only `irreversible` calls `engine.onActionConfirm(items)` (default: decline). Results are capped at 64 KB. For AI-14 (ask before changes), note that `write` actions run without any confirmation; mark every saving action `irreversible` or confirm in our own tool code.
- **Model call.** `LlmClient.chat` does `POST <router>/chat/completions` with `stream: true` and `Authorization: Bearer <key>` (plus `anthropic-dangerous-direct-browser-access` for api.anthropic.com). The router is whatever the page passes as `routerOverride`; the manifest may name none (`llm_router.byok_router: ""`), in which case the page must supply it. A missing key throws before any request.
- **Unauthenticated probe.** When a key and a router that is not the manifest's are set, `loadTop` does `GET <provider origin>/agent-manifest.json` (no key, no cookies) to detect another site's mock endpoint. In the trial the stub saw that request. It is harmless but shows up in the network log and in a provider's access logs.
- **Events.** `TraceBus` dispatches `event` with `{phase: start|update|end|note, kind, ...}`. Useful kinds: `model_call` (with `streamChunk` updates), `tool` (field `tool`, `args`), `run`. `engine.onAnswerDelta` gets streamed text of the top agent. `engine.streamTurn(text)` returns an async iterable of typed events and has `steer(text)`. We used `runTurn` plus the trace; for AI-10 `streamTurn` is the better base, and it was not exercised in this trial.
- **Stop.** There is no abort in the public API: `runTurn` takes no signal, and the only built-in limits are the 90 s deadline and 24 agent calls. The demo stops a turn by wrapping `engine.top.llm.chat` once and merging its own `AbortSignal` (`agent/src/llm-settings.js`, "Cancel"). AI-10 must do the same; tool calls already done stay done.
- **Provider list.** The list of providers and the default model for the settings screen is in `ui.js` (`API_KEY_PROVIDERS`) and `agent/src/about-models.js` (`DEFAULT_MODEL`, not part of the runtime). Importing `ui.js` for the list defeats the point. AI-05 should keep its own short list (and a test that compares it with `ui.js` source text if drift matters).
- **Language and rendering.** Runtime texts for errors (`ProviderError`, `ProviderHttpError`) are English strings; branch on the structured fields (`status`, `code`, `TimeoutError`) as `llm-settings.js` does, never on wording (AI-12, AI-13).
- **Sandbox.** The engine builds a `ToolSandbox` but creates the Worker only when a coded tool runs; the default worker URL (`/runtime/sandbox-worker.js`) is wrong for this repo and must be overridden. Nothing in the trial needed it.
- **Persistence.** `engine.history` keeps the last 24 messages in memory. Moving between pages keeps the chat only if the engine instance lives in the app shell (R6, "Place in the code"); a route-level component would lose it.

## Measured size (production build, Edge headless over CDP)

Setup: `AGENT_TRIAL=1 next build`, `next start`, host `q-ai01.localhost`, signed-in user, stub provider on `127.0.0.1`. Raw = decoded bytes; gzip = level 9 over the decoded body (the server's own compression was not used, so the numbers are repeatable).

| Phase | JS files | Raw | Gzip |
| --- | --- | --- | --- |
| Trial page load, before the first message (whole app: React, Next, shell, page) | 17 | 857,577 B (837 kB) | 262,633 B (257 kB) |
| First message: engine modules loaded on demand (`/agent/runtime/*`, unminified, no `ui.js`) | 23 | 225,411 B (220 kB) | 76,507 B (75 kB) |

- The engine adds about 29 % on top of the page's own JS, but it is only fetched when the first message is sent (in AI-02/03, when the window first opens). The first number is the whole app's JS for that page (not measured separately from the trial page itself), so treat it as the baseline the assistant sits on, not as assistant cost.
- The 23 files include modules the assistant will not use (`mcp.js`, `cruse.js`, `form-actions.js`, `discovered-actions.js`, `sandbox.js`) because `engine.js` imports them statically. They cannot be dropped without editing the runtime.
- The runtime files are not minified. Serving them with gzip/brotli (Vercel does) gives the gzip figure above; minifying would need a build step we do not have for vendored files.
- For comparison, a dev-server run measured 6.5 MB raw for the page load; that is development output and is not the figure to use.
- Not measured: the `ui.js` alternative (104 kB raw, would be loaded in addition), the LangChain runner (`generated/agent-runner.bundle.js`, only used with `?runner=langchain`, never loaded here), a real provider.

## Evidence (stub provider, no real key)

A local OpenAI-compatible streaming stub on `127.0.0.1` (outside the repo) was scripted to call `website_get_garden_summary`, then answer from the result. Key used: the fake `test-not-a-key`. Headless Edge over CDP, signed in as a synthetic user on the dev Neon branch.

- Reply on the page: `Your garden "AI01 Trial Garden" has 3 beds and 2 open tasks.` (3 beds and 2 tasks were what the database held; the model could only know that from the tool result.) Steps shown: model call, tool `website_get_garden_summary`, model call.
- The stub received 2 chat requests with `Authorization: Bearer test-not-a-key` and the tool in `tools`; the second carried the tool result.
- The key appeared only in those two `Authorization` headers to `127.0.0.1:<stub>`. Not in any URL, request body, other request's headers, DOM (outside the password field the user typed in), console, cookies, `localStorage` or `sessionStorage` (the trial page keeps it in component state only; the runtime stores it only through `byok.js`, which the trial did not use).
- Two hosts contacted after the first message: the app and the stub.
- `ui.js` was never requested.
- Stub-only: this proves the wiring, not provider compatibility (see Owner steps).

## Risks

1. **Shared storage with `/agent/`.** `byok.js` uses one `localStorage` item (`nsweb-byok-profiles-v1`) on the origin. The demo and the app share it (R7.5): a key entered in `/agent/` is visible to the app and the reverse. This is the epic's proposal ("yes, same domain") but any script on the origin can read it (R7.2). The trial page does not touch it.
2. **Cookie mirror on loopback.** `byok.js` mirrors profiles into a cookie named `nsweb_byok_profiles_v1` only when the host is `localhost`, `127.0.0.1` or `::1` (`canUseByokCookie`). Cookies go to the serving host on every request, so on those hosts the key reaches our dev server (and Next server logs, if cookies were logged). In production hosts the mirror is off. Use another loopback name (e.g. `q-ai01.localhost`) for tests, or accept it in dev. AI-05/AI-06 must say so and must not log request cookies.
3. **Vendored runtime owns the storage format.** We cannot change what is stored or add encryption without editing the runtime, which `agent:check` forbids. A re-pin can change `byok.js`.
4. **No stop, no typed event contract.** Both need adapters (stop: wrap `llm.chat`; events: trace kinds are not a documented API and can change on a re-pin). Pin them with tests on our side.
5. **`write` effect skips confirmation.** Only `irreversible` asks. Easy to get wrong in AI-14/15.
6. **Prompt injection.** Tool results are data to the model but the runtime adds no isolation; AI-04 instructions and the server-side role checks are the defence (R7.4).
7. **CSP.** No `Content-Security-Policy` exists today. A strict `connect-src` conflicts with a free-form provider URL (R7.3). The runtime also creates a Trusted Types policy named `agentify-website` and makes `import()` calls to same-origin URLs; a future `script-src` must allow `/agent/runtime/*`.
8. **Licence.** The vendored runtime is a copy of `cognizant-ai-labs/agentic-web` (`skills/agentify-website/runtime/`, commit c1083748), Apache License 2.0 (`public/agent/runtime/LICENSE.txt`, `UPSTREAM.md`). Its README says it is itself derived from nsdeploy (also Apache 2.0) with edits. Apache 2.0 permits use in the app; keep `LICENSE.txt` served/kept with the files and keep the "changed" notices. I checked the files in the repo only, not the upstream repository or any NOTICE file there.

## Consequences for the next stories

- **AI-04 (#330), own network and manifest.** Feasible as planned. The manifest must be served as `<folder>/agent-manifest.json` (a route handler or a file under a path other than `agent/` and `public/agent/`; the trial's route-handler approach avoids shipping it as a public static file and lets the network be built from TypeScript so the "network lists a tool that is not implemented" test is a plain unit test, as `config.test.ts` does for the trial). Each tool needs the three-way wiring described above, or it is silently dropped. Register tools with `engine.actions.register` from the app; no module file. Set `llm_router.byok_router` to `""` and pass the router from the user's saved setup. Language: the network is static JSON, so "answer in the app's language" must be a per-turn instruction (prepend the locale to the user message or build the network text per request), not a manifest value.
- **AI-05 (#331), connect a provider.** Use `byok.js` (`upsertByokProfile`, `getSelectedByokProfile`, `loadTabByokSetup`, `saveTabByokSetup`) and `OtariConnect` / `OpenRouterConnect` (`start`, `finish`); all import without `ui.js`. Copy the provider list and `DEFAULT_MODEL` (they are in `ui.js` and `agent/src/about-models.js`). The "test request before saving" needs our own small call (GET `/models` or a 1-token chat) because the runtime's check lives in `ui.js`. `connect.finish()` must run on the page the provider returns to (it reads and cleans the address). Mind the cookie mirror (risk 2).
- **AI-10 (#336), conversation, progress, stop.** Build on `engine.streamTurn` or `runTurn` + `TraceBus`. Steps as sentences come from `tool` and `model_call` trace events mapped by us. Stop needs the `llm.chat` wrapper with an `AbortSignal` (the demo's code is a working reference, `agent/src/llm-settings.js`); this trial did not test what history looks like after a stopped turn, so check that the next turn starts clean. "Says something is done only after `ok: true`" is on our tool layer: return the `ActionResult` unchanged and instruct the model on it. Keep one `Engine` per browser tab in the app shell so the chat survives navigation; call `engine.resetHistory()` for New chat.
- Reviewing the three stories after this decision: none needs to change scope. Only AI-05 gains work (own provider list, own test request).

## Owner steps: the trial with a real key (AC 4, NOT DONE)

The decision was made on a stub. Run the same trial once with your own key, in your own shell and browser, and note provider, model and date in #327. Do not paste the key anywhere but the page field.

1. In a clone of the branch with this change, with `.env.local` pointing at the Neon **dev** branch, run `npm run dev` (any free port, for example `npm run dev -- -p 3417`) and sign in at `http://localhost:3417/` (an account with at least one garden; make it the active garden).
2. Open `http://localhost:3417/dev/agent-trial`.
3. Fill the three fields yourself: Provider URL (for example `https://openrouter.ai/api/v1`; it must be OpenAI-compatible and allow browser calls with CORS), Model (the provider's id), API key (the password field; it stays in page memory and is cleared by reload).
4. Keep the message "What is in my garden?" and press Send. Expected: steps `model_call`, `tool: website_get_garden_summary`, `model_call`, and a reply that states the garden's name and counts of beds and open tasks.
5. Optional check in DevTools, Network: the key appears only in the `Authorization` header of requests to the provider host.
6. If it fails, note the status shown in red under the form (a 401/403 is a bad key, a CORS error appears as a network failure) and tell the next session. The engine only speaks the OpenAI chat-completions format.
