# Garden Care Agent (Open Agentic Web Challenge entry)

Public, static agentic site served from `public/agent/`. Spec:
`app_requirements/agentic-web-challenge-implementation.md` (kept outside git by the owner).

## Layout

| Path | What |
| --- | --- |
| `agent/src/` | Our browser source (bundled by esbuild into `public/agent/`): `page.js` (builds `App.page`, the one object the buttons and the actions call; fetches `data/*.json`), `i18n.js` + `i18n/{en,lt}.json`, `ui.js` (page shell) with `regions/` (garden, tasks: one module per region, filled by AW-30/AW-31), `site.js` (mounts the runtime assistant; `DIALOGS`, `reviewDetails` and the confirmation dialog for `apply_care_plan`), `index.html`, `style.css`. |
| `agent/src/site-actions.js` | The seven `website_*` actions (schemas, descriptions, effects); thin wrappers over `App.page`. |
| `agent/tests/` | `node --test` suites (`npm run agent:test`). |
| `agent/garden_care.hocon`, `agent/agent-manifest.json`, `agent/links.json` | Hand-written network and manifest sources. `agent:build` copies the manifest and links to `public/agent/` and runs the skill's `build_network.mjs`, which writes `garden_care.network.json`, `agent-mcp.json`, `.well-known/` and `bridge/` (generated, committed, never edited by hand). |
| `agent/EVAL.md`, `src/lib/agent-eval/` | Evaluation record, offline scripted harness and skipped-by-default live harness (AW-27/28). |
| `agent/src/about-models.js` | Recommended and fallback model text for the About drawer. |
| `agent/src/bridge/` | Source of the shared read for other sites (AW-43): bundled to `public/agent/bridge/bridge-actions.js`, which the skill's build names in `bridge/agent-manifest.json`. Shares only `list_care_rules` (`callerOrigins: ["*"]`), on a fresh in-memory state. Add new species files to `care-data.js`. |
| `agent/OPEN-ASSETS.md` | Open dataset and engine: assets, licence record (open, owner), source check, submission text (AW-46). |
| `agent/BUILD_LOG.md` | Baseline and per-PR evidence for the submission period. Update it in every AW PR. |
| `agent/vendor/agentic-web/` | Third-party skill scripts, templates, conformance check (unchanged, pinned). |
| `public/agent/runtime/` | Third-party browser runtime (unchanged, pinned). Served as-is. |
| `public/agent/*.js, index.html, style.css, data/` | Generated output of `npm run agent:build` (minified JS; `data/` is the care rules, varieties and demo garden as JSON the page fetches). Never edit by hand. |
| `scripts/build-agent.mjs` | esbuild bundler. |
| `scripts/agent-vendor-manifest.mjs` | Records / checks SHA-256 and upstream git blob ids of all vendored files. |

## Commands

```bash
npm run agent:build   # bundle agent/src -> public/agent
npm run agent:test    # node --test agent/tests (needs the vendored runtime)
npm run agent:check   # fail if committed output is stale, vendored files were modified, or a key-like string is published
npm run agent:scan    # only the key scan (scripts/agent-key-scan.mjs); record in KEY-AUDIT.md
```

Requires **Node >= 22** (`engines` in `package.json`; CI and local use Node 24). The skill's
scripts need it too. Run them from the repo root, passing the vendored runtime, e.g.:

```bash
node agent/vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs <net>.hocon \
  --manifest <manifest> --runtime public/agent/runtime
node agent/vendor/agentic-web/skills/agentify-website/scripts/serve_site.mjs public/agent --port 8080
node agent/vendor/agentic-web/skills/agentify-website/scripts/check_partner.mjs <partner url> --origin <origin>
```

See [CONFORMANCE.md](CONFORMANCE.md) for the Stage 1 check: commands, check-code table, key handling, Windows findings.

(The skill scripts and conformance check are unmodified; their flags are documented in
`agent/vendor/agentic-web/skills/agentify-website/SKILL.md`. Conformance README says Windows is untested.)

## Site actions notes

- `apply_care_plan` applies at most 200 tasks per call. After a partial apply (`selectedProposalIds`) the plan must be previewed again: the garden changed, so the old `planVersion` is stale.
- Results are capped at 60,000 characters; long lists are trimmed and report `*Omitted` counts.

## Page and dialog notes

- `page.js`, `i18n.js`, `site-actions.js`, `site.js` and `ui.js` are separate files that import each other by URL (`./page.js`), never through a bundled copy, so there is one garden per tab. `scripts/agent-entries.mjs` lists them and marks the shared ones external.
- The UI language lives in `localStorage` (`garden-care-agent.lang`, default `en`). The language switch and page start also set the garden's locale (`state.setLocale`), so new previews, plans and the dialog use the visitor's language even for a garden saved earlier in the other one. Existing tasks and bed names are not rewritten; they keep the language they were created in. The technical-details block of the dialog stays English on purpose: it is the exact call (JSON) the agent made.
- The confirmation dialog is a native modal `<dialog>`: inert page behind it, Escape declines, named by its heading. It lists what `App.page.reviewApplyCarePlan` says will be written; refusals (stale plan, unknown plan, nothing new to add) open no dialog and reach the agent as the tool's error.
- Deliberate deviation from spec 6.5: the front agent (`garden_assistant`) also holds `website_preview_care_plan`, not only `care_planner`. Reason: the apply action's description tells the model to preview in the same turn, which the front agent could not do, and the Stage 1 `page.asks` check only sees a dialog when it can pass a real `planVersion` taken from an earlier tool result. The planner still builds and explains plans; the front agent re-previews before applying. `src/lib/agent-network.test.ts` pins the new tool list. The `page.asks` check needs a non-empty plan: see [CONFORMANCE.md](CONFORMANCE.md).
- The task region (`regions/tasks.js`) gets `App.page`, `App.state`, `formatDate` and `plural` from `ui.js` as a fourth argument instead of importing `./page.js` or `./i18n.js`: the bundler would copy them in and a second `page.js` would hold a second garden. Its buttons call `page.completeTask` / `page.rescheduleTask`, the methods behind `website_complete_task` / `website_reschedule_task`. There is no remove control: the page has no remove method and no site action for it. The spraying notice is `tasks.sprayNotice` (a test pins it to `SPRAYING_LABEL_NOTICE`).

- Garden region (AW-30): `regions/garden.js` draws bed cards with plant chips and a per-plant detail (facts, variety group, upcoming tasks). The shell passes `{page, rules, locale, formatDate}` as a 4th argument (`App.rules` is the schema-parsed rule set); without them it falls back to ids and hides the group, so it never depends on the assistant mounting. CSS classes and i18n keys are prefixed `garden-` / `garden.`.

- Assistant area (AW-32): `AssistantMount.start()` boots the runtime and then shows the sample-question chips and the model guidance (`about-models.js`, in the visitor's language). A chip only puts its question in the chat box. If boot fails, `showOffline(stage)` names the reason (`page` data or `runtime`), and hides the empty panel; the garden and tasks keep working. The site code never stores, logs, shows or sends the key (AW-56's `llm-settings.js` only compares the deleted setup's key with the one in use): the runtime's BYOK mechanism (`public/agent/runtime/byok.js`) owns it, and `assistant.test.mjs` pins that. The key lives in browser storage only (localStorage and sessionStorage; a cookie on local development hosts), never in a URL, and is sent only to the chosen router.

- How it works drawer (AW-34): `how-it-works.js` builds a native modal `<dialog>` (side sheet) from `HOW_SECTIONS` and the `how.*` copy; it is bundled into `ui.js`. Every statement is pinned to the repo by `how-it-works.test.mjs`: change the copy and the test together, and re-verify against runtime behaviour in the final week (AC 3).

- LLM settings and chat form (AW-56): the panel, the key field (`type=password`, `autocomplete="off"`), provider/model/URL, Save and start, Connect with Otari (US/EU) and OpenRouter, the chat form and the provider error messages all come from the vendored runtime; no `llm-client.js` exists. `llm-settings.js` (bundled into `site.js`) adds, from outside the runtime:
  - a status line (`#assistant-status`, `role=status`): no key / configured / one text per failure kind (401 or 403, 429, network or CORS, 90-second timeout, stopped, empty reply, connection lost mid-reply, other) and a neutral "working" text while a turn runs, so the previous error is not kept. An empty reply is a 200 with no text and no tool call; a mid-reply drop is the bare `TypeError` the browser raises out of `chat()` (a failed connection arrives wrapped as `LLM_NETWORK_ERROR`, so a browser that words a mid-stream error differently may show "network"), in en and lt. It reads the structured errors the runtime throws (`ProviderHttpError.status`, `ProviderError.code`, `TimeoutError`), never their wording, by wrapping `engine.top.llm.chat` once (the request, key and signal are passed on unchanged);
  - a **Cancel** button next to Send while a turn runs (the runtime has none; it only offers "Update" steering). It aborts the running model call; tool calls already done on the page stay. The runtime then paints its badge "LLM ERROR"; after a stop the page puts the badge back;
  - **Delete setup also forgets this tab's key.** The runtime's button calls `deleteByokProfile` only, leaving `sessionStorage` (AW-32 QA finding). The page watches the click (capture before, bubble after the runtime's handler); if the deleted setup's key is the one the chat uses, it calls the runtime's own `saveTabByokSetup(null)` (the runtime's documented way to clear the tab copy; the page names no storage key) and reloads, so the chat starts without a key. If another setup is saved, the runtime would select it and the chat would quietly use that key after the reload, so the page clears the selection (`selectByokProfile("")`) instead: the other setups stay saved and are picked on purpose. Verified in a browser: after delete, `sessionStorage` is empty, localStorage and the loopback cookie hold no key, and the status stays "API key required" after another reload;
  - **If the runtime cannot start** (a saved provider that accepts the connection and never answers stops `boot()` before the panel exists), `site.js` gives `boot()` 10 seconds (`AssistantMount.bootTimeoutMs`), then shows the offline status with that reason and a "Clear the saved setup" button (`#assistant-clear-setup`) that deletes every saved setup and the tab copy through the runtime's byok functions and reloads. A late `boot()` result after the timeout is ignored;
  - dark mode: the runtime colours links and the focus ring with the dark sage `--ns-primary` (about 2.6:1 on the dark panel). Dark-only rules under `#agent-app` use `--primary` for the provider links and the focus ring (`--ns-focus`) and `--harvest` for the warning hint; `contrast.test.mjs` computes the ratios, and a browser pass measured computed contrast against the stacked background;
  - the chat input's placeholder, accessible name and the Send / Update / New chat labels in Lithuanian (the runtime's are English and it rewrites them after every turn, so a `MutationObserver` re-applies them); the placeholder says a key is needed while there is none;
  - `#ns-profile-hint` (where "API key is required" appears) and the chat log made live regions;
  - the network line (`#assistant-network`): brand and agent count read from `agent-manifest.json` and the published `garden_care.network.json` (agents are the entries that carry `instructions`: 2).
  Recorded runtime limits, not patched (spec 6.6): the chat box is a single-line `<input>` (Enter sends, no Shift+Enter newline); there is no masked "last 4 characters" hint and no show/hide key control (so no `aria-pressed`); the panel labels, the header badge and the provider messages are English in lt; some runtime text is below 16 px in the panel (its own CSS; our scoped rule raises most of it, not all inline sizes); the key sits in localStorage and sessionStorage, plus a cookie on `localhost`/`127.0.0.1` only (the runtime's design; never in a URL). Behaviour checked against a local stub endpoint (401, 429, refused connection, hung request, slow stream with Cancel, success), never a real provider; live provider behaviour is not verified.

- Lazy runtime and performance (AW-37): the runtime is requested only after the first render. `ui.js` raises `garden-rendered` (and sets `data-garden-rendered` on `<html>`) once the garden, tasks and plan are drawn; `AssistantMount.afterFirstPaint()` in `site.js` waits for it, then for one paint (`requestAnimationFrame` then a timeout; timers cover a hidden tab), and only then does `import("./runtime/index.js")`. A broken `ui.js` cannot hold the assistant back: the wait gives up after `AssistantMount.renderWaitMs` (3 s). The 10 s boot deadline (AW-56) starts after that wait, so it still measures only `boot()`. No file in `index.html` or any static import names the runtime. `load-guard.js` (classic script, no imports, no inline script) turns a stuck loading line into a failure notice with a reload hint when ui.js fails to load or the garden has not rendered in 8 s; without JavaScript a `<noscript>` rule shows the content. The runtime import has the same 10 s deadline as `boot()`. Pinned by `lazy-runtime.test.mjs`. Layout shift: while the garden loads only the loading line shows (CSS hides the panels and footer until `#load-status` is hidden; a failed load sets `data-failed` and shows them again), which took the mobile CLS from 0.79 to 0. Measured with Lighthouse 13.9 (mobile, simulated 4G, headless Edge) against `public/agent/` served locally with gzip: performance 90-99 over eight runs (median 98.5; one run 90 with 430 ms TBT from CPU noise), FCP/LCP 0.8-2.0 s, CLS 0. That is a lab run on a development machine, not production: re-run against the deployed `/agent/` before claiming AC3 for the submission. Cache headers for `/agent` stay at the Vercel default (revalidate): file names are not hashed, so a long cache would serve stale code.

- Known issue (D4, left as is): the shell's copy for a failed data load (`app.loadFailed`) is a single short message; it has not been reworked.

### Page-check marks (AW-40, #82)

The runtime builds the chat, so the check already finds it by the reference layout. `LlmSettings.markForCheck()`
(`agent/src/llm-settings.js`, `CHECK_MARKS`) also sets `data-agent-check` on the runtime's controls, from outside
the runtime (which stays byte-identical): `#ns-key` = `key`, `#ns-apply` = `key-save`, `#ns-input` = `input`,
`#ns-send` = `send`. The check reads marks first, so a runtime markup change cannot hide the box. There is no
`start` mark: the chat form is always visible. Pinned by `agent/tests/llm-settings.test.mjs`.

## Vendored code rules

- Never edit `public/agent/runtime/` or `agent/vendor/`. `.gitattributes` disables EOL conversion for them;
  `src/lib/agent-vendor.test.ts` fails if any byte changes.
- To re-pin: clone upstream at the new commit, replace both trees, update both `UPSTREAM.md` files and
  `upstream.commit` in `agent/vendor/MANIFEST.json`, run `node scripts/agent-vendor-manifest.mjs`, review the diff.
- Prettier and ESLint ignore vendored and generated paths.

- Plan table (AW-33): `regions/plan.js` draws the newest preview as one table per plant (date, task, reason, source link; cards on a phone, a real table from 48 rem). The rows come from `App.page.latestPlanReview()`, which is `reviewApplyCarePlan` for the newest previewed `planVersion`: the confirmation dialog reads the same function, so the table and the dialog list the same tasks. `App.page.onPreview(fn)` tells the shell when a preview was made. After a stale plan or a full apply the table says so instead of showing old rows. The panel stays hidden until the first preview.
- Export and import (AW-55): the tasks panel has an "Export my plan (JSON)" button (`regions/export-plan.js`). It downloads the open tasks (title, due date, recurrence, notes, sources, type, plant and variety names) with `schemaVersion`, `generatedAt` and a `sha256:` checksum over the canonical JSON of the rest, so an edited file is detectable. No key, no email, no id of any person goes in. The format and its validator live in `src/lib/care/plan-export.ts` (build half: `plan-export-build.ts`, the only part bundled here). The signed-in app imports the file with the `importCarePlan` server action (editor or owner; see `src/actions/care-plan-import.ts`). The checksum is not a signature: the app validates every field and bound again.

- Accessibility pass (AW-36) and i18n (AW-35): `agent/A11Y.md` holds the audit method, checklist, fixes and what was not tested (no real screen reader). `a11y.js` has the shell's small DOM helpers (`setText`, focus carry-over, deferred live text); `#assistant-live` mirrors the assistant's replies for screen readers (`AssistantMount.announceReplies`). Tests: `a11y.test.mjs`, `i18n.test.mjs`. The live region `#tasks-status` is never a focus target.

## Public URL (AW-08)

The final public URL is the default Vercel domain: `https://garden-journal-delta.vercel.app/agent/` (no custom domain).
Production is open to unauthenticated visitors; preview deployments sit behind Vercel Authentication (302 to the Vercel
SSO page), so only the production URL goes to the checker and to judges. Observed 2026-12-30; details, headers and the
conformance run are in `agent/CONFORMANCE.md` ("Live URL results").
