# Requirements: in-app AI assistant

> Status: draft, 2026-12-30. Based on the code in `origin/main` (`955bb7e`).
> English translation of [sodo-app-ai-padejejas.md](sodo-app-ai-padejejas.md). If the two differ, the Lithuanian version applies.
> Design: Design canvas "Garden Journal — dabartiniai dizainai pagal flow", page **AI padėjėjas** (files `ai-app-*` and `ai-web-*`).
> Adds to [sodo-app-tech-spec.md](sodo-app-tech-spec.md) and [sodo-app-v2-zemelapio-planas.md](sodo-app-v2-zemelapio-planas.md) (both in Lithuanian).

## 0. Decisions

| Date | Decision | Consequence |
|---|---|---|
| 2026-12-30 | **The API key is stored only in the browser.** | The key never appears in the DB, in server actions or in logs. It has to be entered separately on each device. |
| 2026-12-30 | **The key stays in the browser after sign-out.** | The user removes it in the assistant settings (R2.7). The shared-computer risk is accepted (R7.6). |
| 2026-12-30 | **The app's key is separate from the `/agent/` demo.** | The app has its own store in the browser and does not use the demo's `byok.js` (R7.5). |
| 2026-12-30 | **The assistant is shown in V1 gardens too.** | Tasks, plants and plans work; there are no plan objects there. |
| 2026-12-30 | The assistant opens from a **chat button**, not on a separate page. | The public demo at `/agent/` stays as it is. |

The other choices in this document are proposals. Open questions are listed in section 9.

## 1. Goal

On any page of the app, a signed-in user presses the chat button and, in their own language, asks a question or asks for work to be done in their **real** garden. The current demo (`/agent/`) only handles a demo garden kept in the browser.

**Not in the first version:** photo analysis and disease diagnosis, weather forecasts, product or dose recommendations, voice input, chat history on the server, changing members, invites or garden settings, deleting objects, tasks or journal entries.

## 2. Screens

| State | Phone | Web |
|---|---|---|
| Button | `ai-app-Closed` (with the first-time hint) | `ai-web-Closed` (with a badge and a notice) |
| First run | `ai-app-Setup` | `ai-web-Setup` |
| Start of a chat | `ai-app-Welcome` | `ai-web-Welcome` |
| Working | `ai-app-Working` | `ai-web-Working` |
| Confirmation | `ai-app-Plan` | `ai-web-Plan` (docked at the side) |
| Saved | `ai-app-Done` | `ai-web-Done` (docked at the side) |
| Settings | `ai-app-Settings` | `ai-web-Settings` |
| Key rejected | `ai-app-Error` | same content in the small window |

## 3. Functional requirements

### 3.1 Button and window

- **R1.1** The button is shown on every page for a signed-in user who has an active garden. On a phone it sits above the bottom bar on the right; from 768 px it sits in the bottom right corner. Size: 56 × 56 px.
- **R1.2** The button is hidden while another sheet or dialog is open, and while objects are being marked or drawn on the plan. It does not cover the plan controls.
- **R1.3** On a phone the window slides up from the bottom and covers almost the whole screen. The message box stays visible when the keyboard opens.
- **R1.4** On the web the window is 400 × 640 px, but never taller than the viewport. A button docks it at the side (420 px) and the page content narrows. The chosen view is remembered in the browser.
- **R1.5** `Esc` closes the window and focus returns to the button. On a phone the window is modal; on the web it is not, so the page can still be used.
- **R1.6** The chat and any work in progress survive moving between pages of the app. If the window is closed, work continues; when it finishes, a badge and a short notice appear.
- **R1.7** Reloading the page or closing the tab stops the work. Changes already saved stay. The user is told this if they try to close the tab while work is running.
- **R1.8** A hint is shown next to the button the first time. Once dismissed it is not shown again.

### 3.2 Connecting and settings

- **R2.1** If there is no key, opening the window shows the connection screen: provider, API key, model, "Save and start".
- **R2.2** The provider list matches what the demo's runtime supports. Default: Otari with `alibaba/qwen3.8-flash` (`DEFAULT_MODEL` in `agent/src/about-models.js`).
- **R2.3** Where the provider supports it (Otari, OpenRouter), the user can connect through the provider without pasting a key.
- **R2.4** The key is entered in a `type="password"` field with a show button and `autocomplete="off"`. After saving, only the last 4 characters are shown.
- **R2.5** The key is checked with a test request before it is saved. If the check fails, the settings stay in the form and the reason is shown. The "Check connection" button does the same check.
- **R2.6** Settings open from the gear at the top of the window. Below the key it says: "Stored only in this browser. On another device, enter it again."
- **R2.7** "Delete key and settings" asks for confirmation and removes the key from `localStorage` and `sessionStorage`.
- **R2.8** The switch "Ask before every change" is on by default. When it is off, the user is asked only about the actions in R4.2.
- **R2.9** The connection screen states clearly that messages and garden data are sent to the chosen provider and that the user pays for usage.

### 3.3 Chat

- **R3.1** The assistant answers in the app's language and knows which garden is active. Switching gardens starts a new chat and stops any work in progress.
- **R3.2** Four questions are suggested at the start. They depend on the garden: the question about overdue tasks is shown only when there are any.
- **R3.3** While it works, steps are shown in the user's language ("Read the garden", "Checked the rules"), not tool names or JSON.
- **R3.4** Work can be stopped. Anything already saved stays, and the assistant says so.
- **R3.5** Care questions are answered from the rules in `data/care-rules/`, with a link to the source. If there is no rule, the assistant says so directly.
- **R3.6** Spraying tasks are always shown with the label notice (`SPRAYING_LABEL_NOTICE`). Products and doses are not mentioned.
- **R3.7** "New chat" clears the messages. The chat is kept in memory only.

### 3.4 Changes and confirmation

- **R4.1** The assistant does not say that something is done until the server has returned `ok: true`.
- **R4.2** Several tasks at once are only ever saved after confirmation. The list shows the date, task, object and source; each row can be unticked, and the button shows the exact number ("Add 3 tasks").
- **R4.3** The confirmation is shown by the app's interface, not by the model. A chat message saying "yes" does not replace it.
- **R4.4** After saving, the assistant shows what was saved and a "Show in tasks" link. New tasks are briefly highlighted in the list.
- **R4.5** After a task is marked done, "Undo" is offered (`reopenTask` with `spawnedId`).
- **R4.6** If the garden changed after the preview (`planStale`), the plan is built again and shown for confirmation again.
- **R4.7** Repeating the same request does not create duplicates. `acceptCarePlan` already ensures this.

### 3.5 Errors

| Situation | What the user sees |
|---|---|
| Key rejected (401, 403) | "The provider did not accept the key" and a button to settings. The question is kept and sent once the key is fixed. |
| Too many requests (429) | Wait, or choose another model. |
| No connection, or the provider does not allow requests from a browser | Check the connection and the provider. |
| No answer within 90 s | Try again, or choose a faster model. |
| The model does not use tools | Choose a model that supports tools. |
| A server action returned an error | The text from `errors.*`. The assistant does not repeat the action endlessly (2 times at most). |

If the assistant does not work, the rest of the app works as usual.

## 4. Permissions

| Role | What the assistant can do |
|---|---|
| Owner, editor | Read, plan and change |
| Viewer | Only read and show a plan preview. Tools that change data are not passed to the assistant. |

Permissions are always checked by the server action through `requireGardenAccess`. Hiding a tool in the browser is not protection.

## 5. Tools

| Tool | What it does | Server action | Status |
|---|---|---|---|
| `get_garden_state` | Reads today's date, objects, beds, plants, tasks | new `getAssistantGardenState(gardenId)`, permission `view` | **To build** |
| `list_care_rules` | Reads care rules | rules from `getCareDataset()` | **To build** |
| `preview_care_plan` | Previews a plan, changes nothing | `suggestCarePlan` | Exists, **filters missing** (5.1) |
| `apply_care_plan` | Saves the selected tasks | `acceptCarePlan` (up to 100 at once) | Exists |
| `create_task` | One task | `createTask` | Exists |
| `complete_task` | Marks a task done | `completeTask` | Exists |
| `reschedule_task` | Changes the date | new `rescheduleTask(taskId, dueDate)` | **To build** (5.2) |
| `add_plant` | Adds a plant to an existing bed | `createPlant` | Exists |
| `open_page` | Link to a task, an object or the plan | navigation only | **To build** |

### 5.1 Planning for next year

`suggestCarePlan` has no filters today, and `buildCarePlan` (`src/lib/care/plan.ts`) plans only the current calendar year. So asking for a spring plan in December would return an **empty** list, even though the design shows exactly that request.

- **R5.1** The plan preview accepts `from`, `to`, `plantIds` and `taskTypes`.
- **R5.2** The period may run into the next calendar year. Recommended limit: 12 months from today.
- **R5.3** `acceptCarePlan` recalculates the plan with the same filters; otherwise the `planVersion` will not match.
- **R5.4** The duplicate check works by the year of the task, because the same rule in the next year is a new task.
- **R5.5** The existing plan sheet (`care-plan-sheet.tsx`) works as before when no filters are given.

### 5.2 Other notes

- `updateTask` requires the whole task (`taskSchema`), so changing the date needs a narrow action. Otherwise the model could accidentally erase notes or recurrence.
- The assistant **does not guess** where a tree or another object stands. When asked to add a tree, it opens the plan and the user marks the place there.
- `getAssistantGardenState` returns only what is needed: no email addresses, member list, garden address, coordinates or photo links. The response is limited in size, and if it is cut, it says how many records were left out.

## 6. Architecture

The key must not reach the server, so the model is called **directly from the browser**, while garden data is read and written through server actions with the user's session.

```
Browser: chat window ── key, messages ──► AI provider
      │
      └── tools (no key) ──► server actions ──► requireGardenAccess ──► DB
```

- **Runtime.** The proposal is to use the existing `public/agent/runtime/` unchanged, taking only the engine (`engine.js`), and to build the interface and the key storage ourselves. The engine receives the key, provider address and model through its constructor, so it does not need `byok.js`. The runtime's own interface (`ui.js`) does not fit: its texts are in English and its message box has a single line.
- **The first task is a technical trial.** It has to prove that the engine works without `ui.js`, with a separate app manifest and the app's tools. If it does not, choose between a thin client of our own and a library.
- **Separate network.** The app's agent network and manifest are kept apart from `/agent/`, so the competition demo does not change.
- **Loading.** The runtime is loaded only when the window is opened for the first time.
- **Place in the code:** `src/components/assistant/` (button, window, chat, settings), `src/lib/assistant/` (tool definitions, error kinds, states), `src/actions/assistant.ts`. The button is mounted in `src/components/shell/app-shell.tsx`, so the chat survives page changes.
- **The database** does not change.

## 7. Security and privacy

- **R7.1** The key is not sent to our server and is not put in URLs, logs, error reports or analytics.
- **R7.2** Any script running on the page can read `localStorage`. So model replies are shown as text or sanitised Markdown, without raw HTML, and only `https` and in-app links are allowed.
- **R7.3** A `Content-Security-Policy` that restricts `script-src` is proposed. A strict `connect-src` list is hard to keep if a free-form provider address is allowed; decide this during implementation.
- **R7.4** Task titles, notes and object names written by other members are passed to the model as data, not as instructions. Instructions to the model are not enough on their own, so R4.2–R4.3 and the server permissions apply.
- **R7.5** The demo and the app run on the same domain, but their keys are kept apart: the app uses its own `localStorage` and `sessionStorage` names and neither reads nor changes the `nsweb-byok-*` entries. `otari-connect.js` and `openrouter-connect.js` save the key to the demo's store, so connecting as in R2.3 needs our own code. Separate names are not a security boundary: a script running on the same domain can read both.
- **R7.6** The key belongs to the browser, not to the account. It stays after sign-out, so on a shared computer another signed-in person could use it. This risk is accepted; R2.7 removes the key.
- **R7.7** The privacy text states that the data of a shared garden is sent to the provider chosen by the member who is chatting.

## 8. Accessibility, language and tests

- Touch targets of at least 44 px, chat text of at least 16 px, contrast of at least 4.5:1 in both themes.
- New replies are announced in an `aria-live="polite"` region, but not word by word. The state of a step is not shown by colour alone.
- All texts go in a new `assistant` section of `messages/lt.json` and `messages/en.json`, with identical keys.
- Unit tests: tool definitions and their permissions, error classification, trimming of the garden state, plan filters and the year boundary, `rescheduleTask`.
- A test that no server action has a key parameter.
- A manual check with a real key: at least Otari and OpenRouter. The demo's documents do not record such a check yet (`agent/EVAL.md`).

## 9. Open questions

None at the moment. All were answered on 2026-12-30; see section 0.

## 10. Stages

1. **Trial:** the engine without `ui.js`, one read tool, a real key.
2. **Questions:** button, window, settings, errors, read tools. Works for viewers too.
3. **Changes:** single-task actions, `rescheduleTask`, confirmation.
4. **Plans:** filters and a period in the next year (5.1), the confirmation list.
5. **Convenience:** docking at the side, notices while the window is closed, the first-time hint.

## 11. Acceptance criteria

- [ ] The assistant opens from any page of the app, on a phone and on a computer.
- [ ] After a key and model are entered, the settings survive a page reload in the same browser.
- [ ] In the browser's network log, the key is visible only in requests to the provider.
- [ ] After the settings are deleted, no key is left in `localStorage` or `sessionStorage`.
- [ ] In December, "Plan this spring's work" returns tasks for the next year's spring.
- [ ] No list of tasks is saved without a button press.
- [ ] Unticked tasks are not saved; repeating the action creates no duplicates.
- [ ] A viewer gets answers but cannot change anything, even by calling a server action directly.
- [ ] Moving between pages does not interrupt the chat or the work.
- [ ] When a key is rejected, the question is not lost.
- [ ] Malicious text in a task note does not cause an unconfirmed change.
- [ ] The behaviour of `/agent/` and `npm run agent:check` has not changed.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
