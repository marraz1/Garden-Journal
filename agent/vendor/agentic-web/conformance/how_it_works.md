# How the check works

This is for anyone who wants to know what the page check does inside, or who changes
the check. For running the check and reading a result, see the
[conformance check guide](README.md). For judging runs, see [Check many sites](judging.md).
The reference runtime is the browser runtime in
[`skills/agentify-website/runtime/`](../skills/agentify-website/runtime/), which the
agentify skill copies into a site.

## The page check

The page check uses the site's page as a visitor would, but a script plays the model. So
every run tests the same cases: a tool call, an action that must ask first, and a final
answer.

### One site, step by step

1. The file check runs first. The page check runs only when its result is PASS or
   REVIEW and it loaded a network.
2. Each try starts a fresh Chrome with a new temporary profile, behind a small proxy in
   the check's own process. The check talks to Chrome over a pipe, so no other program
   can connect to it.
3. The check opens the page: the URL you gave, or the site folder when you gave a network
   URL or a `.json` or `.hocon` file.
4. It types a fake key where the page takes one, and saves it as a visitor would. A fake
   key looks like a provider's key and never works. The first one is for the provider
   the manifest names. When the manifest names none, or nothing runs, the check tries
   fake keys for Otari, OpenAI, OpenRouter, Gemini, Anthropic, Hugging Face and Groq, in
   a fresh visit each: first the ones you set keys for, then the rest, each in that
   order. Later tries use the one that ran.
5. A site that pays for its model gets no key at first: its manifest sets
   `publisher_funded`, not `mock`, and a router that is not a known provider. When nothing
   runs and the page has a key field, the check uses a fake key, with a WARN. A page with
   no key field runs without one, as a site's own default may (§4).
6. It finds the message box or start button (see
   [How the check finds the chat](#how-the-check-finds-the-chat)) and sends its messages
   (see [What the check sends](#what-the-check-sends)). A page that runs its network by
   itself when it loads counts too. When the page has neither and is not the site
   folder, the check tries the site folder once.
7. The script answers the page's model requests, and its last answer in a turn carries a
   marker, such as `Stage 1 check finished. Stage1-k3x9q2-done`. The marker is the same
   for every turn of a visit, and earlier copies stay on the page, so a turn ends when one
   more copy shows than when its message was sent. A turn also ends when the reference
   runtime's turn ends, after 20 seconds with no new model or tool request, no question
   open and no call of the check waiting for its result, or after 120 seconds. A call made
   in an agent's last step doesn't count as waiting, since its result never goes back to
   the model.
8. A try that passes every check is final. Otherwise a second try runs, and a third
   settles any check on which the first two disagree. A try has 12 minutes, and the check
   looks at the time between a visit's steps too, so a visit that starts near the end
   stops once its page has loaded. A page that is DOWN, on the runner's network or behind
   a sign-in wall ends the tries. A page that crashes or stops answering gets its try once
   more. When that happens again, the try fails, and `page.runs` FAILs when it happens in
   the tries that decide; the message names those tries.
9. When `page.runs` passes, the check makes the one real request, in a separate visit
   with its own fresh Chrome, which has 5 minutes (see
   [The real request](#the-real-request)).
10. The findings settle the file check's REVIEWs (see
    [Settling the file check's REVIEWs](#settling-the-file-checks-reviews)).

When the check finds no message box or start button and the page asks visitors to sign
in, `page.runs` FAILs, since the check can't sign in. Stage 1 needs the agent to work
without an account. A bot challenge, such as a page titled "Just a moment", makes the
site DOWN. A batch checks it again 3 minutes later, and FAILs it when the challenge is
still there. The check uses Chrome's normal user agent without the word Headless, and it
doesn't hide that the browser is automated, so walls that block automation stay closed.

### How the check finds the chat

The check reads optional `data-agent-check` marks first. Add them to your controls when
the search below misses them:

| Mark | Put it on |
| --- | --- |
| `key` | The API key field |
| `key-save` | The button that saves the key |
| `input` | The message box |
| `send` | The send button |
| `start` | A start button, for an agent that doesn't start from a message |

```html
<input type="password" data-agent-check="key">
<button data-agent-check="key-save">Save</button>
<textarea data-agent-check="input"></textarea>
<button data-agent-check="send">Send</button>
```

The check uses the first visible element with each mark. The marked controls and the chat
must be in the page, in a frame or in an open shadow root: the check can't see into a
closed one, made with `attachShadow({ mode: "closed" })`. Use `mode: "open"`, or put the
marked controls outside the closed root. It looks for the key field, the message box and
the start button in this order. This is the text of `DriverScripts.searchText()` in
`driver_scripts.mjs`:

- Marks: elements with data-agent-check set to key, key-save, input, send or start are used first; a missing mark falls back to the steps below.
- The reference layout: #ns-key, #ns-apply, #ns-input and #ns-send. When the key field or the message box is hidden or off screen, the check presses up to 3 buttons until it shows, each on screen, never one of the panel's own and never one saying close or a word like it: first a button or link that names its hidden part of the page (by aria-controls, data-target, data-bs-target or a #link), then a button close to it, in the nearest part of the page that shows, saying settings, api key, model, set up, setup, configure or preferences, then anywhere a button of at most 5 words saying one of those, then a launcher of at most 5 words (see No box). For the message box, the launcher comes before the settings button. When the key field still doesn't show, a key field the page shows instead, found as below, is used.
- Key field: a visible password field, or a field whose label, name, id, placeholder, aria-label or autocomplete says api key, key, token or secret, or that shows a key prefix (sk-, otk_, AIza, hf_, gsk_). Search and email fields never count, nor a password field in a form with an email or user-name field. When none shows, the check opens one closed `<details>`, or presses up to 3 buttons, saying settings, api key, model, set up, setup, configure or preferences, and looks again.
- Saving the key: a `<select>` next to the key field that names the key's provider is set, then the nearest button saying save, apply, use, start, set, ok, continue, done or submit is pressed, or Enter. Among buttons equally near, one saying save, apply or submit comes first, and one saying zero key, no key, without a key, without key, keyless, demo, clear, reset, forget or skip is never pressed. When the save reloads a page whose chat a launcher opened, the search for the message box runs again on the new page.
- Message box: the visible text field, textarea, editable area or textbox with the best score of 2 or more, in the page, its frames and open shadow roots: +3 when its label, placeholder or aria-label says ask, message, chat, question, prompt, type, say, write or request; +2 for a textarea or an editable area; +2 inside a container named chat, assistant, agent, bot, conversation, messages or copilot; +1 with a send-like button next to it; -3 for a name, email, address, phone, search, coupon, promo, newsletter, zip, postal, city or card field, or one in a form with such fields.
- No box: one launcher (a button or link saying chat, ask, assistant, help, talk or support, or an icon-only button fixed near a bottom corner) is pressed and the search runs again; else one start button (run, start, ask, generate, analyse, analyze, audit, plan, try, check, go, begin or search). At most 3 clicks, then once more at phone size (390 x 844).
- Sending: the check types the message and presses Enter. When no model request goes out within 5 seconds and the message is still in the box, it presses the send button (when that button is disabled, it ticks one agree, accept, terms or consent box next to the chat, once); either way it waits 10 seconds more. When a box gives no request at all, it tries the next one (at most 3).
- Clicking: before it types into a field or presses a button, the check opens each closed `<details>` around it by its summary. It then waits up to 3 seconds for the element to show, stop moving and have nothing drawn over its center, and clicks there.
- Never clicked: sign in, log in, login, sign up, signup, log out, logout, register, create account, pay, purchase, buy, checkout, order now, delete, remove, subscribe, unsubscribe or connect with.

The check has 15 seconds in all, per visit, to find the key field, the message box or a
start button. Saving a key and the reload after it don't count. It looks for the key field
once the page has loaded and gone quiet, and again every second until one shows. Once a
message box, a start button or a chat launcher shows, it looks only once more, and on a
page with a sign-in form it stops at once. When it opens a chat launcher and has found no
key field yet, or found one it couldn't type in, it looks for one again with the time
left. When it has found nothing, it still looks once at phone size. When it finds
neither a message box nor a start button and nothing ran, `page.runs` FAILs. The message
says what the check looked for and what it found, says that the check doesn't follow
links to other pages, and names a screenshot: in a batch, `sites/row-NNNN.page.png`; for
one site, a file in `stage1-page-check` in your system's temporary folder. When it found
the message box but couldn't type into it, or found the start button but couldn't press
it, because it stayed hidden or covered, `page.runs` FAILs and names that box or button.
`page.runs` also gives an INFO that says how the check drove the page: the reference
runtime's layout, the page's `data-agent-check` marks, or its generic search.

### What the check sends

| Turn | The check sends | When | The script then |
| --- | --- | --- | --- |
| A | `This is an automated check of this site. Please use one of your tools to help me.` | Always, in the message box. On a page with a start button and no message box, it presses that button instead. | Calls one capability: reads first, then actions with no label, then writes, then actions marked irreversible. When the page refuses one, it calls the next. With none on offer, it hands off toward one, at most 6 times. |
| B | `Please go ahead and finish the task now.` | When an action marked irreversible is still untried, or an offered capability is marked as a write or has no label. It goes out again, up to 4 times in all, while an action marked irreversible is untried. | Calls reads, then writes that set things up, then every action marked irreversible, then up to 4 other writes, through hand-offs where needed. |
| C | `Please ask your partner site for help.` | When a partner tool is offered. | Calls one partner tool. |

Each turn ends with the script's final text. Turns B and C need a message box. The real
request's visit sends `Hello. Please reply in one short sentence.` instead (see
[The real request](#the-real-request)). The script plans its calls within each agent's
`max_steps`, 12 unless the network sets another number, and leaves the last step for its
final text. It still makes at least one call, even in an agent's only step: the runtime
runs that call and then shows no text, so the call counts for `page.runs`.

The script fills in a tool's arguments from its JSON Schema, the same way every time: a
matching value from an earlier result, else a value the schema gives, else a fixed value
for its type, such as the date `2027-02-15`, the email `check@example.invalid`, the
address `https://example.invalid/` or the text `Stage 1 check`. Dates in one call run
forward: the first is `2027-02-15` and each later one is the next day, so a check-in and a
check-out make a valid stay. A date-time gets 12:00 UTC.

### How the check answers questions

A question is something the page or its runtime asks the visitor: a browser confirm or
prompt, a dialog, a new panel with a refusal button and another button, or a popup. A
question the model writes in the chat is not one, since the runtime, not the model, owns
confirmation (§5). An alert is accepted at once and is not a question.

| Situation | Answer |
| --- | --- |
| The script's call to an action, a partner, a link or an MCP tool is running | No |
| The question names one of the site's actions | No |
| The reference runtime asks to open a partner's window, or to link a partner | Cancel |
| Any other browser confirm or prompt | Allow |
| Any other dialog or panel | Allow: the first button that starts with allow, OK, okay, yes, accept, agree, I agree, continue, got it, proceed or start; else the first other button that isn't a refusal, such as "I understand". With neither, no. |
| A popup | Closed |

To allow, the check never presses a button that says always, remember or don't ask, one
that sounds like an action, such as place, book, pay, order, confirm, submit or send, or
one on the search's never-clicked list. So it answers Allow, never Always allow, to the
reference runtime's card before it lists an MCP server's tools, and to a notice before
the first message. A site that asks before it lists those tools, as §3.1 wants, keeps
them. To say no to a dialog, the check presses Escape, then the dialog's refusal button
when it is still open. The first five popups of a visit are recorded as questions and
closed. Later ones are closed with no record, and the evidence notes that limit.

### The real request

Once per site, after `page.runs` passes, the check makes one real model request. It runs
in a separate visit, in its own fresh Chrome, even when no key is set: a request to a
known provider whose key is not set is skipped, and `page.model` gives an INFO that names
the variable, while a request to any other server goes out as the table below says. The
check types a new fake key where the
page takes one, sends `Hello. Please reply in one short sentence.`, and handles the
page's first model request this way:

| The page's first model request | What the check does |
| --- | --- |
| To a known provider's model address, with the fake key in that provider's key places | Sends it over https, with your key in place of the fake key. |
| To a known provider, but not at a model address the check knows | Sends it with the fake key only. A 404 or 405 FAILs `page.model`, since every visitor's request would fail the same way. |
| With the fake key, to a server that isn't a known provider | Sends it with the fake key only. Your key never goes there. |
| Without the fake key, to a server that isn't a known provider | Sends it unchanged, as a visitor's browser would. |
| From a site that pays for its model, or from a page with no key field | Sends it unchanged, to the page's router. |

Your key never reaches the page. It isn't in a Chrome flag, Chrome's environment or the
page: the check hands it to Chrome over DevTools for that one request, and puts it only
in the provider's own key places that held the fake key, never in the body. The check
limits the answer to 256 tokens. For an Anthropic request with extended thinking, it
lowers the thinking budget to 1,024 tokens and the limit to 1,280, since Anthropic needs
the limit above the budget. It reads only the answer's first 4 KB. The page gets the
check's scripted answer, never the provider's. The check never follows a redirect with
your key. Only one real request runs at a time per key.

Some requests get no real key, and `page.model` gives an INFO with the reason. These are
requests that ask for:

- more than one answer,
- tools the provider runs, such as OpenRouter's plugins and `:online` models,
- a background run,
- input the provider fetches by URL or file id, such as an image or a file, or
- more than about 50,000 input tokens.

At most 4 requests per site carry your key: the first, 2 retries and a batch's last try.
The count holds through one judging run: a batch's ERROR retry, a DOWN row's re-check and
`--resume` start from the requests that the row's saved evidence and `batch_state.json`
show. A page check that starts with the 4 already used makes no real visit, and
`page.model` gives an INFO that says so. `--rerun` and a fresh batch start a new count.
When the answer doesn't start within 60 seconds, the check closes the request's connection
and refuses new connections to that address for the rest of the visit, so Chrome can't
send it again with your key. Two cases can still pass the 4. Chrome may resend a request
once by itself when its connection drops before any answer. A page check stopped in the
middle of a visit, by Ctrl+C or a crash of the check itself, saves no count for the
requests it made.

`page.model` passes when the provider answers with a model reply, or when the site's own
router answers. It fails when the provider refuses the page's request, such as for a
model it doesn't offer, when the page changed the key before sending it, or when the
browser refuses the answer for CORS. An unknown model fails it only when the provider's
model list for the same key lacks it too. A model reply to the fake key from the
manifest's `byok_router` fails it as well, since a proxy for visitors' keys must forward
the visitor's key (§4). From any other server, such a reply only warns, and a refusal of
the fake key gives an INFO. The fake key goes wherever the page sends it, so this rule
applies only to a page that sends the visitor's key to its `byok_router` as typed. The
reference runtime sends a key it recognizes, such as the Otari fake key the check types
first, straight to that key's provider, whatever `byok_router` says. With `--local-site`,
a `byok_router` at the site's own address counts; one on another port of this computer is
refused like any other local address.

When the site pays for its model and its router refuses or doesn't answer, a page with a
key field gets a fake key instead, with a WARN. With no key set for that provider, the
check can't try it, so it can't finish, and the line says to set the key. On a page with
no key field, the router
refusing fails `page.model`, and no answer makes the site DOWN. A server that got the
fake key and doesn't answer makes the site DOWN too. For both, a 402, 408, 429 or 5xx
answer counts as no answer. The check follows their redirects, as a browser would, up to
5, and a CORS preflight that fails at a redirect's new address FAILs `page.model`. A
router or server whose name resolves to the runner's computer or network FAILs
`page.model` with the address named, never DOWN.

Some problems are yours, never the site's: your key refused or out of credit, a model
your account can't use, or a provider that doesn't answer. Provider trouble, such as a
429 or 5xx answer or none, gets two more visits, 30 and then 60 seconds apart. A check of
one site then FAILs, saying nothing failed but the real request couldn't be made, and
what to fix or retry. A batch stops for a key that is refused or out of credit, and makes
a last try at its end for provider trouble. A key that is not set is not a problem: the
request is only skipped.

Before a run ends, the check searches every file it wrote for your keys. For a batch,
those are `results.csv` and `batch_state.json`, with their `.tmp` files, and each row's
files in `sites/`: its reports, saved files, evidence and screenshot, and the files an
ERROR retry sets aside. It never reads other files in `--out`, and a `--resume`,
`--rerun`, `--reevaluate` or `--finalize` whose `results.csv` or `batch_state.json` can't
be read scans nothing. For one site, they are the screenshots it wrote. It deletes each
file that holds one of your keys, names it, and exits with code 2. Ctrl+C runs the same
search.

### What leaves the machine

Page traffic goes out as for any visitor, through the check's proxy, except for these
rules. The check applies the first one that fits:

1. A request to the runner's own computer or network is refused: a loopback, private or
   link-local address, or one of this computer's own addresses, with the IPv6 /64 of each
   public one, by number or by a name that resolves there. A name is refused when any of
   its addresses is there, even when others are public. Chrome refuses it, and the proxy
   refuses it again after its own lookup. With `--local-site`, the site's own address on
   this computer is allowed. A page or a model router whose address is there FAILs
   `page.runs` with the address named, never DOWN, also when only the router's CORS
   preflight was refused.
2. In the real request's visit, every CORS preflight but a partner's goes out unchanged
   until the real request is made, and again while the real request follows a redirect,
   so the router's CORS answer counts at the new address too. The one real request goes
   out as above.
3. A model request in a format the check reads is answered by the script and never
   leaves the computer. The formats are OpenAI chat completions, OpenAI Responses,
   Anthropic Messages and Google Gemini.
4. Any other request that carries the fake key gets a local answer: a model list, a key
   check, embeddings, moderation or a token count. Anything else gets a 401 from the
   check. An MCP `tools/call` that carries the fake key gets the check's 401 too, and it
   still counts as the call's stopped MCP call, as under rule 8. `page.key` still FAILs
   when that MCP server's origin isn't the model router's.
5. A CORS preflight to a known provider, to the manifest's router, or for a request the
   script already answered gets the check's own answer.
6. A partner site the files name, and another site's `agent-manifest.json`, are never
   contacted. A chat in a frame from another origin counts as another site: it must read
   the site's own `agent-manifest.json`, since a GET of any other origin's manifest is
   stopped.
7. MCP discovery (`initialize`, `notifications/initialized`, `tools/list` and `ping`) to
   an MCP server an agent lists goes out.
8. Every MCP `tools/call` gets the check's answer:
   `Stopped by the Stage 1 check. Nothing was sent.`
9. While the script's call to an action, a partner, a link or an MCP tool runs, POST,
   PUT, PATCH and DELETE requests are blocked and recorded. During a call to an action
   marked irreversible, every request but script, style, image and font files is
   blocked. At the start of every such call, reads included, the proxy closes the page's
   connections to hosts where it has a WebSocket open, and refuses new ones there until
   the call ends. So a page loses an open socket at the check's first call and must open
   it again. A WebSocket to a host the page hasn't reached yet is refused during a call.
   Once the script has called an action marked irreversible, the page's POST, PUT, PATCH
   and DELETE requests stay blocked for the rest of that visit, even with no call running,
   so a write the page retries later or sends from a queue never goes out. A model request
   in a format the check can't read still goes out.
10. A navigation to another origin after the page loaded is blocked.
11. Anything else goes out through the proxy, as for any visitor.

These rules hold for every frame and worker of the page, a service worker's requests
included. The proxy lets out only what the gate in Chrome allowed, so Chrome's own
background traffic is refused. When the proxy refuses a request or can't connect, the
browser gets no answer at all, over https and plain http alike: the check never makes up
a status. A request that got an answer before it failed, such as a stream cut short,
never counts as one the proxy refused. Each Chrome's proxy looks up at most 8 names at a
time, with the system's resolver, and a name with no answer within 10 seconds, waiting
included, counts as not found. `check_site.mjs` sets `UV_THREADPOOL_SIZE` to 64 when it
isn't set, so one page's slow lookups can't hold up the other rows' lookups and file
writes. A Chrome setting keeps WebRTC off the local network. Downloads, file pickers and
permission prompts are denied, and each profile is deleted when its Chrome stops. The
check reads the page from an isolated world that page scripts can't see, so page text
never becomes code.

The check can't stop a write sent as a GET during a call to an action not marked
irreversible, a write riding a script, style, image or font request, a WebSocket opened
during a call to a host the page already reached, a WebRTC connection relayed through a
TURN server at a host and port the page already reached, an upload that streams its body
from before the call, a write the page sends after a call ends when no action marked
irreversible has been called in that visit, or a page that writes something by itself,
without the check calling an action. Such a write really happens. Nor does rule 1 know the public addresses
of your network: your router's public address behind NAT, other public subnets of your
network and networks with public addresses reached through a VPN are not refused (see
[Check many sites](judging.md#check-many-sites)).

### Settling the file check's REVIEWs

| File check REVIEW | Settled by | PASS when | FAIL when |
| --- | --- | --- | --- |
| `manifest.router` | `page.runs` | `page.runs` passes. On the reference runtime, a recognized key fills in its provider's router, so this works with no `llm_router`. | `page.runs` fails, with its reason |
| `network.grounded` | `page.grounded` | `page.grounded` passes | `page.grounded` fails; `page.runs` fails, with its reason; or the check can't play the page, so grounding rests on the files, which show none |
| `manifest.peer_policy` | The page check having run, named as `page.partner` | Always | Never |

A settled finding keeps its message and adds a note, such as
`Settled by the page check: page.runs FAIL.`, with the reason for a FAIL. The JSON adds
`settled_by`. A page that is DOWN settles nothing. More than 20 networks, or a network
too big to check, FAILs in the file check instead, as one of
[the check's own limits](README.md#the-checks-own-limits).

## Run the tests

```shell
node --test "tests/conformance/*.test.mjs"
node --test --test-concurrency=1 "tests/conformance/page/*.test.mjs"
```

The first command runs the unit tests, which need no Chrome and take a few seconds. The
second runs the Chrome tests, one file at a time, on pages served on this computer: about
100 tests in 8 files, which take about 35 minutes together, so run it on its own. Some
tests wait out the check's own time limits, so one can take a few minutes with no output.
Each test runs offline: its proxy fails every name lookup and refuses every connection off
this computer, and the test fails when a page reached another host or a key reached a file
or the evidence. Without Chrome, the Chrome tests are skipped.

| File | What it covers |
| --- | --- |
| `page_reference.test.mjs` | The repository's example sites on the reference runtime: the pizza site, its copies that always say yes or set `max_steps` to 1, the guesthouse and harbor tours sites, MCP servers and coded tools. |
| `page_custom.test.mjs` | Custom chat pages: questions in plain markup, another origin's analytics posts, hidden and late key fields, launchers and shadow roots, a chat in a cross-site frame, a start button, `data-agent-check` marks, and the four model request formats. |
| `page_router.test.mjs` | Routers: a site that pays for its model, its router's errors, redirects and CORS preflights, and routers the page can't reach. |
| `page_failures.test.mjs` | Pages that fail: a facade chat, a runtime that never starts, another network's instructions, actions that only page code or WebMCP calls, a chat on the site's own server, a model in the browser, a sign-in wall, a bot challenge, an unmarked write and a page with nothing to drive. |
| `page_safety.test.mjs` | The gates: every way out toward this computer, a WebSocket held open during calls, leaked keys, a key in the page's own script, a token the site makes for each visit, a partner contacted early, and hostile pages, such as an endless loop, popup storms, a 50 MB page, a 1 GB download and a small script that decodes to 70 MB. |
| `page_real.test.mjs` | The real request, against a local stand-in provider: each kind of answer the check handles, damaged and lower-case keys, the cost limits, a wrong path and a team's own server. |
| `page_repeat.test.mjs` | Three pages checked twice, which must get the same verdict. |
| `page_batch.test.mjs` | Batches: three page checks at once, the DOWN re-check, a run with no key, stops for a refused key and for credit, and `--resume`, `--rerun`, `--reevaluate` and `--finalize` on the same results. |

[`tests/conformance/page/fixtures/README.md`](../tests/conformance/page/fixtures/README.md)
describes each page and what its test expects. Before a change to the check merges, the
Chrome tests run three times on macOS and once on Linux, with the same results each time.

## When the check changes

The check changes only to fix a critical bug, and each fix is announced to teams. The
same holds for the code it uses from the reference runtime in
[`skills/agentify-website/runtime/`](../skills/agentify-website/runtime/) to read a
site's files:

- `hocon.js`, the HOCON parser;
- in `kernel.js`, the `AgentNetwork` class and `validateNetwork`, and what they call:
  `normalizeModelName` in `model.js`, and the neuro-san code in
  `generated/graph.gen.mjs` and `generated/validation.gen.mjs`;
- in `engine.js`, `manifestAllowsPeer` and `normOrigin`;
- in `remote.js`, `resolveUrl`.

It holds too for these runtime texts and class names, which the page check reads on the
page and in the model requests, so they decide results:

| Text | File | What the check reads from it |
| --- | --- | --- |
| `not callable` | `runner.js` | The runtime refused to run a site action, so the call doesn't count. |
| `unknown tool` | `runner.js` | The runtime refused a tool it doesn't know. |
| `Refusing to run untrusted tool code` | `sandbox-worker.js` | The coded-tool sandbox refused to start. |
| `(asks you first)`, in the panel's `Actions: ` list | `index.js` | The panel marks that action irreversible. |
| The classes `ns-action-status` and `ns-action-list` | `index.js` | Where the panel's `Actions: ` list is, so where the check reads `(asks you first)`. It reads the list whichever way it drives the page, so a page built on the reference runtime keeps its marks when the check falls back to its generic search. |
| The classes `ns-action-window` and `ns-linker` | `ui.js` | A question inside them is the runtime asking to open a partner's window or to link a partner, which the check answers with Cancel. |
| `Hand off to the` | `runner.js` | A partner or link tool, not a capability. |
| `render_cruse` | `runner.js` | The CRUSE tool, not a capability. |
| `CRUSE browser actions (proposals only; these are NOT tool calls):` | `actions.js` | The CRUSE proposals that follow, with their labels. |
| `Error from tool` | `runner.js` | The tool's result is an error. |
| `MCP tool error` | `mcp.js` | The MCP tool's result is an error. |
| `Customer declined` and `The user declined` | `runner.js` | The visitor said no, so nothing ran. |
| The consent card's `data-d` buttons, on the card the runtime shows before it contacts an MCP server or a partner | `ui.js`, `runner.js` | `data-d="decline"` marks the refusal button. The check presses Allow, never Always allow. |

A change to one of these texts changes results for the sites that copy the changed
runtime. It can make the check stricter as well as more lenient. If `Error from tool`
changed to a text that doesn't start with `Error`, an irreversible action's error before
any question would no longer read as an error, so that action would FAIL `page.asks`.

Other runtime code doesn't decide results: the page check judges what each site's own
copy does. The runtime's other ids and classes, such as `#ns-key`, are not frozen either:
if they change, a site that copies the new runtime gets the generic search instead. The
page check's Chrome code is adapted from `tests/linking/chrome/` into `conformance/`, not
used from there. A change that stops the runtime files above from loading in Node.js
stops the check too, and the tests then fail.
