# Garden Care Agent: project description

Entry for the Open Agentic Web Challenge, written for the judges. The site is bilingual (English and Lithuanian); this document is English only.

| What                               | URL                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------- |
| Live site (no sign-in, no payment) | https://garden-journal-delta.vercel.app/agent/                          |
| Network JSON                       | https://garden-journal-delta.vercel.app/agent/garden_care.network.json  |
| Manifest                           | https://garden-journal-delta.vercel.app/agent/agent-manifest.json       |
| Repository                         | https://github.com/marraz1/Garden-Journal                               |

The sources are in `agent/`; the committed static output is in `public/agent/`. The entrant is the repository owner.

## The problem

A home gardener with a few fruit trees, berry bushes and vegetable beds must remember a different calendar for each plant: when to prune an apple, cut raspberry canes, earth up potatoes, or when a spray is even appropriate. The knowledge is scattered across horticultural pages and depends on the plant, its age and its variety group. Generic chatbots answer fluently but invent dates and, worse, products and doses for sprays, the one place where a wrong answer can do harm.

The Garden Care Agent answers "what does my garden need, and when?" for a demo garden in a Lithuanian climate, from care rules that a person read and sourced, and writes tasks into the garden only after the visitor approves them.

## Features

- A public page with a demo garden (beds, plants with variety and planting year, tasks). It works without any model: browse plants, see tasks grouped as overdue, today, this week and later, complete or reschedule them, and see recurring tasks produce their next occurrence.
- A chat assistant that, with the visitor's own key, answers care questions, previews a care plan, adds a plant, and completes or reschedules tasks.
- A plan table per plant: date, task, reason and a link to the source for every proposed task.
- A confirmation dialog before anything is written; declining writes nothing.
- Export of the plan as checksummed JSON; the signed-in Garden Journal app can import it and can also suggest a plan from the same rules.
- English and Lithuanian, light and dark theme, keyboard operable, mobile first (44 px touch targets).

Dataset, counted from `data/care-rules/`: **13 species** (apple, pear, plum, cherry, red currant, black currant, gooseberry, raspberry, strawberry, tomato, cucumber, potato, carrot) and **104 care rules**, each with a source (title, URL, retrieval date). The rules cite 30 distinct pages on 6 hosts: www.rhs.org.uk (55 rules), lammc.lt (36), zum.lrv.lt (9), www.vle.lt (2), proagria.fi (2). Task types: pruning 22, harvest 20, other 18, watering 13, fertilizing 12, spraying 11, planting 4, sowing 3, weeding 1.

## Architecture

- **Static agentic site.** `/agent/` is plain files on Vercel. No backend, no database, no account. The demo garden is per visitor, in `localStorage`, seeded from JSON; a reset control restores it.
- **Manifest.** `agent-manifest.json` declares one network (`garden_care`, front agent `garden_assistant`), the model router, a closed peer policy (`allowed_peers: []`) and the seven site actions.
- **Network JSON.** `garden_care.network.json` is generated from a hand-written HOCON file and committed. Two agents: `garden_assistant` (talks to the visitor, holds read and write actions) and `care_planner` (read-only specialist: state, rules, plan preview).
- **Runtime.** The open runtime is vendored unchanged and pinned (a test checks its hashes), and loaded after the garden has rendered. It runs the agent loop in the browser and provides the key panel.
- **Site actions.** `get_garden_state`, `list_care_rules`, `preview_care_plan`, `add_plant`, `complete_task`, `reschedule_task` and `apply_care_plan`, with strict schemas and capped results. `apply_care_plan` is marked irreversible.
- **Deterministic plan engine.** `src/lib/care/plan.ts` is a pure function: garden state, rules and a Vilnius-pinned date in, proposed and skipped tasks out. The same input gives the same plan.
- **The model's role.** The model chooses actions, scopes the request, explains results and applies the plan the visitor approved. It does not compute dates or author rules or sources.
- **Care rules.** JSON validated by a Zod schema. A lint fails the build on a missing source, and on any spraying rule that names a product, active substance or dose.

## Who pays for model calls

The visitor, with their own key (bring your own key). The router is the one in the manifest (`https://api.otari.ai/api/v1`, recommended model `alibaba/qwen3.8-flash`); the visitor may use another browser-callable provider. The project pays nothing: no `publisher_funded`, no server-side proxy, no key of the entrant anywhere. The site is useful without a key; the chat asks for one when needed.

Per `agent/KEY-AUDIT.md`, the key is kept in browser storage only (plus a cookie on loopback development hosts), never in a URL, and sent only to the chosen router. A scan of every published file and the bundle finds no key-shaped string. "Delete setup" also clears the tab's copy.

## How the agent stays grounded

- **Rules with sources.** Every proposed task comes from a rule with a source link, shown in the plan table and the dialog.
- **Deterministic engine.** Dates and eligibility (window, plant age, variety group, region) come from code.
- **No hallucinated dosing.** The 11 spraying rules give timing and purpose only. The lint forbids products and doses in data, every spraying task carries a fixed "choose a registered product and follow its label" notice, and the agent instructions say to decline product and dose questions (the fifth sample query tests this).
- **Stale-plan guard.** A preview returns a `planVersion`; `apply_care_plan` refuses one that no longer matches the garden.
- **Confirmation dialog.** A native modal lists exactly what will be written; Escape or "Don't add" writes nothing. The planner agent cannot reach `apply_care_plan`.
- **Evaluation.** An offline scripted run of 26 prompts (sample queries, dose requests, prompt injection, off-topic, plan flow, Lithuanian) drives the real runtime and network with a scripted model: 26 of 26 pass the graders and negative controls are flagged. It tests wiring and the audit trail, not a real model.

## How it uses the open agentic web specification

| Element             | Use                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Manifest            | Network, router, peer policy, actions, linking; `deployment.mode: static`, `direct_byok: true`.                                  |
| Network JSON        | Generated and committed; two agents; grounded tools only; no shared private context.                                             |
| Runtime             | Vendored browser runtime loads the network, runs the loop, renders the key panel.                                                |
| Site actions        | Seven `website_*` actions on the page's own state; the irreversible one asks first.                                              |
| Bring your own key  | Visitor's key, manifest's router, no publisher funding.                                                                          |
| Optional peer calls | Supported by the platform, deliberately closed: `allowed_peers` is empty, mode `closed`.                                         |
| Read-only bridge    | `public/agent/bridge/` shares one read, `list_care_rules`, so other agentic sites can query sourced rules. No state, no writes.   |

Conformance: the project vendors the challenge's own checker unmodified. Against the live URL on 2026-12-30 with `--scripted-only` it reported `Result: PASS`: all 23 file checks and page checks P1, P3, P5 and P6 passed (`agent/CONFORMANCE.md`). The care-rules data, variety map, JSON Schema and plan engine are reusable (`agent/OPEN-ASSETS.md`).

## Built during the submission period versus existing before 2026-11-11

The period starts on 2026-11-11. History was not rewritten or squashed. Evidence comes from `git log` and `gh pr list --state merged` (queried 2026-12-30, `main` at `4f445e0`).

**Existing before 2026-11-11: the Garden Journal main app.** A mobile-first Next.js app behind sign-in. Its history is 16 commits on 2026-08-19 and 2026-08-21 and merged pull requests #1 to #4: scaffold with auth, i18n and design system; garden sharing, plan editor, plants, tasks and progress journal; bed pages; Neon and Vercel setup; email and password accounts; review tooling and docs. So the visual plan editor, plant catalog, tasks (including recurring), photo journal and role-based sharing already existed. There is no commit between 2026-08-21 and 2026-12-16, and no agentic site, care-rules dataset, plan engine or site action existed before the period.

**During the period.** All 364 commits since 2026-11-11 fall between 2026-12-16 and 2026-12-30, in 133 merged pull requests (#7 to #320). The baseline for the agentic work is commit `27e8236` (merge of #256), so `git log 27e8236..main` lists exactly it; `agent/BUILD_LOG.md` has the per-story log.

**A. The agentic entry: 35 pull requests, all 2026-12-29 and 2026-12-30.** Care-rules schema and dataset, plan engine, demo garden, site actions, network and manifest, page and dialog, BYOK panel, accessibility and i18n, conformance, key audit, live URL check, bridge, and the main-app integration.

| PR | Merged | Title |
| --- | --- | --- |
| [#282](https://github.com/marraz1/Garden-Journal/pull/282) | 2026-12-29 | AW-02, AW-03: baseline log, vendored agent runtime, esbuild bundler |
| [#283](https://github.com/marraz1/Garden-Journal/pull/283) | 2026-12-29 | AW-10: care-rules schema, species list, variety groups, plan contracts |
| [#284](https://github.com/marraz1/Garden-Journal/pull/284) | 2026-12-29 | AW-04: conformance runbook from the local reference run |
| [#285](https://github.com/marraz1/Garden-Journal/pull/285) | 2026-12-29 | AW-06, AW-07: serve /agent/ publicly with CORS and sandbox CSP headers |
| [#286](https://github.com/marraz1/Garden-Journal/pull/286) | 2026-12-29 | AW-15: deterministic care plan engine (buildCarePlan) |
| [#287](https://github.com/marraz1/Garden-Journal/pull/287) | 2026-12-29 | AW-11: care rules for apple, pear, plum and cherry |
| [#288](https://github.com/marraz1/Garden-Journal/pull/288) | 2026-12-29 | AW-12: care rules for red currant, black currant, gooseberry, raspberry, strawberry |
| [#289](https://github.com/marraz1/Garden-Journal/pull/289) | 2026-12-29 | AW-13: care rules for tomato, cucumber, potato and carrot |
| [#290](https://github.com/marraz1/Garden-Journal/pull/290) | 2026-12-29 | AW-14: variety-to-group mapping for apple and pear |
| [#291](https://github.com/marraz1/Garden-Journal/pull/291) | 2026-12-29 | AW-14b: more cultivar groups (raspberry, strawberry, tomato, potato) |
| [#292](https://github.com/marraz1/Garden-Journal/pull/292) | 2026-12-29 | AW-18/19/20: demo garden seed, state and task lifecycle |
| [#293](https://github.com/marraz1/Garden-Journal/pull/293) | 2026-12-29 | AW-16/17: dataset lint suite and yearly recurrence tests |
| [#294](https://github.com/marraz1/Garden-Journal/pull/294) | 2026-12-29 | AW-25/26: HOCON agent network and manifest |
| [#295](https://github.com/marraz1/Garden-Journal/pull/295) | 2026-12-29 | AW-37 (part): demo bundle 511 KB to 148 KB raw |
| [#297](https://github.com/marraz1/Garden-Journal/pull/297) | 2026-12-29 | AW-05: agent CI job and conformance script |
| [#298](https://github.com/marraz1/Garden-Journal/pull/298) | 2026-12-29 | AW-21/22/23: site actions (read, write, apply_care_plan) |
| [#299](https://github.com/marraz1/Garden-Journal/pull/299) | 2026-12-29 | AW-27/28: scripted-model evaluation and model guidance |
| [#300](https://github.com/marraz1/Garden-Journal/pull/300) | 2026-12-29 | AW-43/46: read-only bridge and open-assets docs |
| [#301](https://github.com/marraz1/Garden-Journal/pull/301) | 2026-12-29 | AW-24/29: confirmation dialog and agent page shell |
| [#302](https://github.com/marraz1/Garden-Journal/pull/302) | 2026-12-29 | AW-32: assistant chips, key note, model guide, offline state |
| [#303](https://github.com/marraz1/Garden-Journal/pull/303) | 2026-12-29 | AW-30/31: garden view, plant detail, calendar and task list |
| [#304](https://github.com/marraz1/Garden-Journal/pull/304) | 2026-12-29 | AW-34: How it works drawer |
| [#305](https://github.com/marraz1/Garden-Journal/pull/305) | 2026-12-29 | AW-33: plan preview table |
| [#306](https://github.com/marraz1/Garden-Journal/pull/306) | 2026-12-29 | AW-38: Try the AI demo link on sign-in, sign-up and the profile menu |
| [#309](https://github.com/marraz1/Garden-Journal/pull/309) | 2026-12-29 | Fix /agent redirect (#308) and add a link back to the app (#307) |
| [#310](https://github.com/marraz1/Garden-Journal/pull/310) | 2026-12-29 | AW-35/36: i18n parity tests and accessibility pass |
| [#311](https://github.com/marraz1/Garden-Journal/pull/311) | 2026-12-29 | AW-56: LLM settings panel and chat form |
| [#313](https://github.com/marraz1/Garden-Journal/pull/313) | 2026-12-29 | AW-40: chat findable by the page check |
| [#314](https://github.com/marraz1/Garden-Journal/pull/314) | 2026-12-29 | AW-37: lazy runtime load and layout-shift fix |
| [#315](https://github.com/marraz1/Garden-Journal/pull/315) | 2026-12-29 | AW-41: key-handling audit (scan, record) |
| [#316](https://github.com/marraz1/Garden-Journal/pull/316) | 2026-12-30 | AW-52: spraying task type |
| [#317](https://github.com/marraz1/Garden-Journal/pull/317) | 2026-12-30 | AW-08/09: live URL results and conformance record |
| [#318](https://github.com/marraz1/Garden-Journal/pull/318) | 2026-12-30 | AW-53: care rules tables and idempotent loader |
| [#319](https://github.com/marraz1/Garden-Journal/pull/319) | 2026-12-30 | AW-54: suggest and accept a care plan in the signed-in app |
| [#320](https://github.com/marraz1/Garden-Journal/pull/320) | 2026-12-30 | AW-55: export the demo plan and import it into a garden |

**B. Other work on the main app: 98 pull requests (#7 to #281), 2026-12-16 to 2026-12-29.** Not part of the agent entry, but done in the period: the V2 requirements and design canvas (#7); the map-based garden plan (V2-01 to V2-34, #100 to #153); an image-background garden option that also removed the Google Maps code (IMG-01 to IMG-11, #165 to #179); and hardening and polish (validation and guards, privacy fixes, localized emails, orphan-photo sweeper and upload quota, phone and 44 px touch-target fixes, plan camera behaviour, a photo-deletion security fix #279, a Next.js and dependency upgrade #281). Every title and date is available through `gh pr list --state merged --json number,title,mergedAt`.

Check: 4 before the period + 98 (B) + 35 (A) = 137 merged pull requests.

## Limits

- **No live model verification.** The page check P2 (one real model request) and the manual rubric over the 26 prompts need a key and have not been run; the live conformance run was `--scripted-only`. Whether a real model reliably declines dose questions, stays in language and resists injection is unproven. The code-level safeguards do not depend on it. No second provider was tested.
- **Dormant season.** The demo plan is empty until about 1 January 2027 (nothing is due in a Lithuanian winter), so check P4 (the confirmation dialog) showed INFO, not PASS, on 2026-12-30. It must be re-run once plans are non-empty.
- **Lithuanian copy** is a developer and machine-assisted translation awaiting native review. English is the reference.
- **Screen readers.** The accessibility pass (axe-core, keyboard, zoom, 0 violations after fixes) used no real screen reader, nor Firefox, Safari, real touch devices or Windows High Contrast.
- **Rule content.** Rules have not had expert horticultural review. Some timings are inferred and say so: the `june-bearing` strawberry group (Honeoye, Elkat, Elsanta, Polka) and `apple.prune.formative`. Coverage is central Lithuania only.
- **Demo scope.** One browser-local demo garden; no weather, disease diagnosis, or reminders while the tab is closed.
- **Runtime limits** (`agent/README.md`): single-line chat box, no show/hide key control, some runtime text under 16 px, runtime panel labels stay English in the Lithuanian interface.
- **Performance** was measured in a lab only (Lighthouse mobile, local server, 90 to 99), not on the deployed site.
- **Licence.** The repository has no `LICENSE` file yet, so no reuse rights are granted for the open assets until the entrant chooses one. Source-site terms for derived factual data are unchecked.
