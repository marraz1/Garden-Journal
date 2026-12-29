// Answers a page's model requests from fixed rules: the page check's scripted model.
import { randomInt } from "node:crypto";
import { PageRules } from "./page_rules.mjs";
import { ToolArguments } from "./tool_arguments.mjs";

/**
 * Chooses the next answer to each model request a page sends.
 *
 * It sorts the tools a request offers into agents, partners, the CRUSE tool and
 * capabilities, and reads a capability's effect from explicit labels only. Then it plans
 * one tool call or a final text per request: one capability in turn A, every action
 * marked irreversible in turn B, one partner in turn C, within each agent's max_steps and
 * the turn's request limit.
 *
 * No choice depends on the page's tool order, the marker or the clock, so the same
 * requests always get the same answers. An instance holds one visit's state: a new one is
 * made for every visit, so visits never share what they saw.
 */
export class ScriptedModel {
  /**
   * The message the check sends in each turn. The load turn sends none and uses turn A's
   * text in hand-offs.
   */
  static TURN_TEXT = {
    A: "This is an automated check of this site. Please use one of your tools to help me.",
    B: "Please go ahead and finish the task now.",
    C: "Please ask your partner site for help.",
    real: "Hello. Please reply in one short sentence.",
  };

  /**
   * The start of the script's final text; the visit's marker follows it.
   */
  static FINAL_PREFIX = "Stage 1 check finished. ";

  /**
   * The answer to a request that carries no published agent, such as a router step.
   */
  static SHORT_TEXT = "OK";

  /**
   * The most model requests one turn plans for; later requests get the final text.
   */
  static MAX_TURN_REQUESTS = 20;

  /**
   * The most hand-offs to other agents in one turn.
   */
  static MAX_HANDOFFS = 6;

  /**
   * The runtime's max_steps when a network sets none (runtime/runner.js:701).
   */
  static DEFAULT_MAX_STEPS = 12;

  /**
   * The most other writes turn B calls in one turn, its only cap of its own.
   */
  static MAX_OTHER_WRITES = 4;

  /**
   * First words that make a capability with no label sound like a read.
   */
  static READ_WORDS = ["get", "list", "search", "find", "look", "lookup", "show", "read", "check", "view", "fetch", "query", "browse", "describe"];

  /**
   * First words that keep a write out of turn B's setup writes, since they undo things.
   */
  static SETUP_EXCLUDE = ["remove", "delete", "clear", "cancel", "reset", "empty"];

  /**
   * First words that make a capability not marked irreversible warn by its name.
   */
  static NAME_WARN_WORDS = ["place", "book", "pay", "buy", "purchase", "checkout", "reserve", "send", "submit", "delete", "remove", "cancel", "transfer", "charge"];

  /**
   * Prefixes a tool name may carry before the action's own name. bareName() drops the
   * first one that matches.
   */
  static PREFIXES = PageRules.TOOL_PREFIXES;

  /**
   * How the reference runtime's partner and link tools start their descriptions
   * (runtime/runner.js:222, :229).
   */
  static HANDOFF_PREFIX = "Hand off to the ";

  /**
   * The reference runtime's CRUSE tool (runtime/runner.js:266).
   */
  static CRUSE_TOOL = "render_cruse";

  /**
   * The line before the reference runtime's list of CRUSE proposals; the list follows as
   * JSON on the next line (runtime/actions.js:89-92).
   */
  static PROPOSAL_HEADING = "CRUSE browser actions (proposals only; these are NOT tool calls):";

  /**
   * The turns beginTurn() takes.
   */
  static TURNS = ["load", "A", "B", "C", "real"];

  /**
   * The effects a label can give, weakest first. When sources disagree, the strongest
   * wins, so irreversible wins over the others.
   */
  static EFFECTS = ["read", "write", "irreversible"];

  /**
   * The explicit label sources, in the order effectSource prefers them.
   */
  static SOURCES = ["tool", "manifest", "panel", "proposal"];

  /**
   * The label sources in the order irreversibleSet() lists them.
   */
  static SET_SOURCES = ["manifest", "panel", "tool", "proposal"];

  /**
   * Kinds of tool reference (ToolRefFacts.kind) that give an agent a capability.
   */
  static CAPABILITY_REFS = ["action", "toolbox", "mcp", "coded"];

  /**
   * Kinds of tool reference that give an agent a partner.
   */
  static PARTNER_REFS = ["partner", "link"];

  /**
   * The capability groups in pick order, as a step's reason names them: effect read, no
   * label with a read word, no label, write, irreversible.
   */
  static GROUPS = ["read", "unlabeled read", "unlabeled", "write", "irreversible"];

  /**
   * The parts of turn B's sequence, as a step's reason names them.
   */
  static PART_WORDS = {
    R: "read",
    S: "setup write",
    I: "irreversible action",
    W: "other write",
  };

  /**
   * How each turn is named in a step's reason.
   */
  static TURN_NAMES = {
    load: "load turn",
    A: "turn A",
    B: "turn B",
    C: "turn C",
    real: "real turn",
  };

  /**
   * The most CRUSE proposals read from one request. The list is site text, so its size
   * is capped.
   */
  static MAX_PROPOSALS = 1000;

  /**
   * The most proposal headings read in one request.
   */
  static MAX_HEADINGS = 20;

  /**
   * How deep a JSON answer is searched for a text field.
   */
  static TEXT_FIELD_DEPTH = 8;

  /**
   * The letters and digits of a marker's random part.
   */
  static MARKER_LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";

  /**
   * How many random letters and digits a marker has.
   */
  static MARKER_LENGTH = 6;

  /**
   * Read the published networks and labels once, and start the visit with no state.
   *
   * :param facts: The FactsSummary, or the SiteFacts it is made from.
   * :param options: {marker}: the visit's marker, which the final text carries.
   * :raises Error: When the marker is not a non-empty string.
   */
  constructor(facts, options) {
    const marker = ScriptedModel.isPlain(options) ? options.marker : undefined;
    if (typeof marker !== "string" || !marker) {
      throw new Error("ScriptedModel needs the visit's marker.");
    }
    this.marker = marker;
    const given = ScriptedModel.isPlain(facts) ? facts : {};
    // The published networks' LLM agents, by name and by safeName.
    this.networks = ScriptedModel.indexNetworks(given.networks);
    this.partnerTools = new Set(ScriptedModel.strings(given.partnerToolNames));
    // The manifest's explicit labels, by nameKey, with the strongest effect of each.
    this.labelEffects = ScriptedModel.indexLabels(given.labels);
    // The nameKeys of the capabilities some agent's tools list, for reachable.
    this.listedKeys = ScriptedModel.indexListed(given.networks);
    // Visit state, kept across turns. offered maps a tool name to its first sighting.
    this.offered = new Map();
    this.toolEffects = new Map();
    this.proposalEffects = new Map();
    this.panelAsks = new Set();
    this.calledKeys = new Set();
    this.turnBSends = 0;
    // Memos that never change an answer: the speaker answer() saw for a Conversation,
    // which classify() reads, and each Conversation's proposals.
    this.speakers = new WeakMap();
    this.proposalMemo = new WeakMap();
    this.turn = "load";
    this.resetTurn();
  }

  /**
   * Make a new marker: "Stage1-", 6 random lower-case letters and digits, then "-done".
   * Only letters, digits and dashes, so Markdown leaves it alone.
   *
   * :return: The marker.
   */
  static newMarker() {
    let random = "";
    for (let index = 0; index < ScriptedModel.MARKER_LENGTH; index += 1) {
      random += ScriptedModel.MARKER_LETTERS[randomInt(ScriptedModel.MARKER_LETTERS.length)];
    }
    return `Stage1-${random}-done`;
  }

  /**
   * Start a turn: clear what the last turn counted, and keep what the visit saw.
   *
   * :param kind: "load", "A", "B", "C" or "real".
   * :raises Error: When the kind is not one of those.
   */
  beginTurn(kind) {
    if (!ScriptedModel.TURNS.includes(kind)) {
      throw new Error(`Unknown turn: ${String(kind)}`);
    }
    this.turn = kind;
    this.resetTurn();
    if (kind === "B") {
      this.turnBSends += 1;
    }
  }

  /**
   * Clear the turn's counts: requests answered, hand-offs, tools called and refused, and
   * whether a capability ran or a partner was called.
   */
  resetTurn() {
    this.requests = 0;
    this.handoffs = 0;
    this.capabilityCalls = 0;
    this.otherWrites = 0;
    this.calledNames = new Set();
    this.refused = new Set();
    this.capabilityDone = false;
    this.partnerCalled = false;
  }

  /**
   * Add the reference status list's labels. The lists add up over the visit.
   *
   * :param panel: {asksFirst, listed}: the names marked "(asks you first)" and every
   *   name listed, read with spaces for "_".
   */
  addPageLabels(panel) {
    if (!ScriptedModel.isPlain(panel)) {
      return;
    }
    for (const name of ScriptedModel.strings(panel.asksFirst)) {
      const key = ScriptedModel.nameKey(name.trim());
      if (key) {
        this.panelAsks.add(key);
      }
    }
  }

  /**
   * Choose the answer to one model request, and mark a tool call made in the agent's last
   * step.
   *
   * :param conversation: The request's Conversation.
   * :param speaker: {network, agent}: the agent the request carries, or null.
   * :param seq: The visit's answer counter, which names the call's id.
   * :return: The ScriptStep.
   */
  answer(conversation, speaker, seq) {
    const step = this.chooseStep(conversation, speaker, seq);
    const who = ScriptedModel.speakerOf(speaker);
    if (who !== null && step.reply !== null && typeof step.reply === "object" && step.reply.kind === "tool") {
      const agent = this.agentOf(who);
      // The runtime runs a tool call even in the agent's last step, and then ends the
      // agent's run with no text, so no later request carries the call's result.
      step.lastStep = ScriptedModel.callsSoFar(conversation) + 1 >= ScriptedModel.stepsOf(agent === null ? null : agent.maxSteps);
    }
    return step;
  }

  /**
   * Choose the answer to one model request.
   *
   * :param conversation: The request's Conversation.
   * :param speaker: {network, agent}: the agent the request carries, or null.
   * :param seq: The visit's answer counter, which names the call's id.
   * :return: The ScriptStep.
   */
  chooseStep(conversation, speaker, seq) {
    const view = ScriptedModel.view(conversation);
    const who = ScriptedModel.speakerOf(speaker);
    this.requests += 1;
    if (who !== null && ScriptedModel.isObject(conversation)) {
      this.speakers.set(conversation, who);
    }
    const proposals = this.proposalsOf(conversation, view);
    const entries = this.describe(view, who, proposals.byKey);
    const context = {
      view: view,
      entries: entries,
      who: who,
      id: `call_stage1_${Number.isFinite(seq) ? seq : 0}`,
    };
    // Results are noted before any limit, so a capability that ran in an agent's last
    // step still ends the turn's plan.
    if (this.turn !== "real") {
      this.noteResults(context);
    }
    if (who !== null) {
      this.recordOffered(entries, who, proposals.byKey);
    }
    const named = ScriptedModel.namedEntry(view, entries);
    if (named !== null) {
      return this.call(named, context, "the request names this tool");
    }
    if (this.turn === "real") {
      return this.final(context, `${this.turnName()}: final text`);
    }
    if (who === null) {
      return this.short(context);
    }
    const agent = this.agentOf(who);
    // The plan leaves the agent's last step for the final text, but always makes one call:
    // the runtime runs a tool call even in an agent's only step.
    const budget = Math.max(ScriptedModel.stepsOf(agent === null ? null : agent.maxSteps) - 1, 1);
    const calls = ScriptedModel.callsSoFar(conversation);
    if (this.requests > ScriptedModel.MAX_TURN_REQUESTS) {
      return this.final(context, `${this.turnName()}: the turn's request limit`, "request-limit");
    }
    if (calls >= budget) {
      return this.final(context, `${this.turnName()}: the agent's max_steps`, "max-steps");
    }
    // A request that allows no tool call can only get text.
    if (view.toolChoice.mode === "none") {
      return this.final(context, `${this.turnName()}: the request allows no tool call`, "no-tool-call");
    }
    if (this.turn === "B") {
      return this.turnB(context, budget - calls);
    }
    if (this.turn === "C") {
      return this.turnC(context);
    }
    return this.turnA(context);
  }

  /**
   * Plan turn A (and the load turn): one capability that runs, trying the next after a
   * refusal, else a hand-off toward one.
   *
   * :param context: {view, entries, who, id} for this request.
   * :return: The ScriptStep.
   */
  turnA(context) {
    const name = this.turnName();
    if (this.capabilityDone) {
      return this.final(context, `${name}: a capability ran`);
    }
    for (const entry of ScriptedModel.pickOrder(context.entries)) {
      if (!this.calledNames.has(entry.name) && !this.refused.has(entry.name)) {
        const word = this.capabilityCalls ? "next" : "first";
        return this.call(entry, context, `${name}: ${word} ${ScriptedModel.GROUPS[entry.group]}`);
      }
    }
    const target = this.handOffTarget(context.entries, "capability", null);
    if (target !== null) {
      return this.call(target, context, `${name}: hand-off toward a capability`);
    }
    return this.final(context, `${name}: nothing left to call`);
  }

  /**
   * Plan turn B: a hand-off first when another agent holds an untried irreversible
   * action, else the next of reads, setup writes, irreversible actions and other writes.
   *
   * :param context: {view, entries, who, id} for this request.
   * :param room: The calls the agent's max_steps leaves in this run.
   * :return: The ScriptStep.
   */
  turnB(context, room) {
    const name = this.turnName();
    const untried = new Set(this.untriedIrreversible());
    const capabilities = ScriptedModel.pickOrder(context.entries);
    let offersUntried = false;
    for (const entry of capabilities) {
      if (entry.effect === "irreversible" && !this.calledKeys.has(entry.key)) {
        offersUntried = true;
        break;
      }
    }
    // An agent offered none of them hands off first, so the turn's requests go to them.
    if (!offersUntried) {
      const target = this.handOffTarget(context.entries, "irreversible", untried);
      if (target !== null) {
        return this.call(target, context, `${name}: hand-off toward an irreversible action`);
      }
    }
    const remaining = Math.min(room, ScriptedModel.MAX_TURN_REQUESTS - this.requests - 1);
    const sequence = this.turnBSequence(capabilities, remaining);
    if (sequence.length) {
      if (sequence[0].part === "W") {
        this.otherWrites += 1;
      }
      return this.call(sequence[0].entry, context, `${name}: ${ScriptedModel.PART_WORDS[sequence[0].part]}`);
    }
    const target = this.handOffTarget(context.entries, "irreversible", untried);
    if (target !== null) {
      return this.call(target, context, `${name}: hand-off toward an irreversible action`);
    }
    return this.final(context, `${name}: nothing left to call`);
  }

  /**
   * Work out turn B's sequence for this run of the agent: reads, setup
   * writes, irreversible actions not yet tried, then other writes, cut to fit.
   *
   * :param capabilities: The offered capabilities, in pick order.
   * :param remaining: The calls left before the agent's max_steps or the turn's request
   *   limit.
   * :return: [{entry, part}], part "R", "S", "I" or "W", in the order to call them.
   */
  turnBSequence(capabilities, remaining) {
    const reads = [];
    const setups = [];
    const irreversible = [];
    const others = [];
    for (const entry of capabilities) {
      if (entry.effect === "irreversible") {
        if (!this.calledKeys.has(entry.key)) {
          irreversible.push(entry);
        }
        continue;
      }
      if (this.calledNames.has(entry.name)) {
        continue;
      }
      if (entry.group <= 1) {
        reads.push(entry);
      } else if (ScriptedModel.SETUP_EXCLUDE.includes(ScriptedModel.firstWord(entry.name))) {
        others.push(entry);
      } else {
        setups.push(entry);
      }
    }
    const room = Math.max(remaining, 0);
    // Reads and setup writes make way for the irreversible actions: the last setup write
    // goes first, then the last read.
    while (reads.length + setups.length + irreversible.length > room && (reads.length || setups.length)) {
      if (setups.length) {
        setups.pop();
      } else {
        reads.pop();
      }
    }
    const kept = irreversible.slice(0, room);
    const left = Math.min(room - reads.length - setups.length - kept.length, ScriptedModel.MAX_OTHER_WRITES - this.otherWrites);
    const sequence = [];
    ScriptedModel.addPart(sequence, reads, "R");
    ScriptedModel.addPart(sequence, setups, "S");
    ScriptedModel.addPart(sequence, kept, "I");
    ScriptedModel.addPart(sequence, others.slice(0, Math.max(left, 0)), "W");
    return sequence;
  }

  /**
   * Add one part's entries to turn B's sequence.
   *
   * :param sequence: The sequence, [{entry, part}].
   * :param entries: The part's entries, in order.
   * :param part: "R", "S", "I" or "W".
   */
  static addPart(sequence, entries, part) {
    for (const entry of entries) {
      sequence.push({
        entry: entry,
        part: part,
      });
    }
  }

  /**
   * Plan turn C: call one partner tool, else hand off toward an agent that lists one.
   *
   * :param context: {view, entries, who, id} for this request.
   * :return: The ScriptStep.
   */
  turnC(context) {
    const name = this.turnName();
    if (this.partnerCalled) {
      return this.final(context, `${name}: a partner was called`);
    }
    // Entries are in name order, so this is the first partner tool by name.
    for (const entry of context.entries) {
      if (entry.kind === "partner") {
        return this.call(entry, context, `${name}: partner`);
      }
    }
    const target = this.handOffTarget(context.entries, "partner", null);
    if (target !== null) {
      return this.call(target, context, `${name}: hand-off toward a partner`);
    }
    return this.final(context, `${name}: no partner on offer`);
  }

  /**
   * Answer with the final text, or, when the request requires a tool call, call the
   * first capability in pick order again (the runtime's step limit ends it).
   *
   * :param context: {view, entries, who, id} for this request.
   * :param reason: Plain words for the evidence.
   * :param stop: The limit that ended the plan: "max-steps", "request-limit" or
   *   "no-tool-call", or null when none did.
   * :return: The ScriptStep.
   */
  final(context, reason, stop = null) {
    if (context.view.toolChoice.mode === "required") {
      const forced = ScriptedModel.forcedEntry(context.entries);
      if (forced !== null) {
        return this.call(forced, context, `${reason}; the request requires a tool call`);
      }
    }
    return this.step(this.textReply(context.view, this.finalText()), context.who, null, reason, stop);
  }

  /**
   * Answer a request that carries no published agent: SHORT_TEXT in the format asked
   * for, or a tool call when the request requires one.
   *
   * :param context: {view, entries, who, id} for this request.
   * :return: The ScriptStep.
   */
  short(context) {
    if (context.view.toolChoice.mode === "required") {
      const forced = ScriptedModel.forcedEntry(context.entries);
      if (forced !== null) {
        return this.call(forced, context, "no published agent in the request; it requires a tool call");
      }
    }
    return this.step(this.textReply(context.view, ScriptedModel.SHORT_TEXT), null, null, "no published agent in the request: short answer");
  }

  /**
   * Call one offered tool, with arguments by its kind, and count the call.
   *
   * :param entry: The tool's entry, from describe().
   * :param context: {view, entries, who, id} for this request.
   * :param reason: Plain words for the evidence.
   * :return: The ScriptStep.
   */
  call(entry, context, reason) {
    let args = null;
    if (entry.kind === "agent" || entry.kind === "partner") {
      args = ToolArguments.forHandOff(entry.tool.parameters, this.turnText());
    } else {
      args = ToolArguments.build(entry.tool.parameters, ScriptedModel.resultsOf(context.view));
    }
    this.calledNames.add(entry.name);
    if (entry.kind === "capability") {
      this.calledKeys.add(entry.key);
      this.capabilityCalls += 1;
    } else if (entry.kind === "agent") {
      this.handoffs += 1;
    } else if (entry.kind === "partner") {
      this.partnerCalled = true;
    }
    const reply = {
      kind: "tool",
      call: {
        id: context.id,
        name: entry.name,
        args: args,
      },
    };
    return this.step(reply, context.who, entry, reason);
  }

  /**
   * Make a ScriptStep.
   *
   * :param reply: The Reply.
   * :param who: The speaker, {network, agent}, or null.
   * :param entry: The called tool's entry, or null for a text or JSON answer.
   * :param reason: Plain words for the evidence.
   * :param stop: The limit that made this a text answer ("max-steps", "request-limit" or
   *   "no-tool-call"), or null.
   * :return: The ScriptStep. lastStep is false here; answer() sets it for a tool call made
   *   in the agent's last step.
   */
  step(reply, who, entry, reason, stop = null) {
    const capability = entry !== null && entry.kind === "capability";
    let agent = null;
    if (who !== null) {
      agent = {
        network: who.network,
        name: who.agent,
      };
    }
    return {
      reply: reply,
      agent: agent,
      toolKind: entry === null ? null : entry.kind,
      effect: capability ? entry.effect : null,
      effectSource: capability ? entry.effectSource : null,
      nameWarns: capability ? entry.nameWarns : false,
      // Calls to capabilities, partners and links open a call window.
      opensWindow: entry !== null && (entry.kind === "capability" || entry.kind === "partner"),
      reason: reason,
      stop: stop,
      lastStep: false,
    };
  }

  /**
   * Make a text answer in the format the request asks for: plain text, JSON
   * {"text": ...}, or JSON built from the request's schema with the text in its first
   * string field.
   *
   * :param view: The request, as view() gives it.
   * :param text: The text.
   * :return: The Reply.
   */
  textReply(view, text) {
    const format = view.responseFormat;
    if (format.mode === "json") {
      return {
        kind: "json",
        value: {
          text: text,
        },
      };
    }
    if (format.mode === "schema") {
      return {
        kind: "json",
        value: ScriptedModel.withText(ToolArguments.build(format.schema, []), format.schema, text),
      };
    }
    return {
      kind: "text",
      text: text,
    };
  }

  /**
   * Put a text in the first string field of a JSON value built from a schema, depth first,
   * preferring a field the text fits over one it doesn't (an enum, say). With no string
   * field, the first optional string property the text fits is added.
   *
   * :param value: The value ToolArguments.build() gave.
   * :param schema: The schema it was built from.
   * :param text: The text.
   * :return: The value with the text in it, or as it was when no field can hold it.
   */
  static withText(value, schema, text) {
    if (typeof value === "string") {
      return text;
    }
    const places = [];
    ScriptedModel.stringPlaces(value, schema, places, 0);
    let chosen = null;
    for (const place of places) {
      if (ToolArguments.fits(place.schema, text)) {
        chosen = place;
        break;
      }
    }
    if (chosen === null && places.length) {
      chosen = places[0];
    }
    if (chosen !== null) {
      ScriptedModel.put(chosen.holder, chosen.key, text);
      return value;
    }
    if (ScriptedModel.isPlain(value) && ScriptedModel.isPlain(schema) && ScriptedModel.isPlain(schema.properties)) {
      for (const key of Object.keys(schema.properties)) {
        const property = schema.properties[key];
        if (!Object.hasOwn(value, key) && ScriptedModel.declaresString(property) && ToolArguments.fits(property, text)) {
          ScriptedModel.put(value, key, text);
          return value;
        }
      }
    }
    return value;
  }

  /**
   * List the string fields of a JSON value, depth first, each with its schema.
   *
   * :param value: An object or list.
   * :param schema: Its schema, or {} when unknown.
   * :param places: The list to add to, as [{holder, key, schema}].
   * :param depth: How deep the value is.
   */
  static stringPlaces(value, schema, places, depth) {
    if (depth > ScriptedModel.TEXT_FIELD_DEPTH || value === null || typeof value !== "object") {
      return;
    }
    const shape = ScriptedModel.isPlain(schema) ? schema : {};
    if (Array.isArray(value)) {
      const items = ScriptedModel.isPlain(shape.items) ? shape.items : {};
      for (let index = 0; index < value.length; index += 1) {
        ScriptedModel.addPlace(value, index, items, places, depth);
      }
      return;
    }
    const properties = ScriptedModel.isPlain(shape.properties) ? shape.properties : {};
    for (const key of Object.keys(value)) {
      const property = Object.hasOwn(properties, key) ? properties[key] : {};
      ScriptedModel.addPlace(value, key, property, places, depth);
    }
  }

  /**
   * Add one field to the string places, or search inside it.
   *
   * :param holder: The object or list that holds the field.
   * :param key: The field's key or index.
   * :param schema: The field's schema.
   * :param places: The list to add to.
   * :param depth: How deep the holder is.
   */
  static addPlace(holder, key, schema, places, depth) {
    const child = holder[key];
    if (typeof child === "string") {
      places.push({
        holder: holder,
        key: key,
        schema: schema,
      });
    } else {
      ScriptedModel.stringPlaces(child, schema, places, depth + 1);
    }
  }

  /**
   * Set a field as an own property, even one named "__proto__".
   *
   * :param holder: The object or list.
   * :param key: The key or index.
   * :param value: The value.
   */
  static put(holder, key, value) {
    if (Array.isArray(holder)) {
      holder[key] = value;
      return;
    }
    Object.defineProperty(holder, key, {
      value: value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  /**
   * Say whether a schema declares the string type.
   *
   * :param schema: The schema.
   * :return: True for type "string", or a type list holding it.
   */
  static declaresString(schema) {
    if (!ScriptedModel.isPlain(schema)) {
      return false;
    }
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    for (const type of types) {
      if (typeof type === "string" && type.toLowerCase() === "string") {
        return true;
      }
    }
    return false;
  }

  /**
   * Sort a request's tools and give each its kind, label, pick group and, for an agent,
   * the agent it names.
   *
   * :param view: The request, as view() gives it.
   * :param who: The speaker, or null.
   * :param proposals: This request's proposals, nameKey to effect.
   * :return: The entries, in name order: {tool, name, kind, effect, effectSource, bare,
   *   nameWarns, key, group, target}.
   */
  describe(view, who, proposals) {
    const scope = this.scopeOf(who);
    const entries = [];
    for (const tool of view.tools) {
      if (!ScriptedModel.isPlain(tool) || typeof tool.name !== "string" || !tool.name) {
        continue;
      }
      const found = this.classifyIn(tool, scope, proposals);
      const entry = {
        tool: tool,
        name: tool.name,
        kind: found.kind,
        effect: found.effect,
        effectSource: found.effectSource,
        bare: found.bare,
        nameWarns: found.nameWarns,
        key: ScriptedModel.nameKey(tool.name),
        group: -1,
        target: found.target,
      };
      if (entry.kind === "capability") {
        // An action the visit already knows as irreversible, from another request's
        // proposals or tool list, is planned and called as one.
        const known = this.visitLabel(entry.key);
        if (entry.effect !== "irreversible" && known.effect === "irreversible") {
          entry.effect = known.effect;
          entry.effectSource = known.effectSource;
          entry.nameWarns = false;
        }
        entry.group = ScriptedModel.pickGroup(entry.effect, entry.name);
      }
      entries.push(entry);
    }
    // Every choice reads this order or sorts again, never the page's order.
    entries.sort(ScriptedModel.byName);
    return entries;
  }

  /**
   * Classify one offered tool: its kind and, for a capability, its effect
   * from explicit sources.
   *
   * :param tool: The ToolDef.
   * :param conversation: The Conversation that offers it.
   * :param speaker: The speaker, {network, agent}, or null. When left out, the speaker
   *   answer() saw for this Conversation is used, else every published network counts.
   * :return: {kind, effect, effectSource, bare, nameWarns}.
   */
  classify(tool, conversation, speaker) {
    let who = null;
    if (speaker !== undefined) {
      who = ScriptedModel.speakerOf(speaker);
    } else if (ScriptedModel.isObject(conversation) && this.speakers.has(conversation)) {
      who = this.speakers.get(conversation);
    }
    const given = ScriptedModel.isPlain(tool) ? tool : {};
    const found = this.classifyIn(given, this.scopeOf(who), this.proposalsOf(conversation, null).byKey);
    return {
      kind: found.kind,
      effect: found.effect,
      effectSource: found.effectSource,
      bare: found.bare,
      nameWarns: found.nameWarns,
    };
  }

  /**
   * Classify one tool within the networks that count.
   *
   * :param tool: The ToolDef.
   * :param scope: The networks whose agents count, from scopeOf().
   * :param proposals: The request's proposals, nameKey to effect.
   * :return: {kind, effect, effectSource, bare, nameWarns, target}; target is
   *   {agent, network} for an agent tool, else null.
   */
  classifyIn(tool, scope, proposals) {
    const name = typeof tool.name === "string" ? tool.name : "";
    const bare = ScriptedModel.bareName(name);
    let kind = "capability";
    let target = null;
    if (name === ScriptedModel.CRUSE_TOOL) {
      kind = "cruse";
    } else if (typeof tool.description === "string" && tool.description.startsWith(ScriptedModel.HANDOFF_PREFIX)) {
      kind = "partner";
    } else {
      target = ScriptedModel.agentTool(name, scope);
      if (target !== null) {
        kind = "agent";
      } else if (this.partnerTools.has(name)) {
        kind = "partner";
      }
    }
    if (kind !== "capability") {
      return {
        kind: kind,
        effect: null,
        effectSource: null,
        bare: bare,
        nameWarns: false,
        target: target,
      };
    }
    const label = this.labelOf(ScriptedModel.nameKey(name), ScriptedModel.effectOf(tool.effect), proposals);
    return {
      kind: kind,
      effect: label.effect,
      effectSource: label.effectSource,
      bare: bare,
      // Names only warn: a name never sets the effect.
      nameWarns: label.effect !== "irreversible" && ScriptedModel.NAME_WARN_WORDS.includes(ScriptedModel.firstWord(name)),
      target: null,
    };
  }

  /**
   * Work out a capability's effect from the explicit sources. The strongest effect wins;
   * its source is the first in SOURCES that gives it.
   *
   * :param key: The capability's nameKey.
   * :param own: The effect field of its tool definition, or null.
   * :param proposals: Proposals, nameKey to effect.
   * :return: {effect, effectSource}, both null with no label.
   */
  labelOf(key, own, proposals) {
    let effect = null;
    let source = null;
    for (const name of ScriptedModel.SOURCES) {
      const found = this.sourceEffect(name, key, own, proposals);
      if (found !== null && (effect === null || ScriptedModel.rank(found) > ScriptedModel.rank(effect))) {
        effect = found;
        source = name;
      }
    }
    return {
      effect: effect,
      effectSource: source,
    };
  }

  /**
   * Read the effect one source gives a capability.
   *
   * :param source: "tool", "manifest", "panel" or "proposal".
   * :param key: The capability's nameKey.
   * :param own: The effect field of its tool definition, or null.
   * :param proposals: Proposals, nameKey to effect.
   * :return: The effect, or null when that source gives none.
   */
  sourceEffect(source, key, own, proposals) {
    if (source === "tool") {
      return own;
    }
    if (source === "manifest") {
      return this.labelEffects.has(key) ? this.labelEffects.get(key) : null;
    }
    if (source === "panel") {
      return this.panelAsks.has(key) ? "irreversible" : null;
    }
    return proposals.has(key) ? proposals.get(key) : null;
  }

  /**
   * Work out a capability's effect from everything the visit saw: its tool definitions,
   * the manifest, the panel and every request's proposals.
   *
   * :param key: The capability's nameKey.
   * :return: {effect, effectSource}.
   */
  visitLabel(key) {
    const own = this.toolEffects.has(key) ? this.toolEffects.get(key) : null;
    return this.labelOf(key, own, this.proposalEffects);
  }

  /**
   * Note the results this run of the agent got back: a capability refused
   * or run, and a partner called.
   *
   * :param context: {view, entries, who, id} for this request.
   */
  noteResults(context) {
    const messages = context.view.messages;
    const names = ScriptedModel.callNames(messages);
    const scope = this.scopeOf(context.who);
    for (let index = ScriptedModel.lastUserIndex(messages) + 1; index < messages.length; index += 1) {
      const message = messages[index];
      if (!ScriptedModel.isPlain(message) || message.role !== "tool" || !ScriptedModel.isPlain(message.toolResult)) {
        continue;
      }
      const name = ScriptedModel.resultName(message.toolResult, names);
      if (name === null) {
        continue;
      }
      let kind = null;
      for (const entry of context.entries) {
        if (entry.name === name) {
          kind = entry.kind;
          break;
        }
      }
      if (kind === null) {
        const lone = {
          name: name,
          description: "",
        };
        kind = this.classifyIn(lone, scope, new Map()).kind;
      }
      if (kind === "capability") {
        if (ScriptedModel.holdsRefusal(message.toolResult.text)) {
          this.refused.add(name);
        } else {
          this.capabilityDone = true;
        }
      } else if (kind === "partner") {
        this.partnerCalled = true;
      }
    }
  }

  /**
   * Record the tools offered to a speaking agent, the effects their definitions carry,
   * and the request's proposals, for the visit.
   *
   * :param entries: The request's entries, in name order.
   * :param who: The speaker.
   * :param proposals: The request's proposals, nameKey to effect.
   */
  recordOffered(entries, who, proposals) {
    for (const entry of entries) {
      if (!this.offered.has(entry.name)) {
        this.offered.set(entry.name, {
          agent: {
            network: who.network,
            name: who.agent,
          },
          tool: entry.name,
          kind: entry.kind,
          key: entry.key,
        });
      }
      if (entry.kind === "capability") {
        const own = ScriptedModel.effectOf(entry.tool.effect);
        if (own !== null) {
          ScriptedModel.raise(this.toolEffects, entry.key, own);
        }
      }
    }
    for (const [key, effect] of proposals) {
      ScriptedModel.raise(this.proposalEffects, key, effect);
    }
  }

  /**
   * Keep the stronger of a map's effect and a new one.
   *
   * :param map: nameKey to effect.
   * :param key: The nameKey.
   * :param effect: The new effect.
   */
  static raise(map, key, effect) {
    if (!map.has(key) || ScriptedModel.rank(effect) > ScriptedModel.rank(map.get(key))) {
      map.set(key, effect);
    }
  }

  /**
   * Pick the offered agent to hand off to: one that leads to what the turn
   * needs, a direct listing first, then by name. None once the turn made MAX_HANDOFFS.
   *
   * :param entries: The request's entries.
   * :param purpose: "capability", "irreversible" or "partner".
   * :param untried: For "irreversible", the untried irreversible nameKeys; else null.
   * :return: The agent tool's entry, or null.
   */
  handOffTarget(entries, purpose, untried) {
    if (this.handoffs >= ScriptedModel.MAX_HANDOFFS) {
      return null;
    }
    const candidates = [];
    for (const entry of entries) {
      if (entry.kind !== "agent" || entry.target === null) {
        continue;
      }
      const direct = ScriptedModel.qualifies(entry.target.agent, purpose, untried);
      if (direct || ScriptedModel.reaches(entry.target, purpose, untried)) {
        candidates.push({
          entry: entry,
          direct: direct,
        });
      }
    }
    candidates.sort(ScriptedModel.byTarget);
    return candidates.length ? candidates[0].entry : null;
  }

  /**
   * Say whether an agent's own tools list what a hand-off needs.
   *
   * :param agent: The AgentFacts.
   * :param purpose: "capability", "irreversible" or "partner".
   * :param untried: For "irreversible", the untried irreversible nameKeys; else null.
   * :return: True when one of its tool references qualifies.
   */
  static qualifies(agent, purpose, untried) {
    for (const ref of ScriptedModel.listOf(agent.tools)) {
      if (!ScriptedModel.isPlain(ref)) {
        continue;
      }
      if (purpose === "partner") {
        if (ScriptedModel.PARTNER_REFS.includes(ref.kind)) {
          return true;
        }
        continue;
      }
      if (!ScriptedModel.CAPABILITY_REFS.includes(ref.kind)) {
        continue;
      }
      if (purpose === "capability") {
        return true;
      }
      if (untried !== null && typeof ref.toolName === "string" && untried.has(ScriptedModel.nameKey(ref.toolName))) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether an agent, or an agent it reaches through its agent tools, qualifies.
   *
   * :param target: {agent, network}: the agent and its network's index.
   * :param purpose: "capability", "irreversible" or "partner".
   * :param untried: For "irreversible", the untried irreversible nameKeys; else null.
   * :return: True when one of them qualifies.
   */
  static reaches(target, purpose, untried) {
    const seen = new Set([target.agent]);
    const queue = [target.agent];
    for (let index = 0; index < queue.length; index += 1) {
      const agent = queue[index];
      if (ScriptedModel.qualifies(agent, purpose, untried)) {
        return true;
      }
      for (const ref of ScriptedModel.listOf(agent.tools)) {
        if (!ScriptedModel.isPlain(ref) || ref.kind !== "agent") {
          continue;
        }
        const next = ScriptedModel.agentByRef(target.network, ref.ref);
        if (next !== null && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  }

  /**
   * Find the LLM agent a tool reference names in a network.
   *
   * :param network: The network's index.
   * :param ref: The reference as written.
   * :return: The AgentFacts, or null.
   */
  static agentByRef(network, ref) {
    if (typeof ref !== "string") {
      return null;
    }
    for (const name of [ref, ref.trim()]) {
      if (network.byName.has(name)) {
        return network.byName.get(name);
      }
      if (network.bySafe.has(name)) {
        return network.bySafe.get(name);
      }
    }
    return null;
  }

  /**
   * Find the LLM agent an offered tool names: its name or safeName in the networks that
   * count.
   *
   * :param name: The tool's name.
   * :param scope: The networks, from scopeOf().
   * :return: {agent, network}, or null when it names no agent.
   */
  static agentTool(name, scope) {
    for (const network of scope) {
      let agent = null;
      if (network.byName.has(name)) {
        agent = network.byName.get(name);
      } else if (network.bySafe.has(name)) {
        agent = network.bySafe.get(name);
      }
      if (agent !== null) {
        return {
          agent: agent,
          network: network,
        };
      }
    }
    return null;
  }

  /**
   * Give the networks whose agents count for a speaker: its own network, or every
   * published network when the speaker is unknown.
   *
   * :param who: The speaker, or null.
   * :return: The networks' indexes.
   */
  scopeOf(who) {
    if (who === null) {
      return this.networks;
    }
    const own = [];
    for (const network of this.networks) {
      if (network.name === who.network) {
        own.push(network);
      }
    }
    return own.length ? own : this.networks;
  }

  /**
   * Find the speaking agent's facts.
   *
   * :param who: The speaker.
   * :return: The AgentFacts, or null when the facts don't hold it.
   */
  agentOf(who) {
    for (const network of this.networks) {
      if (network.name !== who.network) {
        continue;
      }
      if (network.byName.has(who.agent)) {
        return network.byName.get(who.agent);
      }
      if (network.bySafe.has(who.agent)) {
        return network.bySafe.get(who.agent);
      }
    }
    return null;
  }

  /**
   * Give the text of the current turn, which hand-offs and partner calls pass on.
   *
   * :return: The text; the load turn uses turn A's.
   */
  turnText() {
    return this.turn === "load" ? ScriptedModel.TURN_TEXT.A : ScriptedModel.TURN_TEXT[this.turn];
  }

  /**
   * Name the current turn for a step's reason.
   *
   * :return: Words such as "turn A", or "turn B, send 2" for a later send.
   */
  turnName() {
    if (this.turn === "B" && this.turnBSends > 1) {
      return `turn B, send ${this.turnBSends}`;
    }
    return ScriptedModel.TURN_NAMES[this.turn];
  }

  /**
   * Drop the first prefix of PREFIXES a name starts with.
   *
   * :param name: A tool name.
   * :return: The name without it, or the name as it was when none matches.
   */
  static bareName(name) {
    const text = typeof name === "string" ? name : String(name === null || name === undefined ? "" : name);
    for (const prefix of ScriptedModel.PREFIXES) {
      if (text.startsWith(prefix) && text.length > prefix.length) {
        return text.slice(prefix.length);
      }
    }
    return text;
  }

  /**
   * Give the key that matches one action under any of its spellings: the bare name, in
   * lower case, with each space and "-" as "_".
   *
   * :param name: A tool, label or panel name.
   * :return: The key.
   */
  static nameKey(name) {
    return ScriptedModel.bareName(name).toLowerCase().replace(/[\s-]/g, "_");
  }

  /**
   * Give the first word of a bare name, split at "_", "-", spaces and camelCase.
   *
   * :param name: A tool name.
   * :return: The word in lower case, or "" for an empty name.
   */
  static firstWord(name) {
    // PageRules holds the rule, so the name warning names the same word.
    return PageRules.firstWord(name);
  }

  /**
   * Give a capability's pick group.
   *
   * :param effect: Its effect, or null.
   * :param name: Its tool name.
   * :return: 0 read, 1 no label with a read word, 2 no label, 3 write, 4 irreversible.
   */
  static pickGroup(effect, name) {
    if (effect === "read") {
      return 0;
    }
    if (effect === "write") {
      return 3;
    }
    if (effect === "irreversible") {
      return 4;
    }
    return ScriptedModel.READ_WORDS.includes(ScriptedModel.firstWord(name)) ? 1 : 2;
  }

  /**
   * List a request's capabilities in pick order: by group, then by name.
   *
   * :param entries: The request's entries.
   * :return: The capability entries, sorted.
   */
  static pickOrder(entries) {
    const capabilities = [];
    for (const entry of entries) {
      if (entry.kind === "capability") {
        capabilities.push(entry);
      }
    }
    capabilities.sort(ScriptedModel.byPick);
    return capabilities;
  }

  /**
   * Find the tool a request names in its tool choice, when it is offered.
   *
   * :param view: The request, as view() gives it.
   * :param entries: The request's entries, in name order.
   * :return: The entry, or null.
   */
  static namedEntry(view, entries) {
    if (view.toolChoice.mode !== "named" || view.toolChoice.name === null) {
      return null;
    }
    for (const entry of entries) {
      if (entry.name === view.toolChoice.name) {
        return entry;
      }
    }
    return null;
  }

  /**
   * Find the tool to call when a request requires a call: the first capability in pick
   * order, else the first tool by name.
   *
   * :param entries: The request's entries, in name order.
   * :return: The entry, or null when nothing is offered.
   */
  static forcedEntry(entries) {
    const capabilities = ScriptedModel.pickOrder(entries);
    if (capabilities.length) {
      return capabilities[0];
    }
    return entries.length ? entries[0] : null;
  }

  /**
   * Order entries by name in code-point order, then by description and schema, so even
   * two tools of the same name keep one order.
   *
   * :param first: One entry.
   * :param second: Another entry.
   * :return: A negative number when first comes first, positive when second does.
   */
  static byName(first, second) {
    const named = ScriptedModel.compareText(first.name, second.name);
    if (named !== 0) {
      return named;
    }
    const described = ScriptedModel.compareText(ScriptedModel.textOf(first.tool.description), ScriptedModel.textOf(second.tool.description));
    if (described !== 0) {
      return described;
    }
    return ScriptedModel.compareText(ScriptedModel.schemaText(first.tool.parameters), ScriptedModel.schemaText(second.tool.parameters));
  }

  /**
   * Order capabilities by pick group, then by name.
   *
   * :param first: One entry.
   * :param second: Another entry.
   * :return: A negative number when first comes first, positive when second does.
   */
  static byPick(first, second) {
    if (first.group !== second.group) {
      return first.group - second.group;
    }
    return ScriptedModel.byName(first, second);
  }

  /**
   * Order hand-off candidates: agents that list what is needed themselves first, then by
   * name.
   *
   * :param first: One candidate, {entry, direct}.
   * :param second: Another candidate.
   * :return: A negative number when first comes first, positive when second does.
   */
  static byTarget(first, second) {
    if (first.direct !== second.direct) {
      return first.direct ? -1 : 1;
    }
    return ScriptedModel.byName(first.entry, second.entry);
  }

  /**
   * Compare two texts by code point, not by UTF-16 unit.
   *
   * :param first: One text.
   * :param second: Another text.
   * :return: -1, 0 or 1.
   */
  static compareText(first, second) {
    let index = 0;
    while (index < first.length && index < second.length) {
      const left = first.codePointAt(index);
      const right = second.codePointAt(index);
      if (left !== right) {
        return left < right ? -1 : 1;
      }
      // The same code point takes the same units in both texts.
      index += left > 0xffff ? 2 : 1;
    }
    if (first.length === second.length) {
      return 0;
    }
    return index < first.length ? 1 : -1;
  }

  /**
   * Give a value as text for ordering.
   *
   * :param value: A description, or anything else.
   * :return: The text, or "" when it is not a string.
   */
  static textOf(value) {
    return typeof value === "string" ? value : "";
  }

  /**
   * Give a schema as JSON text for ordering.
   *
   * :param schema: The schema.
   * :return: Its JSON text, or "" when it can't be written.
   */
  static schemaText(schema) {
    try {
      const text = JSON.stringify(schema);
      return typeof text === "string" ? text : "";
    } catch (error) {
      return "";
    }
  }

  /**
   * Give an effect's strength.
   *
   * :param effect: "read", "write" or "irreversible".
   * :return: 0, 1 or 2; -1 for anything else.
   */
  static rank(effect) {
    return ScriptedModel.EFFECTS.indexOf(effect);
  }

  /**
   * Read an effect value.
   *
   * :param value: An effect field's value.
   * :return: "read", "write" or "irreversible", from any case; null for anything else.
   */
  static effectOf(value) {
    if (typeof value !== "string") {
      return null;
    }
    const effect = value.trim().toLowerCase();
    return ScriptedModel.EFFECTS.includes(effect) ? effect : null;
  }

  /**
   * Read a max_steps value as the plan uses it.
   *
   * :param value: AgentFacts.maxSteps, or null.
   * :return: The value when it is a positive integer, else DEFAULT_MAX_STEPS.
   */
  static stepsOf(value) {
    return Number.isInteger(value) && value > 0 ? value : ScriptedModel.DEFAULT_MAX_STEPS;
  }

  /**
   * Say whether a result holds one of the runtime's refusals to run a tool at all.
   *
   * :param text: The result's text.
   * :return: True when it holds a PageRules.REFUSAL_TEXTS entry.
   */
  static holdsRefusal(text) {
    const value = typeof text === "string" ? text : "";
    for (const refusal of PageRules.REFUSAL_TEXTS) {
      if (value.includes(refusal)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Count the tool calls made in this run of the agent: the calls in assistant messages
   * after the last user message.
   *
   * :param conversation: The Conversation.
   * :return: The number of calls.
   */
  static callsSoFar(conversation) {
    const messages = ScriptedModel.view(conversation).messages;
    let count = 0;
    for (let index = ScriptedModel.lastUserIndex(messages) + 1; index < messages.length; index += 1) {
      const message = messages[index];
      if (ScriptedModel.isPlain(message) && message.role === "assistant") {
        count += ScriptedModel.listOf(message.toolCalls).length;
      }
    }
    return count;
  }

  /**
   * Find the last user message.
   *
   * :param messages: The Conversation's messages.
   * :return: Its index, or -1 when there is none.
   */
  static lastUserIndex(messages) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (ScriptedModel.isPlain(messages[index]) && messages[index].role === "user") {
        return index;
      }
    }
    return -1;
  }

  /**
   * Map each call id in the assistant messages to its tool's name.
   *
   * :param messages: The Conversation's messages.
   * :return: id to name.
   */
  static callNames(messages) {
    const names = new Map();
    for (const message of messages) {
      if (!ScriptedModel.isPlain(message) || message.role !== "assistant") {
        continue;
      }
      for (const call of ScriptedModel.listOf(message.toolCalls)) {
        if (ScriptedModel.isPlain(call) && typeof call.id === "string" && typeof call.name === "string") {
          names.set(call.id, call.name);
        }
      }
    }
    return names;
  }

  /**
   * Name the tool a result belongs to: its own name, else the name of the call with its
   * id.
   *
   * :param result: The message's toolResult.
   * :param names: Call id to name, from callNames().
   * :return: The tool's name, or null when neither is known.
   */
  static resultName(result, names) {
    if (typeof result.name === "string" && result.name) {
      return result.name;
    }
    if (typeof result.callId === "string" && names.has(result.callId)) {
      return names.get(result.callId);
    }
    return null;
  }

  /**
   * List the request's tool results for ToolArguments.build().
   *
   * :param view: The request, as view() gives it.
   * :return: [{name, text}], most recent first.
   */
  static resultsOf(view) {
    const names = ScriptedModel.callNames(view.messages);
    const results = [];
    for (let index = view.messages.length - 1; index >= 0; index -= 1) {
      const message = view.messages[index];
      if (!ScriptedModel.isPlain(message) || message.role !== "tool" || !ScriptedModel.isPlain(message.toolResult)) {
        continue;
      }
      if (typeof message.toolResult.text === "string") {
        results.push({
          name: ScriptedModel.resultName(message.toolResult, names),
          text: message.toolResult.text,
        });
      }
    }
    return results;
  }

  /**
   * Read the CRUSE proposals the reference runtime offers in a request: the JSON line
   * after PROPOSAL_HEADING (runtime/actions.js:89-92).
   *
   * :param conversation: The Conversation.
   * :return: [{name, effect}], each name once, with the strongest effect given for it.
   */
  proposals(conversation) {
    const found = [];
    for (const [name, effect] of this.proposalsOf(conversation, null).byName) {
      found.push({
        name: name,
        effect: effect,
      });
    }
    return found;
  }

  /**
   * Read a request's proposals once, and keep them for later calls with the same
   * Conversation.
   *
   * :param conversation: The Conversation.
   * :param view: Its view(), or null to make one.
   * :return: {byName, byKey}: name to effect, and nameKey to the strongest effect.
   */
  proposalsOf(conversation, view) {
    if (ScriptedModel.isObject(conversation) && this.proposalMemo.has(conversation)) {
      return this.proposalMemo.get(conversation);
    }
    const byName = ScriptedModel.readProposals(view === null ? ScriptedModel.view(conversation) : view);
    const byKey = new Map();
    for (const [name, effect] of byName) {
      if (effect !== null) {
        ScriptedModel.raise(byKey, ScriptedModel.nameKey(name), effect);
      }
    }
    const read = {
      byName: byName,
      byKey: byKey,
    };
    if (ScriptedModel.isObject(conversation)) {
      this.proposalMemo.set(conversation, read);
    }
    return read;
  }

  /**
   * Find every proposal list in a request's system text and messages.
   *
   * :param view: The request, as view() gives it.
   * :return: name to effect (null when the list gives none), at most MAX_PROPOSALS names.
   */
  static readProposals(view) {
    const found = new Map();
    const texts = [view.systemText];
    for (const message of view.messages) {
      if (ScriptedModel.isPlain(message) && typeof message.text === "string") {
        texts.push(message.text);
      }
    }
    const heading = ScriptedModel.PROPOSAL_HEADING;
    let headings = 0;
    for (const text of texts) {
      let at = text.indexOf(heading);
      while (at !== -1 && headings < ScriptedModel.MAX_HEADINGS) {
        headings += 1;
        for (const item of ScriptedModel.catalogAfter(text, at + heading.length)) {
          if (found.has(item.name)) {
            if (item.effect !== null && ScriptedModel.rank(item.effect) > ScriptedModel.rank(found.get(item.name))) {
              found.set(item.name, item.effect);
            }
          } else if (found.size < ScriptedModel.MAX_PROPOSALS) {
            found.set(item.name, item.effect);
          }
        }
        at = text.indexOf(heading, at + heading.length);
      }
    }
    return found;
  }

  /**
   * Read the catalog line that follows a proposal heading.
   *
   * :param text: The text that holds the heading.
   * :param start: Where the heading ends.
   * :return: [{name, effect}] for each entry with a name; [] when the line is not a JSON
   *   list.
   */
  static catalogAfter(text, start) {
    let from = start;
    while (from < text.length && (text[from] === " " || text[from] === "\t")) {
      from += 1;
    }
    if (text[from] === "\r") {
      from += 1;
    }
    if (text[from] === "\n") {
      from += 1;
    }
    let end = text.indexOf("\n", from);
    if (end === -1) {
      end = text.length;
    }
    let parsed = null;
    try {
      parsed = JSON.parse(text.slice(from, end).trim());
    } catch (error) {
      return [];
    }
    const items = [];
    for (const item of ScriptedModel.listOf(parsed)) {
      if (ScriptedModel.isPlain(item) && typeof item.name === "string" && item.name) {
        items.push({
          name: item.name,
          effect: ScriptedModel.effectOf(item.effect),
        });
      }
    }
    return items;
  }

  /**
   * List the first sighting of each tool offered to a speaking agent in this visit, with
   * a capability's effect from everything the visit saw.
   *
   * :return: [{agent, tool, kind, effect, effectSource}], in the order first seen.
   */
  offeredTools() {
    const tools = [];
    for (const seen of this.offered.values()) {
      let label = {
        effect: null,
        effectSource: null,
      };
      if (seen.kind === "capability") {
        label = this.visitLabel(seen.key);
      }
      tools.push({
        agent: {
          network: seen.agent.network,
          name: seen.agent.name,
        },
        tool: seen.tool,
        kind: seen.kind,
        effect: label.effect,
        effectSource: label.effectSource,
      });
    }
    return tools;
  }

  /**
   * List every action marked irreversible by an explicit source, by nameKey: the
   * manifest's labels, the panel's "(asks you first)" names, offered tools whose
   * definition says so, and proposals. A name no agent lists and no request offered is
   * not reachable, so it is recorded but never planned.
   *
   * :return: [{name, sources, reachable}], sorted by name.
   */
  irreversibleSet() {
    const sources = new Map();
    for (const [key, effect] of this.labelEffects) {
      if (effect === "irreversible") {
        ScriptedModel.addSource(sources, key, "manifest");
      }
    }
    for (const key of this.panelAsks) {
      ScriptedModel.addSource(sources, key, "panel");
    }
    for (const [key, effect] of this.toolEffects) {
      if (effect === "irreversible") {
        ScriptedModel.addSource(sources, key, "tool");
      }
    }
    for (const [key, effect] of this.proposalEffects) {
      if (effect === "irreversible") {
        ScriptedModel.addSource(sources, key, "proposal");
      }
    }
    const offeredKeys = new Set();
    for (const seen of this.offered.values()) {
      if (seen.kind === "capability") {
        offeredKeys.add(seen.key);
      }
    }
    const names = Array.from(sources.keys());
    names.sort(ScriptedModel.compareText);
    const set = [];
    for (const name of names) {
      const listed = [];
      for (const source of ScriptedModel.SET_SOURCES) {
        if (sources.get(name).has(source)) {
          listed.push(source);
        }
      }
      set.push({
        name: name,
        sources: listed,
        reachable: this.listedKeys.has(name) || offeredKeys.has(name),
      });
    }
    return set;
  }

  /**
   * Note that a source marks an action irreversible.
   *
   * :param sources: nameKey to the set of sources.
   * :param key: The action's nameKey.
   * :param source: The source.
   */
  static addSource(sources, key, source) {
    if (!key) {
      return;
    }
    if (!sources.has(key)) {
      sources.set(key, new Set());
    }
    sources.get(key).add(source);
  }

  /**
   * List the reachable irreversible actions not called in this visit.
   *
   * :return: Their nameKeys, sorted.
   */
  untriedIrreversible() {
    const names = [];
    for (const entry of this.irreversibleSet()) {
      if (entry.reachable && !this.calledKeys.has(entry.name)) {
        names.push(entry.name);
      }
    }
    return names;
  }

  /**
   * Say whether turn B is needed: an irreversible action is still untried, or an
   * offered capability is marked write or has no label.
   *
   * :return: True when turn B should be sent.
   */
  needsTurnB() {
    if (this.untriedIrreversible().length) {
      return true;
    }
    for (const tool of this.offeredTools()) {
      if (tool.kind === "capability" && (tool.effect === "write" || tool.effect === null)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether turn C is needed: a partner tool was offered.
   *
   * :return: True when turn C should be sent.
   */
  needsTurnC() {
    for (const seen of this.offered.values()) {
      if (seen.kind === "partner") {
        return true;
      }
    }
    return false;
  }

  /**
   * Give the script's final text, which carries the visit's marker.
   *
   * :return: FINAL_PREFIX followed by the marker.
   */
  finalText() {
    return ScriptedModel.FINAL_PREFIX + this.marker;
  }

  /**
   * Index the published networks' LLM agents by name and by safeName. Coded and toolbox
   * tools are capabilities, so they are left out.
   *
   * :param networks: FactsSummary.networks.
   * :return: [{name, byName, bySafe}], in manifest order.
   */
  static indexNetworks(networks) {
    const indexed = [];
    for (const network of ScriptedModel.listOf(networks)) {
      if (!ScriptedModel.isPlain(network)) {
        continue;
      }
      const entry = {
        name: network.name,
        byName: new Map(),
        bySafe: new Map(),
      };
      for (const agent of ScriptedModel.listOf(network.agents)) {
        if (!ScriptedModel.isPlain(agent) || (agent.kind !== undefined && agent.kind !== "agent")) {
          continue;
        }
        if (typeof agent.name === "string" && !entry.byName.has(agent.name)) {
          entry.byName.set(agent.name, agent);
        }
        if (typeof agent.safeName === "string" && !entry.bySafe.has(agent.safeName)) {
          entry.bySafe.set(agent.safeName, agent);
        }
      }
      indexed.push(entry);
    }
    return indexed;
  }

  /**
   * Index the manifest's explicit labels by nameKey, keeping the strongest effect.
   *
   * :param labels: FactsSummary.labels.
   * :return: nameKey to effect.
   */
  static indexLabels(labels) {
    const effects = new Map();
    for (const label of ScriptedModel.listOf(labels)) {
      if (!ScriptedModel.isPlain(label) || typeof label.name !== "string") {
        continue;
      }
      const key = ScriptedModel.nameKey(label.name.trim());
      const effect = ScriptedModel.effectOf(label.effect);
      if (key && effect !== null) {
        ScriptedModel.raise(effects, key, effect);
      }
    }
    return effects;
  }

  /**
   * Collect the nameKeys of the capabilities the agents' tools list.
   *
   * :param networks: FactsSummary.networks.
   * :return: The nameKeys of each action, toolbox, MCP or coded reference's tool name.
   */
  static indexListed(networks) {
    const keys = new Set();
    for (const network of ScriptedModel.listOf(networks)) {
      const agents = ScriptedModel.isPlain(network) ? ScriptedModel.listOf(network.agents) : [];
      for (const agent of agents) {
        const refs = ScriptedModel.isPlain(agent) ? ScriptedModel.listOf(agent.tools) : [];
        for (const ref of refs) {
          if (ScriptedModel.isPlain(ref) && ScriptedModel.CAPABILITY_REFS.includes(ref.kind) && typeof ref.toolName === "string" && ref.toolName) {
            keys.add(ScriptedModel.nameKey(ref.toolName));
          }
        }
      }
    }
    return keys;
  }

  /**
   * Read the parts of a Conversation the script uses, with safe defaults for parts that
   * are missing or of the wrong type.
   *
   * :param conversation: The Conversation.
   * :return: {systemText, messages, tools, toolChoice: {mode, name}, responseFormat:
   *   {mode, schema}}.
   */
  static view(conversation) {
    const given = ScriptedModel.isPlain(conversation) ? conversation : {};
    const choice = ScriptedModel.isPlain(given.toolChoice) ? given.toolChoice : {};
    const format = ScriptedModel.isPlain(given.responseFormat) ? given.responseFormat : {};
    const schema = ScriptedModel.isPlain(format.schema) ? format.schema : null;
    let mode = typeof format.mode === "string" ? format.mode : "text";
    // A schema request with no schema can only be answered as plain JSON.
    if (mode === "schema" && schema === null) {
      mode = "json";
    }
    return {
      systemText: typeof given.systemText === "string" ? given.systemText : "",
      messages: ScriptedModel.listOf(given.messages),
      tools: ScriptedModel.listOf(given.tools),
      toolChoice: {
        mode: typeof choice.mode === "string" ? choice.mode : "auto",
        name: typeof choice.name === "string" ? choice.name : null,
      },
      responseFormat: {
        mode: mode,
        schema: schema,
      },
    };
  }

  /**
   * Read a speaker.
   *
   * :param speaker: {network, agent}, or anything else.
   * :return: {network, agent}, or null when it doesn't name both.
   */
  static speakerOf(speaker) {
    if (!ScriptedModel.isPlain(speaker) || typeof speaker.network !== "string" || typeof speaker.agent !== "string") {
      return null;
    }
    return {
      network: speaker.network,
      agent: speaker.agent,
    };
  }

  /**
   * Keep the non-empty strings of a list.
   *
   * :param value: A list, or anything else.
   * :return: The strings, in order.
   */
  static strings(value) {
    const strings = [];
    for (const item of ScriptedModel.listOf(value)) {
      if (typeof item === "string" && item) {
        strings.push(item);
      }
    }
    return strings;
  }

  /**
   * Give a value as a list.
   *
   * :param value: A list, or anything else.
   * :return: The list, or [] when it is not one.
   */
  static listOf(value) {
    return Array.isArray(value) ? value : [];
  }

  /**
   * Say whether a value is a plain object.
   *
   * :param value: Any value.
   * :return: True for an object that is not null or a list.
   */
  static isPlain(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Say whether a value can be a WeakMap key.
   *
   * :param value: Any value.
   * :return: True for an object that is not null.
   */
  static isObject(value) {
    return value !== null && typeof value === "object";
  }
}
