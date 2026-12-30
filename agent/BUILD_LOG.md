# Build log: Garden Care Agent (Open Agentic Web Challenge)

Evidence for "significantly updated during the submission period" (period starts 2026-11-11).
History is never rewritten or squashed.

## Conventions

- Each story lands as its own branch merged by pull request into `main` (no long-lived feature branch).
- PR title: `AW-NN <title>` (NN = story number from the epic, issue #42).
- Update this file in every AW PR: add a row to the table below (date, what was added, PR link).
- PR link style: `[#123](https://github.com/marraz1/Garden-Journal/pull/123)`; use `TBD` until the PR number exists, then fill it in.

## Baseline (AW-02)

- Recorded: 2026-12-29
- `origin/main` at the start of the agentic work: `27e82362eb4e3502be95942a5e399d4ee364d0af`
  (merge of PR #256), so `git log 27e8236..main` lists exactly the agentic work.

Existing before 2026-11-11 (the Next.js app behind sign-in): garden planning (visual plan editor), plant
catalog, tasks (incl. recurring), journal with photos, and sharing with roles.

Added during the submission period (this work): the public agentic site under `/agent/`, the care-rules
dataset and plan engine, site actions, the two-agent network, BYOK runtime integration, conformance
tooling, hosting changes, and the submission assets.

## Log

| Date | Story | What was added | PR |
| --- | --- | --- | --- |
| 2026-12-29 | AW-02 | Baseline and this log | TBD |
| 2026-12-29 | AW-03 | Vendored agentic-web runtime/skill scripts at `c108374` (Apache-2.0), esbuild bundler, `agent:build`/`agent:check`, hash-manifest test | TBD |
| 2026-12-29 | AW-21/22/23 | Site actions: read (`get_garden_state`, `list_care_rules`, `preview_care_plan`), write (`add_plant`, `complete_task`, `reschedule_task`) and irreversible `apply_care_plan` over `src/lib/care/agent-page.ts`; `agent:test` | TBD |
| 2026-12-29 | AW-37 (bundle size) | Browser bundle of `src/lib/care/demo/index.ts` (esbuild, minified, ESM): 511 139 B raw / 111 354 B gzip down to 147 880 B raw / 44 428 B gzip. Cause: `import { z } from "zod"` kept every zod locale (264 kB); `import * as z from "zod"` tree-shakes them. Budget (spec: < 300 kB JS excluding the runtime, raw vs gzip unstated, raw used) enforced by `npm run agent:size` and `src/lib/care/bundle-size.test.ts` | TBD |
| 2026-12-29 | AW-25, AW-26 | Two-agent HOCON network (`garden_assistant`, `care_planner`), manifest and links, generated `.network.json`, discovery files and `bridge/`; `agent:build` now runs the skill's `build_network.mjs` | TBD |
| 2026-12-29 | AW-24, AW-29 | Page shell (`index.html`, `style.css` with the main app's tokens, en/lt copy, `page.js` building `App.page`, `site.js` mount) and the confirmation dialog for `apply_care_plan`; data published as `public/agent/data/*.json`; front agent can preview its own plan; `agent:size` now also sums the shipped JS (about 181 kB raw of 300 kB) | TBD |
| 2026-12-29 | AW-27, AW-28 | Offline scripted evaluation (26 prompts, graders, reference actions, negative controls), skipped-by-default live harness, `agent/EVAL.md`, About drawer model guidance. Live rubric and provider check not run (need the owner's key) | TBD |
| 2026-12-29 | AW-24, AW-29 (QA fixes) | Language switch now sets the garden locale (`state.setLocale`); assistant panel raised to 16 px text and 44 px targets by scoped CSS; long labels wrap in the dialog; `other` task type labelled "Task". Deliberate deviation from spec 6.5: `garden_assistant` also holds `website_preview_care_plan` (reason: apply must follow a same-turn preview, and `page.asks` needs a real `planVersion`) | TBD |
| 2026-12-29 | AW-43 | Action bridge shares only the `list_care_rules` read (`agent/src/bridge/`, bundled to `public/agent/bridge/bridge-actions.js`); `agent/tests/bridge-actions.test.mjs` | TBD |
| 2026-12-29 | AW-46 | Open assets: reuse and how-to-add-rules section in `data/care-rules/README.md`, `agent/OPEN-ASSETS.md` (licence record open for the owner) | TBD |
| 2026-12-29 | AW-30 | Garden view: bed cards with species/variety chips and a plant detail (upcoming tasks, variety group); works without the assistant; `agent/tests/garden-region.test.mjs` | TBD |
| 2026-12-29 | AW-31 | Task list (`agent/src/regions/tasks.js`): overdue / today / this week / later via `bucketForDueDate`, complete and reschedule through `App.page.completeTask` / `rescheduleTask` (same methods as the actions), recurrence badge, spraying label notice, empty-bucket text, done list; `agent/tests/tasks-region.test.mjs` | TBD |
| 2026-12-29 | AW-32 | Assistant area: sample-question chips (fill the chat box, never send), reason shown when the assistant is offline (page data or runtime) with the dead panel hidden, key note (key held in browser storage only: localStorage and sessionStorage, plus a cookie on local development hosts; never in a URL; sent only to the chosen router), model guidance (`about-models.js`) in the page; `agent/tests/assistant.test.mjs`. Live model behaviour not run (needs the owner's key) | TBD |
| 2026-12-29 | AW-33 | Plan preview table (`regions/plan.js`): grouped by plant, date / task / reason / source link, cards at 360 px, same data as the confirmation dialog (`latestPlanReview` = `reviewApplyCarePlan`, now also carrying `sourceUrl`); `agent/tests/plan-table.test.mjs` | TBD |
| 2026-12-29 | AW-34 | "How it works" drawer (`how-it-works.js`, native modal dialog as a side sheet, opened from the top bar): the two agents, plan engine versus model, rule sources, confirmation before writes, bring-your-own-key and what leaves the browser, what the demo cannot do, open assets, links to the network JSON and the repository. Facts pinned by `agent/tests/how-it-works.test.mjs`. Lithuanian copy is a first translation awaiting native review; live-model status stays "not run" | TBD |
| 2026-12-29 | AW-35, AW-36 | en/lt parity, default language, no-literal checks pinned by `agent/tests/i18n.test.mjs` (AW-35). Accessibility audit of the finished page in headless Chrome (axe-core 4.13, keyboard walk, 320 px / 200-400 % zoom, reduced motion, forced colours; 8 theme/language/size combinations x 11 states): 0 axe violations after fixes (dark-theme contrast, text-field borders, sticky top bar, live-region duplicates, focus carry-over, assistant reply log, forced-colours states); `agent/A11Y.md`, `agent/tests/a11y.test.mjs`. No real screen reader was available | TBD |
| 2026-12-29 | AW-56 | LLM settings panel and chat form (runtime UI, no custom client): `llm-settings.js` adds the status line per error kind (401/403, 429, network/CORS, timeout, stopped), Cancel for a running turn, "Delete setup" now also clears the tab's key (AW-32 QA finding) via the runtime's `saveTabByokSetup(null)`, Lithuanian chat form wording, the network name and agent count, live regions; dark-mode fix for the agent cards. QA fixes: dark-mode contrast of provider links, warning hint and focus ring; 10 s boot deadline with a "Clear the saved setup" escape; empty-reply, mid-reply-drop and working states in the status line; Delete setup clears the selection when another setup is saved; key note names the loopback cookie. Checked in headless Edge against a local stub endpoint only; `agent/tests/llm-settings.test.mjs`. Live provider behaviour not run | TBD |
| 2026-12-29 | AW-37 (lazy runtime, Lighthouse) | The runtime is imported only after the garden, tasks and plan rendered and painted (`ui.js` signal, `AssistantMount.afterFirstPaint`); browser check (headless Edge): garden rendered at about 1.3 s, first runtime request about 20 ms later, in 5 of 5 runs, assistant still boots. Layout shift 0.79 to 0 (panels and footer stay hidden while the loading line shows). Lighthouse mobile on a local gzip static server: 72 before, 90-99 after (8 runs, median 98.5); production not measured. `agent/tests/lazy-runtime.test.mjs` | TBD |
| 2026-12-29 | AW-37 (QA fixes) | A failed or absent ui.js no longer leaves the page on "Loading...": `load-guard.js` (a classic script with no imports: capture-phase error listener for ui.js plus an 8 s timer; English and Lithuanian text in `data-failed-text[-lt]` on the loading line, no inline script) and a `<noscript>` notice (English only: `app.noscript`) that shows the content; slow `import("./runtime/index.js")` gets the 10 s deadline too; date width and `main` height reserved (CLS 0.001 at 360 and 1280 px under 4x CPU throttle in headless Edge). Browser-checked with ui.js 404, ui.js blocked and JS disabled | TBD |
| 2026-12-29 | AW-40 | `data-agent-check` marks (`key`, `key-save`, `input`, `send`) set on the runtime chat controls by `llm-settings.js`; runtime and vendor untouched. Local `--local-site --scripted-only` check: `page.runs` PASS before (reference layout) and after (INFO: driven by the marks). Production run not done | TBD |
| 2026-12-29 | AW-41 | Key audit: `scripts/agent-key-scan.mjs` (`npm run agent:scan`, also in `agent:check`) scans every published file, the bundle and agent source for key shapes; `files.secrets` and `page.key` pass in a scripted local run; manual network check with a stub provider and the stand-in key recorded in `agent/KEY-AUDIT.md` (key only in the provider Authorization header and browser storage; loopback cookie on dev hosts noted); revocation checklist left to the owner | TBD |
| 2026-12-30 | AW-08, AW-09 | Live checks (no changes to Vercel): production `https://garden-journal-delta.vercel.app/agent/` is public (no SSO, CORS `*`, `/agent` 308 to `/agent/`), previews are SSO-protected. `check_site.mjs <url>/agent/ --scripted-only` on the live URL: PASS, all file checks PASS; P2 INFO (by design), P4 INFO (empty plan until 2027-01-01). 2027-01-10 repeat checks listed as future steps, not done | TBD |
