# In-app assistant: agent network and tools

Story AI-04 (#330), epic #326. Requirements: `app_requirements/sodo-app-ai-padejejas.en.md`.

## Two networks, two places

| | Public demo (`/agent/`) | In-app assistant |
| --- | --- | --- |
| Source | `agent/garden_care.hocon`, `agent/agent-manifest.json` | TypeScript in `src/lib/assistant/` |
| Build | `npm run agent:build` writes `public/agent/*.json` (committed) | None. `buildAppNetwork` / `buildAppManifest` run from the tool registry |
| Served from | static files in `public/agent/` | route handler `src/app/api/assistant/agent/[file]/route.ts` (`/api/assistant/agent/agent-manifest.json`, `.../garden_journal.network.json`) |
| Name | `garden_care` / `garden_assistant` | `garden_journal` / `garden_journal_assistant` |
| Garden | demo garden kept in the browser | the signed-in user's real garden, through server actions |
| Tools | seven `website_*` actions, all implemented | only registry rows with `implemented: true` |

Why TypeScript and not the HOCON build: the network must list only implemented tools, and the instructions
must name only those. Generating both from the registry in the same process makes that a plain unit test
(`src/lib/assistant/network.test.ts`) with no committed generated file that can go stale, and a
route handler keeps nothing under `public/`. The demo's build, its vendored scripts and its output are untouched.

What is public: the two JSON files are readable by anyone, because the runtime fetches them without cookies.
They hold only instructions and tool names (a test checks for keys, emails, paths and dates). Garden data and
every change go through server actions that call `requireGardenAccess`. The route is in the public-surface
test's allow list (`src/lib/public-surface.test.ts`) with exactly one import.

## Files (`src/lib/assistant/`)

- `tools.ts`: the registry, one row per tool of section 5, with the role gate (`action`), the runtime `effect`, the owning story and `implemented`. `toolsForRole` gives a viewer only tools that do not change data.
- `instructions.ts`: the versioned instruction text and the `{tool_section}` placeholder filled from the registry.
- `language.ts`: `languageInstruction(locale)`. The network is static JSON, so the chat prepends this line to every user message (`withLanguageInstruction`).
- `network.ts`: builds the manifest and network.

## Target tool list (section 5)

| Tool | Gate | Effect | Story | Implemented |
| --- | --- | --- | --- | --- |
| `get_garden_state` | viewer | read | AI-08 | no |
| `list_care_rules` | viewer | read | AI-09 | yes (`listCareRulesForAssistant`, `src/actions/assistant-care-rules.ts`) |
| `preview_care_plan` | viewer | read | AI-19 | no |
| `apply_care_plan` | editor | irreversible | AI-20 | no |
| `create_task` | editor | irreversible | AI-15 | no |
| `complete_task` | editor | irreversible | AI-15 | no |
| `reschedule_task` | editor | irreversible | AI-16 | no |
| `add_plant` | editor | irreversible | AI-17 | no |
| `open_page` | viewer | read | AI-17 | no |

Until a row is implemented the network lists no tool and the instructions tell the model it has none.
Saving tools use effect `irreversible` because only that effect makes the engine ask the user to confirm.

## How to add a tool

1. Write the server action (it must call `requireGardenAccess(gardenId, action)`) and the browser-side handler.
2. Register the handler with `engine.actions.register(...)` when the chat creates the engine, with the registry's `description`, `effect` and a JSON-Schema input (a bounded subset: see `checkSchema` in `public/agent/runtime/actions.js`).
3. In `tools.ts`, set `implemented: true` on the row. That is all: the manifest `agentTools`, the network toolbox entry, the agent's `tools` and the instruction text follow from the flag. A tool missing from any of those three places is silently dropped by the runtime, which is why they are generated together.
4. Add tests for the handler and for the role gate. `network.test.ts` fails if the network lists a tool that is not implemented or if the three places disagree.

Do not edit `public/agent/runtime/`, `agent/vendor/` or `agent/` for the app.
