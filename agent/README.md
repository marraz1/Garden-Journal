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
npm run agent:check   # fail if committed output is stale or vendored files were modified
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

- Assistant area (AW-32): `AssistantMount.start()` boots the runtime and then shows the sample-question chips and the model guidance (`about-models.js`, in the visitor's language). A chip only puts its question in the chat box. If boot fails, `showOffline(stage)` names the reason (`page` data or `runtime`), and hides the empty panel; the garden and tasks keep working. The site code never reads, stores, logs or sends the key: the runtime's BYOK mechanism (`public/agent/runtime/byok.js`) owns it, and `assistant.test.mjs` pins that. The key lives in browser storage only (localStorage and sessionStorage; a cookie on local development hosts), never in a URL, and is sent only to the chosen router.

- How it works drawer (AW-34): `how-it-works.js` builds a native modal `<dialog>` (side sheet) from `HOW_SECTIONS` and the `how.*` copy; it is bundled into `ui.js`. Every statement is pinned to the repo by `how-it-works.test.mjs`: change the copy and the test together, and re-verify against runtime behaviour in the final week (AC 3).

- Known runtime behaviour: "Delete setup" clears localStorage and the cookie but leaves the tab's sessionStorage key until the tab closes, so the key note tells visitors to close the tab. The runtime is vendored; any change belongs to AW-56 (#98).

- Known issue (D4, left as is): the shell's copy for a failed data load (`app.loadFailed`) is a single short message; it has not been reworked.

## Vendored code rules

- Never edit `public/agent/runtime/` or `agent/vendor/`. `.gitattributes` disables EOL conversion for them;
  `src/lib/agent-vendor.test.ts` fails if any byte changes.
- To re-pin: clone upstream at the new commit, replace both trees, update both `UPSTREAM.md` files and
  `upstream.commit` in `agent/vendor/MANIFEST.json`, run `node scripts/agent-vendor-manifest.mjs`, review the diff.
- Prettier and ESLint ignore vendored and generated paths.

- Plan table (AW-33): `regions/plan.js` draws the newest preview as one table per plant (date, task, reason, source link; cards on a phone, a real table from 48 rem). The rows come from `App.page.latestPlanReview()`, which is `reviewApplyCarePlan` for the newest previewed `planVersion`: the confirmation dialog reads the same function, so the table and the dialog list the same tasks. `App.page.onPreview(fn)` tells the shell when a preview was made. After a stale plan or a full apply the table says so instead of showing old rows. The panel stays hidden until the first preview.

- Accessibility pass (AW-36) and i18n (AW-35): `agent/A11Y.md` holds the audit method, checklist, fixes and what was not tested (no real screen reader). `a11y.js` has the shell's small DOM helpers (`setText`, focus carry-over, deferred live text); `#assistant-live` mirrors the assistant's replies for screen readers (`AssistantMount.announceReplies`). Tests: `a11y.test.mjs`, `i18n.test.mjs`. The live region `#tasks-status` is never a focus target.
