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
- `turn-context.ts`: the per-turn lines before the user message: the language, and for a viewer (or an unknown role) that the user can only view this garden (AI-14).
- `confirmation.ts`: asking before a change (AI-14). Pure: decides whether to ask and builds the card content from the call's structured arguments.
- `care-review.ts`: reviewing and saving a care plan (AI-20). Pure: the review types, what the model reads, the chunked `saveSelection`.
- `network.ts`: builds the manifest and network.

## Target tool list (section 5)

| Tool | Gate | Effect | Story | Implemented |
| --- | --- | --- | --- | --- |
| `get_garden_state` | viewer | read | AI-08 | yes (`getAssistantGardenState`, `src/actions/assistant.ts`) |
| `list_care_rules` | viewer | read | AI-09 | yes (`listCareRulesForAssistant`, `src/actions/assistant-care-rules.ts`) |
| `preview_care_plan` | viewer | read | AI-19 | yes (`suggestCarePlan`, `src/actions/care-plan.ts`) |
| `apply_care_plan` | editor | irreversible | AI-20 | yes (`acceptCarePlanReport`, `src/actions/care-plan.ts`; own review card) |
| `create_task` | editor | irreversible | AI-15 | yes (`createTaskForAssistant`, `src/actions/assistant-tasks.ts`) |
| `complete_task` | editor | irreversible | AI-15 | yes (`completeTaskForAssistant`, `src/actions/assistant-tasks.ts`) |
| `reschedule_task` | editor | irreversible | AI-16 | yes (`rescheduleTask`, `src/actions/tasks.ts`) |
| `add_plant` | editor | irreversible | AI-17 | yes (`addPlantFromAssistant`, `src/actions/assistant-plants.ts`) |
| `open_page` | viewer | read | AI-17 | yes (`openPageForAssistant`, `src/actions/assistant-links.ts`) |

Until a row is implemented the network lists no tool and the instructions tell the model it has none.
Saving tools use effect `irreversible` because only that effect makes the engine ask the user to confirm.

## `get_garden_state` (AI-08, #334)

- Server action `getAssistantGardenState(gardenId)` in `src/actions/assistant.ts`: `requireGardenAccess(gardenId, "view")`, a non-member gets `notFound`.
- Handler in `src/lib/assistant/handlers.ts` (`ASSISTANT_HANDLERS`). It takes no arguments: the app passes the active garden, the model cannot choose one. The chat (AI-03) registers it with `engine.actions.register`.
- Result: `today` (Europe/Vilnius, `yyyy-MM-dd`), `garden {id, name}`, `objects`, `beds`, `plants`, open `tasks` (overdue first, each with `overdue`), all with ids, plus `notice`, `truncated` and `omitted {objects, beds, plants, tasks}`.
- Never in the result: email, members, address or location text, coordinates, geometry, photo links, user ids. Queries name their columns, and `trimGardenState` (`garden-state.ts`) copies only known fields.
- Size: list limits (80 objects, 60 beds, 150 plants, 60 upcoming tasks, 1,000 overdue tasks as a hard ceiling), texts cut to 80/120/200 characters, and a 56,000-byte budget for the whole result (the runtime caps a result at 64 KB). The budget is spent in this order: (1) a reserved share for objects (4,000 bytes), beds (4,000) and plants (8,000), so the records that task ids point at are always present; (2) overdue tasks, oldest first, written short (no notes, title cut to 60 characters); (3) upcoming tasks; (4) any space left goes back to more objects, beds and plants.
- What is guaranteed: overdue tasks are cut only after every upcoming task is gone, and never to make room for structure beyond its reserve. At least 100 overdue tasks with the longest allowed Lithuanian text always fit (tested), with the structure present. A garden with more overdue tasks than fit keeps the oldest ones, and `omitted.tasks` says how many were left out; it is exact.
- References: a task's `bedId`/`plantId`/`objectId`, a plant's `bedId`/`objectId` and a bed's `objectId` are kept only when they point at a record of this garden (`scopeReferences`); anything else becomes null. Own ids are read per garden (up to 5,000 per kind).
- Texts typed by members are data (R7.4): the result carries `notice`, the instructions say the same, and texts are flattened to one line.
- Works for V1 gardens (beds, no objects) and V2 gardens.

## `reschedule_task` (AI-16, #342)

- Server action `rescheduleTask(taskId, dueDate)` in `src/actions/tasks.ts`: loads the task, then `requireGardenAccess(task.gardenId, "editContent")` (viewer `forbidden`, non-member `notFound`), then checks the date (`invalidDate`; a real calendar day, so `2026-02-30` is refused) and the status (`taskNotOpen` for done or skipped). The write sets the `due_date` column only and is conditional on `status = open`, so a completion between the read and the write is refused too.
- A repeating task: only this occurrence moves. Its rule, series and the other occurrences stay; completing it later works out the next one from the new date.
- Result: `{ id, title, dueDate, previousDueDate }`. The instructions tell the model to name the task and its new date in the reply.
- Relative dates ("tomorrow", "next Monday") are worked out by the model from `today` in `get_garden_state` (Europe/Vilnius); the schema takes `format: "date"`, which the runtime checks as a real day.
- Asking: one task, no list, so no `batchArg`; the "Ask before every change" switch decides, and a second change in the same turn always asks.

## `add_plant` and `open_page` (AI-17, #343)

- `add_plant(bedId, name, variety?, quantity?, plantedDate?, status?)`: `addPlantFromAssistant(gardenId, args)` checks `requireGardenAccess(gardenId, "editContent")` first, validates the arguments strictly (extra keys such as `gardenId` or `catalogId` are refused), and looks the bed up inside the app's garden (another garden's bed is `notFound`). The model never sends a catalogue id: the server matches the typed name against the Lithuanian, English and Latin catalogue names (whole name, ignoring case and accents, `plant-match.ts`) and links the entry, otherwise it saves the name as typed. It then calls `createPlant`. One plant, so no `batchArg`; the "Ask before every change" switch decides.
- The bed must be named. If it is missing or unclear the instructions make the model ask which bed, without calling the tool.
- A tree, bush or any other object is not added by this tool: the model must not choose a place. It calls `open_page` with `target: "plan"` and `addKind`; the link is `/plan?add=<kind>` (`/en/plan?add=<kind>`), which the plan already honours (`PlanPendingAdd`, V2-17/18): the user then marks the place. `addKind` must be a kind the editor can mark or draw; a viewer gets no add link.
- `open_page(target, id?, addKind?)`: `task` (list page `/tasks`; there is no page per task), `object`, `bed` (a map bed goes to its object page) and `plan`. The record must belong to the app's garden. The result's `path` carries the locale prefix (`localizedPath`: `/en/...` for English, none for Lithuanian) and the model puts it in a markdown link.
- Following a link keeps the conversation: the chat state lives in `AssistantProvider` in `AppShell`, in the shared `(app)` layout, so an in-app navigation does not unmount it (pinned by `app-shell.persist.test.ts`). Replies render links with `next/link` through the safe renderer, which allows only in-app paths and https. On a phone the sheet covers the page, so a click on an in-app link closes the sheet (`onNavigate`); the conversation stays and the chat button reopens it. The web window stays beside the page.

- **Grid plan (V1 garden).** The old grid plan has no `?add=` hand-off. For a garden without a boundary, `open_page` with `addKind` returns the plain plan path, `canMarkOnPlan: false` and a note; the model tells the user to add the object from the plan's own add menu instead of promising a ready-to-mark plan.
- **Card values.** A plant's `status` is shown in the app language (`assistant.confirm.value.status.*`); an unknown value is shown as typed.
- **Tests.** `assistant-plants.test.ts` asserts the catalogue query (whole name, folded, `escapeLike`) through `PgDialect`; `assistant-plants.db.test.ts` runs it on the dev branch (`RUN_DB_TESTS=1`, synthetic catalogue rows only).
- **Known limits (AI-17).** (1) On a phone, following a link while a confirmation card is open closes the sheet and so declines the card (a screen reader is told by the notice region; see `accessibility.md`). (2) Inline links in replies are about 21 px tall; every link is also offered as a 44 px row under the reply (AI-24), and a card declined by following a link is announced and shown (`assistant.notice.declined`).declinedOnClose` is announced when a link or close declines a card. (3) Only a whole catalogue name links: a singular form of a name (for example "pomidoras" when the entry is "Pomidorai") stays free-form.

## Roles and asking before a change (AI-14, #340)

- **Role gate.** `toolsForRole` registers only read tools for a viewer; the engine's signature includes the tool set, so a role change builds a new engine on the next message (history carries over). Each call re-checks the role (`viewOnly` result, no server call). The server action stays the authority: if this page does not know yet, the action's `forbidden` comes back and the model is told the user can only view this garden (`tool-result.ts`).
- **Asking.** Every tool whose `effect` is not `read` is registered with the engine as `irreversible` (`engineEffect`), because the engine asks only for that. `engine.onActionConfirm` is wired in `conversation.ts` (`askBeforeChange`): switch on, ask; switch off, a single change runs; `alwaysConfirm` on the row, a `batchArg` list of two or more, or a request of several actions asks regardless of the switch. The card (`confirmation-card.tsx`) is drawn from `snapshot.pending`, built from the arguments and the names in `get_garden_state`; only `controller.answer(id, accepted)` (the buttons) settles it. Decline gives the model a receipt with status `cancelled` and the step shows "declined". Stop, New chat and a garden switch cancel a pending question.
- **Several changes in one turn.** The first change of a user turn may run without asking when the switch is off; the second and later ones in the same turn always ask (the card says why), whether the model sends them in one step or in several. This stops a batch being split into single calls. The count starts again with each user message.
- **The card never hides anything silently.** Values are shown in full as plain text (objects and lists too). The collapsed card shows 5 lines per field and 120 characters per line, with "+N more" and an ellipsis; when anything is hidden, Confirm stays off until "Show all details" is pressed. A call too deep or too large to show (see `REVIEW_LIMITS`) can only be declined. Closing the window with a card open declines it.
- **Id argument convention (AI-15 to AI-17).** Name an argument that holds a record id after the record and end it in `Id` or `Ids`: `bedId`, `targetBedId`, `parentTaskId`, `plantIds` (matched ignoring case, on the end of the key; kinds: bed, plant, object, task). The card then shows the garden's name for it, and "not found in this garden" for an id it does not know. Other keys are shown as typed.
- **Adding a tool that saves.** Set `effect: "irreversible"`, and `batchArg` (the name of its list argument) or `alwaysConfirm` when it saves several things. Add the tool name under `assistant.confirm.tools` and its argument keys under `assistant.confirm.field` in both catalogs; a key without a label is shown by its schema name.

## Work while the window is closed (AI-21, #347)

- **The conversation does not depend on the window.** The `ConversationController` is parked in `AssistantProvider`, mounted once in `AppShell` (the `(app)` layout), so it outlives both closing the window and client navigation. Closing only hides the window; nothing stops the turn. A test moves between pages mid-turn and finds the same chat.
- **Language change rebuilds the provider.** Changing language replaces the whole `[locale]` segment, and the root layout lives under it, so the provider is remounted (it cannot be hoisted above it). It outlives page navigation inside one locale, not a locale change by itself. So the controller is also kept in module scope (`chatStore` in `assistant-provider.tsx`), keyed by the signed-in user (`ownerKey`, the account email, passed by `AppShell`) and the garden: the next provider adopts it, the window code reads its dependencies through `live` bindings that always point at the provider mounted now, and the turn, the unload warning and the unseen news (badge count, current notice, and the quiet flag below, kept in the same store entry) carry on, so a card that arrived while closed is not lost. A different user or no `ownerKey` adopts nothing; a different garden resets it as before. A full page reload still ends the work (hence the unload warning). The unsent draft in the message box is not kept across a language change.
- **Decline-by-close is not news.** When closing the window declines an open card, the answer that follows the decline raises no badge or notice; a new card in that turn, or any later turn, does.
- **What is told.** The provider subscribes to the controller when it is created and, only while the window is closed, turns changes into a notice with `noticeForChange` (`src/lib/assistant/background.ts`): `reply` (turn ended with an answer), `error` (turn ended with a problem), `confirm` (a card appeared). Stop and New chat are the user's own acts and say nothing. Each notice adds one to the badge on the chat button (`unseen`, shown as 9+ above nine); opening the window by any route clears badge and notice. The notice (`assistant-notice.tsx`) can be dismissed without opening; the badge stays until the window opens. New chat or a garden switch clears both.
- **Screen readers.** A `role="status"` `aria-live="polite"` region is always mounted and the sentence is inserted into it; the visible card sits outside it so the words are read once. Nothing takes focus.
- **Reload and close tab.** `beforeunload` is registered only while a turn is running (`busy`), including a turn waiting on a confirmation card. It is removed when the turn ends or is stopped.
- **A confirmation card and a closed window (AI-14 vs AI-21).** Two cases, deliberately different:
  1. The window is open with a card showing and the user closes it: the card is declined (AI-14), the model is told the user declined, and nothing is saved.
  2. The card appears while the window is already closed (a finished plan arriving in the background): it stays pending and nothing is saved. The user is told through the badge and the notice ("Nothing is saved until you confirm"); opening the window shows the card, and only Confirm saves. Closing again declines it as in case 1.
  `AssistantProvider.setOpen(false)` declines only on an open-to-closed change (`openRef`), so a repeated close request while closed cannot decline a waiting card. Both cases are tested in `assistant-background.dom.test.ts`.
- **Cost of waiting.** The turn stays alive behind the card with no timer of its own; the model call has finished by then, so nothing is billed while it waits. Reload, New chat or a garden switch drops it.

## Creating and completing tasks (AI-15, #341)

- **Server actions** (`src/actions/assistant-tasks.ts`) wrap the existing `createTask`, `completeTask` and `reopenTask`, so validation, recurrence and `revalidatePath` are the ones the forms use. Each runs `requireGardenAccess(gardenId, "editContent")` first, and the garden always comes from the app: a task id of another garden is `notFound` even when the user belongs to both.
- **`create_task`**: strict arguments `title`, `dueDate` (required, a real `yyyy-MM-dd`), `type` (default `other`), `notes`, and `bedId`/`plantId`/`objectId`. No repeat rule: it creates one task. A missing or impossible date is `invalidDate` and nothing is stored; a bed, plant or object of another garden is `notFound` (the follow-up #360 checks in `createTask` already cover this; the assistant path relies on them and has a test).
- **`complete_task`**: argument `taskId` from `get_garden_state`. The result has `alreadyDone` (nothing changed) and `next {id, dueDate}` for a repeating task, which the model names to the user. Both results carry `tasksPath` (`/tasks`, `/en/tasks`), added by the handler from the app locale, for the reply's link.
- **Dates**: the instructions tell the model to resolve "tomorrow" and the like from `today` in `get_garden_state` (Europe/Vilnius, `todayInAppZone`), never from its own date, and to ask when the user gave no date. The server only accepts real calendar dates.
- **Undo**: a handler may declare `undo { target, run }`. After a successful `complete_task` the step shows an Undo button (`ChatStep.undo`); ids stay inside the controller. Pressing it calls `undoCompleteTaskForAssistant`, which reopens the task and deletes the occurrence that completing it created, only when that occurrence is still an open task of the same series (otherwise `undoUnavailable`, nothing changes). The next message tells the model about the Undo once.
- **Refresh**: after a saved change or an undo the controller calls `onGardenChanged` (the provider's `refreshPage`, `router.refresh()`), on top of the actions' `revalidatePath`, so an open task list updates without a reload.

## Reviewing and saving a care plan (AI-20, #346)

Two tools: `preview_care_plan` (viewer, read) and `apply_care_plan` (editor, irreversible, `alwaysConfirm`, `ownReview`). Both take only a period and filters (`from`, `to`, `plantIds`, `taskTypes`, the same as `carePlanFiltersSchema`); neither has a field for task ids or a garden.

- **The card is the confirmation.** `ownReview: true` on the registry row means the generic confirmation card is not used and nothing asks twice. When the model calls `apply_care_plan`, `askBeforeChange` hands the call to `reviewCarePlan`: the app builds the plan itself (`suggestCarePlan`, the app's garden, the model's period) and shows it as `pending.review` (`care-plan-review.tsx`). It asks whatever the "Ask before every change" switch says. A request that mixes it with other actions is refused, so one button never approves two things.
- **Not bypassable.** The save handler (`apply_care_plan` in `handlers.ts`) reads only `ctx.approval`, set by `ConversationController.answerReview` right before the engine's question resolves, and read once per call. With no approval it returns `reviewRequired` and calls no server action, however the call came about; the model's arguments are never read. `answer(id, true)` (the generic Confirm) is ignored for a review card. The ticked ids come from the card and must all be on it.
- **Garden changed after the preview.** On Add the plan is built again. If `planVersion` differs, the card is replaced by the rebuilt plan (`rebuilt: true`, ticks kept for rows that still exist) and nothing is saved. The server check in `acceptCarePlan` (`planStale`) still covers the instant between the check and the save.
- **More than 100 tasks.** `saveSelection` splits the ticked ids into chunks of `MAX_ACCEPT_PER_CALL` (100). A save changes the plan version, so every chunk after the first first asks `suggestCarePlan` for the new version (a `planStale` between our own chunks is retried twice). A proposal that left the plan meanwhile is counted in `notSaved`, never dropped silently; a failure part-way keeps what was saved and reports the rest.
- **What the model reads.** Counts, the reason when empty (`noPlants` or `nothingToDo`), the first 40 rows (date, title, plant, type, a flag for a spraying notice) and a note. No proposal ids. After a save: counts and the task list path.
- **What the app draws itself.** A viewer's preview, or any empty plan, is shown as a read-only list under the reply (`PlanList`: no checkbox, no button) with the reason for an empty plan. After a save the reply carries `SavedPlanBlock`: the saved tasks, how many already existed or were not saved, and "Show in tasks". These come from tool results, not from the model's words.
- **Highlight.** The link stores the new task ids in sessionStorage (`new-task-highlight.ts`, taken within 30 seconds, and announced by a `window` event so an open list reacts at once); `TasksView` reads them once and rings those rows for 6 seconds. A ring and a tint fade through a colour transition that `motion-reduce` switches off.
- **Big plans and empty ones.** The list draws 50 rows and "Show more" adds 100 at a time (rows are memoised, so a tick re-renders only its row); the count and the save always cover every row. An empty plan has three reasons: no plant with rules (`noPlants`), a plant or task type filter that matches nothing (`filtered`), and nothing due in the period (`nothingToDo`). Dates carry the year when the plan spans years or is not in the garden's current year.
- **Server.** `acceptCarePlanReport` is `acceptCarePlan` plus the list of created tasks (`{ taskId, proposalId }`), so the reply can list them and the list can highlight them. `acceptCarePlan` keeps its original result. No schema change.
- **Copy.** `assistant.plan.*` in both catalogs. The button is one ICU plural (`one`, `few`, `other` in Lithuanian).

## How to add a tool

1. Write the server action (it must call `requireGardenAccess(gardenId, action)`) and the browser-side handler.
2. Register the handler with `engine.actions.register(...)` when the chat creates the engine, with the registry's `description`, `effect` and a JSON-Schema input (a bounded subset: see `checkSchema` in `public/agent/runtime/actions.js`).
3. In `tools.ts`, set `implemented: true` on the row. That is all: the manifest `agentTools`, the network toolbox entry, the agent's `tools` and the instruction text follow from the flag. A tool missing from any of those three places is silently dropped by the runtime, which is why they are generated together.
4. Add tests for the handler and for the role gate. `network.test.ts` fails if the network lists a tool that is not implemented or if the three places disagree.

Do not edit `public/agent/runtime/`, `agent/vendor/` or `agent/` for the app.

## Security verification (AI-25, #351)

What is checked automatically, the findings, and the owner-only real-provider steps: [security-verification.md](security-verification.md).
