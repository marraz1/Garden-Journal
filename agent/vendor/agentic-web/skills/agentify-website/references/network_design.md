# Designing the agent network

Read this before writing the `.hocon`. The goal is a network that answers from the
site's real data, does what the site can really do, and makes as few model calls as
possible. Every call costs money: the visitor pays with their own key, or the site pays
when it funds the default router (see "Paying for visitors' model calls" in
`bundle_and_hosting.md`).

## Start from the capability inventory, not from a template

List what the site has before naming any agent:

| Kind | Questions to answer | Example (pizza site) |
| --- | --- | --- |
| Data | What does the site know? Where is it defined? Which records belong to other people? | `menu` array in `script.js`: id, name, price, ingredients, dietary, allergens |
| State | What changes while a visitor uses the page? | cart (id → quantity), latest order |
| Operations | What can a visitor do? Which function or form does it? Can they undo it? | add/remove items (undo: yes), place order (undo: no) |
| Not supported | What would a visitor expect that the site does not do? | sizes, coupons, fees, tracking, real delivery |
| External | What belongs to another service? | delivery partner, payments |

Each operation becomes one site action. Each piece of data is reached through a read
action. Unsupported features go into the grounding rules so the agent says so plainly.
External services become an MCP URL, a partner site's network or a plain "not available
here" (see "External capabilities" below).

## How many agents

Start with **one front agent** that lists every `website_*` tool. Add another agent only
when it passes at least one of these tests:

1. **Separate knowledge.** It needs a large body of reference text (policies, a manual, a
   long catalog) that the front agent does not need for most turns.
2. **Separate system.** It calls a different MCP server.
3. **Separate workflow.** It runs a multi-step process with its own rules (for example a
   returns flow with eligibility checks), and mixing those rules into the front agent
   would make its instructions confusing.
4. **Separate permissions.** It owns the actions that cannot be undone, such as booking
   and cancelling. The agent that talks to the visitor then cannot run them by mistake,
   and the agent that can has short, focused instructions.

Splitting by business department ("menu", "ordering", "delivery") is not a reason on
its own. Each delegation adds at least one model call for the specialist, plus one more
for each tool the specialist uses. The specialist also cannot see the conversation: only
the top front agent gets the chat history (`runtime/runner.js`, `runAgentManual`), so a
specialist sees only the `request` text it is sent. Most small sites need one or two agents.

### Splitting off the actions that cannot be undone

The guesthouse and tour examples do this. On the guesthouse, the front agent keeps the
reads, the booking form and the partner calls, and `tidewhistle_bookings` alone can book
or cancel. On the tour site, `tours_basket` changes and reserves the basket, and
`tours_reservations` cancels.

What it cost on the guesthouse, with `alibaba/qwen3.8-flash`, averaged over three runs
of each question:

| Turn | One agent | Front agent + bookings agent |
| --- | --- | --- |
| Book, with every detail in one message | 21 s, 26k prompt tokens | 35 s, 30k |
| Book, after asking about the room in an earlier message | 29 s, 28k | 39 s, 30k |
| Cancel | 14 s, 14k | 18 s, 17k |
| Questions that only read | | about the same time, with about 10% fewer tokens |

Every booking and cancellation was right both ways, including the booking whose details
came over two messages. The tour site showed the same pattern: adding a trip to the
basket took 30 s instead of 18 s, cancelling 11 s instead of 8 s, and reads took the
same time. If speed matters more than keeping the actions apart, keep one agent.

To split well:

- Give the specialist the actions that cannot be undone and the reads they need. Keep a
  read the visitor often asks for on its own, such as what cancelling would cost, on the
  front agent too.
- Tell the front agent to ask the visitor for anything missing, then hand over at once,
  with every detail in one request. A front agent that reads first makes the specialist
  read the same things again.
- Tell the specialist that it cannot see the chat or ask the visitor, and that when a
  detail is missing it changes nothing and says what is missing.
- Put the rules for reading tool results in their own replacement string, so every agent
  gets them.
- Keep an action that the bridge shares only with partner sites, such as the tour site's
  `book_departure`, on the front agent, so a partner's call takes no extra hop. When a
  partner calls, the front agent still lists the specialists, but they get only the
  shared actions they list, never the page's own. Tell the front agent to answer a
  partner with the shared action, not with the specialists. Do not say the specialists
  "work only on this site's own page": a front agent once read that as a reason to send
  the visitor to the page instead of asking the specialist.

### Each agent's website actions

An agent gets only the website actions its own `tools` list names (`runtime/runner.js`,
`buildToolTable`). The site's toolbox has one tool per action in `actions.agentTools`,
called `website_<action>`. List it by name in the `tools` of each agent that calls it,
as an agent lists a neuro-san toolbox tool:

```hocon
{ "name": "booking_agent", "tools": ["website_place_booking", "website_cancel_booking"], ... }
```

- The build adds the toolbox agent for each name, such as
  `{"name": "website_place_booking", "toolbox": "website_place_booking"}`, to the network
  file, as neuro-san does when it loads a network. Do not define them yourself. The
  model sees the action's own description and schema from `site-actions.js`.
- In a one-agent network, the front agent lists every website action.
- An agent's instructions may name only the website actions it lists. Any agent may list
  none, the front agent too. If the front agent calls partners, it must list the read
  action that `partner_rules` names.
- Some agent must list each action in `actions.agentTools`. Otherwise no agent can call
  it.
- When another site calls this network, its agents get only the actions
  `bridge/bridge-actions.js` shares, and only the ones each agent lists.
- `build_network.mjs --manifest` checks all of this.
- A network file built before these toolbox agents has none. The runtime then gives each
  of its agents every action it may call, as older runtimes did. Build again to choose
  per agent.
- A site whose copy of `runtime/` is older than toolbox agents cannot call this network:
  its runtime stops each agent that lists a shared action with "Duplicate website tool".
  Tell partner sites to copy the current `runtime/` before you publish a network built
  this way.

## Delegation without AAOSA

AAOSA (the `Determine` / `Fulfill` protocol from Neuro SAN's `aaosa.hocon`) tells the
front agent to ask every specialist whether it is relevant before asking it to act. In a
browser network that roughly doubles the model calls per turn. Use plain delegation:

- Give each agent a `function` with one required string parameter named `request`. The
  runner passes `request`, `input` or `input_string` to the called agent as plain text;
  any other name, such as `inquiry`, arrives as raw JSON (`runtime/runner.js`, `argsToText`).
- In the front agent's instructions, say which agent handles which job, and tell it to
  pass along details the visitor already gave, because the specialist cannot see the chat.
- Tell specialists that their answer goes to the front agent, not the visitor, and to
  return facts and missing details as short text.

Use AAOSA only when there are several specialists whose jobs overlap so much that the
front agent cannot tell from their descriptions which one to call.

## Grounding rules

- No `demo_mode`, and no instruction to "make up a realistic response". `build_network.mjs`
  fails the build when it finds either.
- Facts come from `website_*` tool results and from the conversation only. Do not copy
  catalog facts (prices, ingredients, "the Garden Veggie is gluten free") into
  instructions: they drift from the site's code. Let the agent read them.
- Facts that appear only in the page's HTML (sizes, fees, hours, policies) also go
  through the read action. See "Expose page-only facts" in `site_actions.md`.
- Do not paste the page state into every prompt. The agent calls the read action when it
  needs the state, which keeps prompts small and the data current.
- Report outcomes from receipts only: `succeeded` (check `result.ok`), `cancelled` (the
  visitor declined) or `unknown` (may have happened; never retry). A plain
  "Error from tool" message means nothing ran: the arguments failed the schema, or
  `site.js` found that the site would refuse.
- List what the site cannot do, so the agent says it plainly instead of improvising.

## Writing instructions

Shared text goes once into `commondefs.replacement_strings` and is used as a placeholder,
such as `{grounding_rules}`. The browser expands each placeholder once: a replacement
string must not contain another `{placeholder}`.

Keep each agent's expanded instructions under about 5,000 characters (`build_network.mjs`
warns above that). In the front agent, the template's `{grounding_rules}` without its
TODO line, `{cruse_rules}` and `{partner_rules}` already use about 3,550 of them, or
about 2,650 without `{partner_rules}`. Everything else shares the rest, about 1,450 or
2,350: the first sentence, the list of what the site cannot do, and the
"How to work" lines for specialists and partners. The runtime appends about 2,000 more:
CRUSE guidance (`runtime/cruse.js`, `agentPresentationContext`) and a note on `website_*` tools
(`runtime/runner.js`, `runAgent`). Do not repeat that guidance; the template's
`{cruse_rules}` adds the component shapes and two short rules.

Each model call also sends the description and input schema of every `website_*` tool
the agent lists.
`build_network.mjs` does not count them, but the site's test does: it fails when one model
call sends more than 16,000 characters of system prompt and tool definitions
(`CALL_BUDGET` in the template's test). In the agentic-web repository's
`examples/guesthouse_agentified`, one call sends about 6,000 characters of system prompt
and 9,200 of tool definitions. Keep each description to what the model needs to choose
and call the tool, and do not add an action whose job another action already does.

A good front agent's instructions have these parts, in this order:

1. One sentence: who it helps, on which site, with what. Name the kinds of things the site
   offers in plain words, such as "bike rentals, guided rides and repairs", with no
   prices, times or other details that change. When another agent site runs this
   network, it learns little more than this ("Site tools" in `linking.md`).
2. `{grounding_rules}`.
3. "How to work": one line per specialist (the job it owns) and per partner (what to ask
   it). The front agent's lines name no `website_*` tools.
4. `{partner_rules}`, only when the agent calls partner sites.
5. `{cruse_rules}`. Only the front agent needs these: only its presentation is shown.

Some rules on the site decide what to pass to an operation, such as who counts as a guest
or what goes in a notes field. Say in the operation's description to read them first, not
only when the visitor asks. If a separate read returns them, say in that read's
description to make it in the same reply as the state read, which costs no extra round
trip. The model writes every call in a reply before the first one runs, so the operation
goes in a later reply.

Some rules depend on what only the visitor tells the agent, such as a child's age against
a trip's minimum age, so the site's own check cannot apply them. Return the rule with each
result it affects, such as the trip's age limit with each departure. Say in the read's
description what the site does not check, and that the agent applies the rule before it
offers or adds a result.

Tool results last one turn: the next turn gets the visitor's messages and the agent's
answers, not the results (`runtime/engine.js`, `runTurn`). So a version or fee read in an
earlier turn is gone when the visitor says yes. Say in the irreversible action's
description to call that read again in the same turn, and pass the value from the new
result. The template's irreversible action already says this.

Name tools exactly as the model sees them: `website_<action name>`.
`build_network.mjs --manifest` checks that every `website_*` name in the instructions is
listed in `actions.agentTools` and in that agent's `tools`.

## When to call each tool

Put each tool's rules in its `description` in `site-actions.js`, not in the instructions:
when to call it, what to ask the visitor first, and which read to call first in the same
turn. The model reads each description with its tool. When another agent site runs this
network, its agents get only the actions its bridge shares, so they get only those
tools' rules. The template's
descriptions show the three kinds: a read says when to call it and to call it again in
each turn that needs it, a write says to call it only when the visitor asks, and an
irreversible action says what to ask for and what to read first.

Do not list the tools in the front agent's instructions. The model already gets each tool
with its description. When another agent site runs this network, the agents get only
the actions its bridge shares, and tool names in the instructions can lead the model to
call tools it does not have.

Partner lines stay in the instructions. The runtime writes each partner tool's
description itself (`runtime/runner.js`, `buildToolTable`), so the "How to work" line is
the only place to say what to ask a partner.

## External capabilities

- **A partner with only a normal website.** Do not add an agent or tool for it. List the
  service in the grounding rules as something the site cannot do. Put the partner's link
  and phone number in the page facts, so the agent can point visitors there. Read the
  link's `href`, because `textContent` leaves it out.
- **Another agent site.** If it publishes an agent network and the user wants the
  assistant to ask it, call it as a partner (`linking.md`): its full network URL in
  `tools`. Never add a link slot: it makes the chat ask the visitor for a URL. Otherwise
  treat it as a normal website.
- **An MCP server.** Use `{"url": "https://tools.example/mcp", "tools": ["search"]}` in
  `tools`. In a static bundle the browser calls it directly, so it must allow CORS. List
  the MCP server's origin in `allowed_peers`: with the closed policy, the runtime refuses
  every other origin this network asks for.
- **Python or toolbox tools** (`web_fetch`, `class`, `toolbox`) do not run in a static
  bundle, except the site's own `website_*` actions. The build fails on them.

## Sample queries

Put four to six in `metadata.sample_queries`, and copy them to the manifest.
`build_network.mjs --manifest` fails when the two lists differ. Write them from the
inventory: questions the data answers, a state change, an operation that ends in
confirmation, and one request the site cannot do, to show the agent declining honestly.
Never list features the site does not have. A query for a partner site asks only what
the partner can answer from here, such as "Is there a good place to eat nearby?", not
free tables or prices ("Site tools" in `linking.md`). For example, a network generated
for a pizza site with no coupons or order tracking asked to "apply code FAMILY20" and
about "order #48219". Both are this mistake.

Make each query work on its own, as the first message in a new chat, because anyone may
try any one first. Do not refer back to another query, as "Book that" does. If a query
needs a record the visitor already holds, such as a booking code, name a demo record the
site documents, such as a test code in its README. If answers depend on today's date,
give dates relative to today, such as "in three weeks", and check those dates against
the site's data.

## Worked example: the pizza site

The inventory above gives four operations and no separate knowledge or systems, so the
network is a single agent, `little_oven_assistant`, with four actions:

| Action | Effect | Behavior |
| --- | --- | --- |
| `get_restaurant_state` | read | Menu, page facts (size, fees, kitchen note), cart with `version`, latest order |
| `add_to_cart` | write | Adds a quantity of one menu item; keeps the rest of the cart |
| `set_cart_quantities` | write | Sets exact quantities for listed items; 0 removes; checks every line before changing any |
| `place_demo_order` | irreversible | Places the demo order for the current cart with name, pickup or delivery, address and time; refuses a stale `expectedVersion` |

The agent handles menu questions, cart changes, checkout and the latest order's status.
With one agent, a turn such as "add two Margherita pizzas" takes two model calls: the
tool call, then the answer.
