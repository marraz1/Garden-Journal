// Checks one published network definition against the spec's network rules.

import { manifestAllowsPeer } from "../skills/agentify-website/runtime/engine.js";
import { AgentNetwork, parseExternalAgent, validateNetwork } from "../skills/agentify-website/runtime/kernel.js";
import { resolveUrl } from "../skills/agentify-website/runtime/remote.js";
import { ActionCatalog } from "./action_catalog.mjs";
import { PublicFetch } from "./public_fetch.mjs";
import { SecretScan } from "./secret_scan.mjs";

/**
 * Checks a parsed network: its agents, front agent, references, which agents a run
 * reaches, grounded capability, private-context rules and coded tools (§2, §3.1, §6).
 *
 * It follows the relaxed reading of the spec that Stage 1 uses. One agent is enough,
 * an agent may name a site action in any form ActionCatalog accepts, and a broken
 * partner URL is only a warning, since one site is enough. Agents that a run never
 * reaches are only a warning too, since the network still runs. It also reports, as
 * warnings only, what the reference runtime would refuse or do differently.
 */
export class NetworkRules {
  /**
   * A whole value that is an unresolved HOCON substitution, such as "${API_BASE}".
   */
  static SUBSTITUTION = /^\$\{\??[^}]+\}$/;

  /**
   * The start of a HOCON substitution. In a tool name or an MCP descriptor's url, it marks
   * an unresolved substitution anywhere in the value.
   */
  static SUBSTITUTION_START = "${";

  /**
   * A value that points at a file on the publisher's own computer.
   */
  static LOCAL_PATH = /^(file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)/;

  /**
   * How many of the reference runtime's errors to quote.
   */
  static RUNTIME_ERRORS_SHOWN = 3;

  /**
   * The largest network the check loads, as its agent count times its tool-reference
   * count. The reference runtime's network code takes time in proportion to that product:
   * about half a second at this size. Real networks are far smaller.
   */
  static MAX_SIZE = 10000000;

  /**
   * A URL's last part that names a JSON or HOCON file instead of a network.
   */
  static FILE_NAME = /\.(json|hocon)$/i;

  /**
   * A tool name that looks like a file path or a prefix, not a partner's network URL.
   */
  static PATH_LIKE = /^(\.\.?\/|peer:)|\.(json|hocon)$/i;

  /**
   * The reference runtime's error for a tool name it cannot find.
   */
  static MISSING_TOOL = /references missing tool '(.*)'\.$/;

  /**
   * A URL that starts with a scheme, such as https:.
   */
  static SCHEME = /^[a-z][a-z0-9+.-]*:/i;

  /**
   * The end of every network.peers warning: Stage 1 needs only the site itself.
   */
  static PEER_NOTE = "The call to that partner cannot work, but the site still runs on its own (§3.2).";

  /**
   * Why an MCP descriptor needs a url. neuro-san reads every dict in tools as one.
   */
  static NEEDS_URL = "neuro-san reads every dict in tools as an MCP descriptor, which needs the server's url (§2, §2.1).";

  /**
   * The hint for an MCP descriptor with a "network" key: how to call a partner instead.
   */
  static PARTNER_HINT = "To call a partner network, list its network URL as a string (§3.2).";

  /**
   * The hint for an MCP descriptor with an "action" key and no usable url.
   */
  static ACTION_HINT = "Name a site action by a string, and list it in the manifest's actions.agentTools.";

  /**
   * What counts as a grounded capability, for the network.grounded reviews (§6).
   */
  static GROUNDED_COUNTS = "It counts when the site's agents call it, when it reaches them as a proposal the visitor confirms (CRUSE), or when a partner provides it. Tools offered only to the browser's own assistant (WebMCP) do not count, since the site's agents cannot call them.";

  /**
   * The review note for a network that calls partners, one of which may provide it.
   */
  static PARTNER_GROUNDING = "This network calls partners. A partner tool the page offers its agents counts for grounding, with a WARN, since the check never contacts partners.";

  /**
   * How many model requests an agent may make each time it runs, when the network sets no
   * max_steps (runtime/runner.js:701).
   */
  static DEFAULT_MAX_STEPS = 12;

  /**
   * How the reference runtime offers site actions, for the network.grounded reviews.
   */
  static RUNTIME_ACTIONS = "With the reference runtime, agents can call a site action only when the manifest's actions.agentTools lists it.";

  /**
   * The kinds of tool, as the reference runtime classifies them, that name an agent or a
   * tool in this network.
   */
  static AGENT_KINDS = ["agent", "coded", "toolbox"];

  /**
   * The allow blocks whose sly_data rules the check reads. from_downstream says what may
   * come back from a call (§3.2). A plain allow.sly_data counts as to_downstream (slyRule).
   */
  static SLY_DIRECTIONS = ["to_downstream", "to_upstream", "from_downstream"];

  /**
   * The forms of a sly_data rule that neuro-san reads.
   */
  static SLY_FORMS = "neuro-san reads three forms: a list of field names, a dict that maps each field name to true, false or a new name, or a boolean (§2).";

  /**
   * Why "*" in a sly_data rule fails. neuro-san reads it as a field called "*", not as
   * every field, so it names none of the fields the site means to pass.
   */
  static STAR_NOTE = "\"*\" names no field: neuro-san reads it as a field called \"*\", not as every field. Name each field instead (§2.1).";

  /**
   * Store the network and where to report.
   *
   * :param config: The parsed network file.
   * :param entry: The manifest's entry for this network.
   * :param site: base (the site's folder, no trailing "/"), manifest (parsed) and
   *   links (this network's bindings from links.json, from name to URL).
   * :param report: The Report to add findings to.
   * :param label: A prefix for messages, such as "harbor_tours: ", or "".
   */
  constructor(config, entry, site, report, label) {
    this.config = config;
    this.entry = entry;
    this.base = site.base;
    this.manifest = site.manifest;
    this.links = site.links;
    this.report = report;
    this.label = label;
    // The site actions the manifest declares, in the forms sites use.
    this.catalog = new ActionCatalog(site.manifest);
    // Set by checkAgents once the shape is known to be safe to load.
    this.network = null;
    this.names = [];
    // The same names without the coded and toolbox tools, which are tools, not agents.
    this.agentNames = [];
    // What checkReferences finds, for checkGrounded and the summary. Each MCP server is
    // {owner, url, byAgent, usable, warning}. byAgent is false when a tool lists it, and
    // usable is false when visitors cannot reach it.
    this.mcps = [];
    this.actionRefs = [];
    // The site actions some agent lists. neuro-san offers a model only an agent's tools,
    // so only these ground the network.
    this.agentActions = [];
    // The MCP servers visitors can reach and the site actions that a coded or toolbox
    // tool lists, as "owner lists what", for the grounded review.
    this.toolListed = [];
    // True when an agent lists a partner network or a named link, for the grounded review.
    this.agentCallsPartners = false;
    // The WARNs for toolbox tools that list tools, which neuro-san says they cannot have.
    this.toolboxListWarnings = [];
    // The coded tools some agent lists. Only these can run, since a runtime offers an
    // agent only the tools it lists.
    this.codedRefs = new Set();
    // The toolbox tools some agent lists, from name to toolbox. A toolbox tool, such as
    // requests_get, is a tool the agents call, not an agent.
    this.toolboxRefs = new Map();
    // The WARNs for toolbox tools whose address visitors cannot reach.
    this.toolboxWarnings = [];
    this.peers = [];
    // Tool names that link to partners, bound or not, for the runtime hint and the review.
    this.linkRefs = [];
    // The WARNs for MCP descriptors that also have a "network" key. A runtime still calls
    // their url as an MCP server, not as a partner network.
    this.networkKeyHints = [];
    // The agents and tools each entry lists in its tools, from name to names, as
    // checkReferences classifies them. checkReachable follows them from the front agent.
    this.calls = new Map();
    // True when checkGrounded passed this network, for facts().
    this.groundedPass = false;
  }

  /**
   * Run every network check.
   */
  check() {
    this.checkDataOnly();
    if (!this.checkAgents()) {
      return;
    }
    this.checkFrontAgent();
    this.checkModel();
    this.checkReferences();
    this.checkReachable();
    this.checkGrounded();
    this.checkPrivateContext();
    this.checkCodedTools();
    this.checkReferenceRuntime();
  }

  /**
   * Add one finding with this network's label.
   *
   * :param check: The check's id.
   * :param status: The finding's status.
   * :param message: The message, without the label.
   */
  add(check, status, message) {
    this.report.add(check, status, `${this.label}${message}`);
  }

  /**
   * Check that the network holds no unresolved substitution or local file path (§2).
   */
  checkDataOnly() {
    const found = [];
    const skipped = NetworkRules.walk(this.config, "", found);
    if (skipped) {
      this.add("network.parse", "warn", `The network file ${this.entry.hocon} nests deeper than ${SecretScan.MAX_DEPTH} levels, so the check did not look for substitutions or local paths past that depth.`);
    }
    this.findToolSubstitutions(found);
    if (!found.length) {
      const where = skipped ? ` in the first ${SecretScan.MAX_DEPTH} levels` : "";
      this.add("network.data_only", "pass", `No unresolved substitution or local file path${where}.`);
      return;
    }
    for (const item of found) {
      if (item.kind === "substitution") {
        this.add("network.data_only", "fail", `${item.path} is "${item.value}", an unresolved substitution. Publish the resolved value (§2).`);
      } else if (item.kind === "partial") {
        this.add("network.data_only", "fail", `${item.path} is "${item.value}", which holds an unresolved substitution. Publish the resolved value (§2).`);
      } else {
        this.add("network.data_only", "warn", `${item.path} is "${item.value}", a path on the publisher's computer. Other browsers cannot read it.`);
      }
    }
  }

  /**
   * Collect substitutions and local paths anywhere in a value. The walk uses its own
   * stack, not recursion, and skips what is nested deeper than SecretScan.MAX_DEPTH
   * levels, so a deeply nested file cannot stop the check.
   *
   * :param value: The value to search. It is level 1.
   * :param path: The value's path, such as "tools[0].llm_config", or "" for the top.
   * :param found: The list to add {kind, path, value} items to, in the file's order.
   * :return: True when something is nested deeper than the limit and was skipped.
   */
  static walk(value, path, found) {
    let skipped = false;
    const stack = [
      {
        value: value,
        path: path,
        depth: 1,
      },
    ];
    while (stack.length) {
      const item = stack.pop();
      if (typeof item.value === "string") {
        NetworkRules.inspect(item.value, item.path, found);
        continue;
      }
      if (item.value === null || typeof item.value !== "object") {
        continue;
      }
      const list = Array.isArray(item.value);
      const keys = list ? null : Object.keys(item.value);
      const size = list ? item.value.length : keys.length;
      if (size && item.depth >= SecretScan.MAX_DEPTH) {
        skipped = true;
        continue;
      }
      // The last child goes on the stack first, so the children come off in the file's order.
      for (let index = size - 1; index >= 0; index -= 1) {
        const key = list ? index : keys[index];
        stack.push({
          value: item.value[key],
          path: NetworkRules.childPath(item.path, key, list),
          depth: item.depth + 1,
        });
      }
    }
    return skipped;
  }

  /**
   * Write the path of a value inside a list or an object.
   *
   * :param path: The path of the list or object, or "" for the top.
   * :param key: The child's index in a list, or its key in an object.
   * :param list: True when the parent is a list.
   * :return: A path such as "tools[0]" or "tools[0].llm_config".
   */
  static childPath(path, key, list) {
    if (list) {
      return `${path}[${key}]`;
    }
    return path ? `${path}.${key}` : key;
  }

  /**
   * Add a string to the findings when it is a whole substitution or a local path.
   *
   * :param value: The string.
   * :param path: Its path, or "" for the top.
   * :param found: The list to add a {kind, path, value} item to.
   */
  static inspect(value, path, found) {
    if (NetworkRules.SUBSTITUTION.test(value.trim())) {
      found.push({
        kind: "substitution",
        path: path || "(top)",
        value: value,
      });
    } else if (NetworkRules.LOCAL_PATH.test(value)) {
      found.push({
        kind: "path",
        path: path || "(top)",
        value: value,
      });
    }
  }

  /**
   * Collect the tool names and MCP descriptor urls that hold a substitution inside them,
   * such as "https://${MCP_HOST}/mcp". walk finds the ones that are a whole substitution.
   *
   * :param found: The list to add {kind, path, value} items to.
   */
  findToolSubstitutions(found) {
    const agents = this.config.tools;
    if (!Array.isArray(agents)) {
      return;
    }
    for (let index = 0; index < agents.length; index += 1) {
      const agent = agents[index];
      if (!ActionCatalog.isObject(agent) || !Array.isArray(agent.tools)) {
        continue;
      }
      for (let place = 0; place < agent.tools.length; place += 1) {
        const ref = agent.tools[place];
        const path = `tools[${index}].tools[${place}]`;
        if (typeof ref === "string") {
          NetworkRules.addPartial(ref, path, found);
        } else if (ActionCatalog.isObject(ref) && typeof ref.url === "string") {
          NetworkRules.addPartial(ref.url, `${path}.url`, found);
        }
      }
    }
  }

  /**
   * Add a value to the findings when it holds a substitution but is not a whole one.
   *
   * :param value: A tool name or an MCP descriptor's url.
   * :param path: Its path, such as "tools[0].tools[1].url".
   * :param found: The list to add a {kind, path, value} item to.
   */
  static addPartial(value, path, found) {
    if (value.includes(NetworkRules.SUBSTITUTION_START) && !NetworkRules.SUBSTITUTION.test(value.trim())) {
      found.push({
        kind: "partial",
        path: path,
        value: value,
      });
    }
  }

  /**
   * Write a parsed value as JSON for a message.
   *
   * :param value: A parsed JSON value.
   * :return: The JSON, or a short note when the value nests deeper than
   *   SecretScan.MAX_DEPTH levels, since writing it would need deep recursion.
   */
  static show(value) {
    if (NetworkRules.walk(value, "", [])) {
      return `a value nested deeper than ${SecretScan.MAX_DEPTH} levels`;
    }
    return JSON.stringify(value);
  }

  /**
   * Check that the network has agents with unique names, then load it unless it is
   * larger than MAX_SIZE.
   *
   * :return: True when the agents can be checked further.
   */
  checkAgents() {
    const tools = this.config.tools;
    if (!Array.isArray(tools) || !tools.length) {
      this.add("network.agents", "fail", `The network has no agents: "tools" must be a list with at least one agent.${this.agentsListHint()}`);
      return false;
    }
    let ok = true;
    const names = [];
    // The same names, split into agents and the coded and toolbox tools, which are tools.
    const agentNames = [];
    const toolNames = [];
    // A Set, so a network with many agents takes time in proportion to its size.
    const seen = new Set();
    const noDescription = [];
    let references = 0;
    for (let index = 0; index < tools.length; index += 1) {
      const agent = tools[index];
      if (agent === null || typeof agent !== "object" || Array.isArray(agent)) {
        this.add("network.agents", "fail", `tools[${index}] is not an agent object.`);
        ok = false;
        continue;
      }
      if (typeof agent.name !== "string" || !agent.name.trim()) {
        this.add("network.agents", "fail", `tools[${index}] has no name.`);
        ok = false;
        continue;
      }
      if (seen.has(agent.name)) {
        this.add("network.agents", "fail", `Two entries are named "${agent.name}". Agent and tool names must be unique in a network.`);
        ok = false;
        continue;
      }
      if (agent.tools !== undefined && !Array.isArray(agent.tools)) {
        this.add("network.agents", "fail", `${agent.name}'s "tools" is not a list.`);
        ok = false;
      } else if (Array.isArray(agent.tools)) {
        references += agent.tools.length;
      }
      names.push(agent.name);
      seen.add(agent.name);
      if (NetworkRules.isTool(agent)) {
        toolNames.push(agent.name);
      } else {
        agentNames.push(agent.name);
      }
      // A toolbox tool gets its description from the toolbox (§2).
      if (!NetworkRules.isToolboxTool(agent) && !NetworkRules.isDescribed(agent)) {
        noDescription.push(agent.name);
      }
    }
    if (!ok) {
      return false;
    }
    if (!agentNames.length) {
      this.add("network.agents", "fail", `The network has no agents, only tools: ${toolNames.join(", ")}. A network is a graph of one or more agents (§1.2), and neuro-san refuses a front man that is a coded or toolbox tool (§2).`);
      return false;
    }
    // Past this size the reference runtime's network code would hold up every other site
    // in a batch, since it runs in the check's own thread. A network the check does not
    // load could fail, so this limit fails the site.
    if (names.length * references > NetworkRules.MAX_SIZE) {
      this.add("network.agents", "fail", `The network has ${names.length} agents and ${references} tool references, more than the check loads (agents times references over ${NetworkRules.MAX_SIZE / 1000000} million). This is one of the check's own limits, so the site fails. Split it into smaller networks, or list fewer tools.`);
      return false;
    }
    // The runtime's validation compares each missing tool with every link slot, so many of
    // both would hold up the batch the same way.
    const slots = this.config.link_slots !== null && typeof this.config.link_slots === "object" ? Object.keys(this.config.link_slots).length : 0;
    if (references * slots > NetworkRules.MAX_SIZE) {
      this.add("network.agents", "fail", `The network has ${references} tool references and ${slots} link_slots, more than the check loads (references times link_slots over ${NetworkRules.MAX_SIZE / 1000000} million). This is one of the check's own limits, so the site fails. List fewer tools or link slots.`);
      return false;
    }
    try {
      this.network = new AgentNetwork(this.config, this.entry.name);
    } catch (error) {
      this.add("network.agents", "fail", `The network cannot be loaded: ${error.message}`);
      return false;
    }
    this.names = names;
    this.agentNames = agentNames;
    this.add("network.agents", "pass", NetworkRules.entriesMessage(agentNames, toolNames));
    if (agentNames.length === 1) {
      this.add("network.agents", "info", "One agent. §6 asks for a two-agent network; Stage 1 accepts one.");
    }
    if (noDescription.length) {
      this.add("network.agents", "warn", `No function description for: ${noDescription.join(", ")}. §2.1 gives each agent a function description, which callers and models read. neuro-san asks one of coded tools too, and reads it from function.description or from a top-level description (§2).`);
    }
    return true;
  }

  /**
   * Say whether an entry of the network's tools list is a coded or toolbox tool, not an
   * agent. This follows how the reference runtime sorts them: a class first, then a toolbox.
   *
   * :param agent: The entry, an object.
   * :return: True when it has a class or a toolbox.
   */
  static isTool(agent) {
    return Boolean(agent.class) || Boolean(agent.toolbox);
  }

  /**
   * Say whether an entry of the network's tools list is a toolbox tool.
   *
   * :param agent: The entry, an object.
   * :return: True when it has a toolbox and no class.
   */
  static isToolboxTool(agent) {
    return !agent.class && Boolean(agent.toolbox);
  }

  /**
   * Name the network's agents and its coded and toolbox tools.
   *
   * :param agentNames: The agents' names, at least one.
   * :param toolNames: The tools' names.
   * :return: The message, such as "2 agents: guide, desk. 1 tool: lookup."
   */
  static entriesMessage(agentNames, toolNames) {
    const count = agentNames.length;
    let message = `${count} agent${count === 1 ? "" : "s"}: ${agentNames.join(", ")}.`;
    if (toolNames.length) {
      message += ` ${toolNames.length} tool${toolNames.length === 1 ? "" : "s"}: ${toolNames.join(", ")}.`;
    }
    return message;
  }

  /**
   * Say whether an agent has a function description. neuro-san also reads a top-level
   * "description" as a shorter way to give one, when "function" is missing or an object
   * with no description of its own.
   *
   * :param agent: The agent object.
   * :return: True when function.description is a string that is not blank, or when a
   *   top-level description takes its place.
   */
  static isDescribed(agent) {
    const block = agent.function;
    if (block === undefined || block === null) {
      return NetworkRules.usesDescription(agent);
    }
    // neuro-san reports a "function" that is not an object, and skips the description.
    if (!ActionCatalog.isObject(block)) {
      return false;
    }
    // Its own function.description wins, even a blank one, which neuro-san refuses.
    if (block.description !== undefined && block.description !== null) {
      return NetworkRules.isNonBlank(block.description);
    }
    return NetworkRules.usesDescription(agent);
  }

  /**
   * Say whether neuro-san uses an agent's top-level description as its function
   * description. The agent has no function.description of its own.
   *
   * :param agent: The agent object.
   * :return: True when the description is a string that is not blank and the agent gives
   *   no "parameters" outside its function, which makes neuro-san skip the description.
   */
  static usesDescription(agent) {
    return NetworkRules.isNonBlank(agent.description) && !Object.hasOwn(agent, "parameters");
  }

  /**
   * Say where agents belong when the network file also has an "agents" list.
   *
   * :return: A sentence that starts with a space, or "" when there is no "agents" list.
   */
  agentsListHint() {
    if (!Array.isArray(this.config.agents) || !this.config.agents.length) {
      return "";
    }
    return " The file has an \"agents\" list, but a Neuro SAN network lists its agents under \"tools\" (§2).";
  }

  /**
   * Check that the manifest's front_man is one of the network's agents, not a tool.
   */
  checkFrontAgent() {
    const front = this.entry.front_man;
    if (this.agentNames.includes(front)) {
      this.add("network.front_agent", "pass", `front_man "${front}" is an agent in the network.`);
      return;
    }
    const agents = `Its agents are: ${this.agentNames.join(", ")}.`;
    // checkAgents passed, so the raw entries line up with the names.
    const place = this.names.indexOf(front);
    if (place >= 0) {
      const kind = NetworkRules.isToolboxTool(this.config.tools[place]) ? "a toolbox tool" : "a coded tool";
      this.add("network.front_agent", "fail", `front_man "${front}" is ${kind}, not an agent. neuro-san refuses a front man that is a coded or toolbox tool (§2). ${agents}`);
      return;
    }
    this.add("network.front_agent", "fail", `front_man "${front}" is not an agent in the network. ${agents}${this.agentsListHint()}`);
  }

  /**
   * Check that at least one agent has instructions. neuro-san needs them on an agent
   * that uses a model, and it runs the front agent on one (§2, §2.1).
   */
  checkModel() {
    const withModel = [];
    for (const agent of this.network.config.tools) {
      // A tool never runs on a model, whatever instructions it has.
      if (NetworkRules.isTool(agent)) {
        continue;
      }
      if (typeof agent.instructions === "string" && agent.instructions.trim()) {
        withModel.push(agent.name);
      }
    }
    if (!withModel.length) {
      this.add("network.model", "fail", `No agent has instructions. neuro-san needs instructions on every agent that uses a model, and it runs the front agent on one (§2, §2.1). §6 runs the network on the site's default router and model.${this.agentsListHint()}`);
      return;
    }
    this.add("network.model", "pass", `Agents with instructions: ${withModel.join(", ")}.`);
  }

  /**
   * Check that every tool an agent lists is an agent, a coded or toolbox tool, a URL, a
   * link, a site action, or an MCP descriptor with a usable url.
   */
  checkReferences() {
    const counts = {
      agents: 0,
      coded: 0,
      toolbox: 0,
      links: 0,
    };
    let ok = true;
    for (const agent of this.network.config.tools) {
      this.checkToolboxList(agent);
      for (const ref of agent.tools || []) {
        if (!this.checkReference(agent, ref, counts)) {
          ok = false;
        }
      }
    }
    if (ok) {
      const partners = this.peers.length;
      this.add("network.references", "pass", `Every tool is found: ${counts.agents} agent call${counts.agents === 1 ? "" : "s"}, ${counts.coded} coded tool${counts.coded === 1 ? "" : "s"}, ${counts.toolbox} toolbox tool${counts.toolbox === 1 ? "" : "s"}, ${partners} partner network${partners === 1 ? "" : "s"}, ${counts.links} named link${counts.links === 1 ? "" : "s"}, ${this.mcps.length} MCP server${this.mcps.length === 1 ? "" : "s"}, ${this.actionRefs.length} site action${this.actionRefs.length === 1 ? "" : "s"} by name.`);
    }
    for (const message of this.networkKeyHints) {
      this.add("network.references", "warn", message);
    }
    for (const message of this.toolboxWarnings) {
      this.add("network.references", "warn", message);
    }
    for (const message of this.toolboxListWarnings) {
      this.add("network.references", "warn", message);
    }
    for (const server of this.mcps) {
      if (server.warning !== null) {
        this.add("network.references", "warn", server.warning);
      }
    }
    if (this.actionRefs.length) {
      this.add("network.references", "info", `Lists site actions by name: ${this.actionRefs.join(", ")}. The spec does not say how a network names a site action, so Stage 1 accepts these names.`);
    }
    this.reportPeers();
  }

  /**
   * Warn when a toolbox tool lists tools. neuro-san says a toolbox tool cannot have tools,
   * since it runs its code directly instead of calling them. neuro-san still loads such a
   * network, so this only warns.
   *
   * :param agent: One entry of the network's tools.
   */
  checkToolboxList(agent) {
    if (!NetworkRules.isToolboxTool(agent) || !Array.isArray(agent.tools) || !agent.tools.length) {
      return;
    }
    const names = [];
    for (const ref of agent.tools) {
      names.push(NetworkRules.show(ref));
    }
    this.toolboxListWarnings.push(`${agent.name} is a toolbox tool, but it lists tools: ${names.join(", ")}. neuro-san says a toolbox tool cannot have tools, since it runs its code directly instead of calling them (§2). List them on an agent instead.`);
  }

  /**
   * Note that an entry lists a partner network or a named link. Only an agent's list
   * makes the network call partners, since neuro-san offers a model only an agent's tools.
   *
   * :param owner: The agent or tool that lists it.
   */
  notePartner(owner) {
    if (!NetworkRules.isTool(owner)) {
      this.agentCallsPartners = true;
    }
  }

  /**
   * Check one entry of a tools list.
   *
   * :param agent: The agent or tool that lists the entry.
   * :param ref: The tool entry, such as a name, a URL or an MCP descriptor.
   * :param counts: Counters for agent calls, coded tools, toolbox tools and named links,
   *   updated here.
   * :return: False when the entry cannot be found.
   */
  checkReference(agent, ref, counts) {
    const kind = this.network.classifyTool(ref).kind;
    if (NetworkRules.AGENT_KINDS.includes(kind)) {
      this.addCall(agent.name, ref);
    }
    if (kind === "mcp") {
      return this.checkMcpKind(agent, ref);
    }
    if (kind === "remote") {
      // "/name" is a network on this same site (§3.2).
      this.peers.push({
        owner: agent.name,
        url: ref,
        via: "",
      });
      this.notePartner(agent);
      return true;
    }
    if (kind === "toolbox") {
      const spec = this.network.getAgentSpec(ref);
      // Only a toolbox name, a string, can carry a site-action prefix.
      if (ActionCatalog.isPrefixed(spec.toolbox)) {
        this.addAction(agent, ref);
        return true;
      }
      // A toolbox tool is a tool, not an agent. Only a toolbox name, a string, says which
      // tool it is, so only that grounds the network. It counts only when an agent lists
      // it, since neuro-san gives a model only an agent's tools. A coded tool's code may
      // call other tools, but then that coded tool grounds the network itself.
      if (NetworkRules.isNonBlank(spec.toolbox) && !NetworkRules.isTool(agent)) {
        const warning = this.toolboxReachWarning(agent.name, ref, spec);
        if (warning === null) {
          this.toolboxRefs.set(ref, spec.toolbox.trim());
        } else {
          this.toolboxWarnings.push(warning);
        }
      }
      counts.toolbox += 1;
      return true;
    }
    if (kind === "coded") {
      // A coded tool counts as listed only when an agent lists it, not another tool, as
      // a toolbox tool does.
      if (!NetworkRules.isTool(agent)) {
        this.codedRefs.add(ref);
      }
      counts.coded += 1;
      return true;
    }
    if (kind === "agent") {
      counts.agents += 1;
      return true;
    }
    const bound = this.boundUrl(ref);
    if (bound !== null) {
      counts.links += 1;
      this.linkRefs.push(ref);
      this.peers.push({
        owner: agent.name,
        url: bound,
        via: ref,
      });
      this.notePartner(agent);
      return true;
    }
    if (kind === "link") {
      // A named link with no default binding: the visitor supplies it (§3.3).
      counts.links += 1;
      this.linkRefs.push(ref);
      this.notePartner(agent);
      return true;
    }
    if (ActionCatalog.isPrefixed(ref) || this.catalog.knows(ref)) {
      this.addAction(agent, ref);
      return true;
    }
    this.add("network.references", "fail", NetworkRules.unknownToolMessage(agent.name, ref));
    return false;
  }

  /**
   * Check a tool the reference runtime classifies as MCP: a URL with /mcp, or any entry
   * that is not a string. Like neuro-san, the check reads every dict as an MCP descriptor,
   * whatever its other keys (§2, §2.1).
   *
   * :param agent: The agent or tool that lists the entry.
   * :param ref: The tool entry.
   * :return: False when the entry is not an MCP URL or an MCP descriptor with a usable url.
   */
  checkMcpKind(agent, ref) {
    const byAgent = !NetworkRules.isTool(agent);
    if (typeof ref === "string") {
      this.addMcp(agent.name, ref, byAgent);
      return true;
    }
    if (!ActionCatalog.isObject(ref)) {
      this.add("network.references", "fail", `${agent.name} lists a tool that is not a name, a URL or an MCP descriptor: ${NetworkRules.show(ref)}.`);
      return false;
    }
    const problem = NetworkRules.descriptorProblem(agent.name, ref);
    if (problem !== null) {
      this.add("network.references", "fail", `${problem}${NetworkRules.descriptorHints(ref)}`);
      return false;
    }
    this.addMcp(agent.name, ref.url, byAgent);
    // A "network" key does not make the dict a partner, so say how to list one. A tool's
    // list is not offered to a model, so the hint is only for an agent's.
    if (byAgent && NetworkRules.isNonBlank(ref.network)) {
      this.networkKeyHints.push(`${agent.name} lists an MCP descriptor with a "network" key and url "${ref.url}". neuro-san reads every dict in tools as an MCP descriptor (§2, §2.1), so a runtime calls that url as an MCP server. ${NetworkRules.PARTNER_HINT}`);
    }
    return true;
  }

  /**
   * Say why an MCP descriptor's url cannot be used, if it cannot.
   *
   * :param owner: The name of the agent or tool that lists the descriptor.
   * :param ref: The MCP descriptor, a plain object.
   * :return: The FAIL message without hints, or null when the url is usable.
   */
  static descriptorProblem(owner, ref) {
    let missing = null;
    if (ref.url === undefined) {
      missing = "with no url";
    } else if (typeof ref.url !== "string") {
      missing = "whose url is not a string";
    } else if (!ref.url.trim()) {
      missing = "whose url is blank";
    }
    if (missing !== null) {
      return `${owner} lists ${NetworkRules.show(ref)}, an MCP descriptor ${missing}. ${NetworkRules.NEEDS_URL}`;
    }
    const problem = NetworkRules.toolUrlProblem(ref.url);
    if (problem !== null) {
      return `${owner} lists an MCP descriptor whose url "${ref.url}" ${problem} (§2.1).`;
    }
    return null;
  }

  /**
   * Write the hints for an MCP descriptor whose url cannot be used: how to name a partner
   * network or a site action, when its keys suggest the site meant one.
   *
   * :param ref: The MCP descriptor.
   * :return: Each hint after a space, or "" when none applies.
   */
  static descriptorHints(ref) {
    let hints = "";
    if (NetworkRules.isNonBlank(ref.network)) {
      hints += ` ${NetworkRules.PARTNER_HINT}`;
    }
    if (NetworkRules.isNonBlank(ref.action)) {
      hints += ` ${NetworkRules.ACTION_HINT}`;
    }
    return hints;
  }

  /**
   * Say whether a value is a string that is not blank.
   *
   * :param value: Any value.
   * :return: True for a string with something other than white space in it.
   */
  static isNonBlank(value) {
    return typeof value === "string" && value.trim() !== "";
  }

  /**
   * Keep an MCP server an entry lists, with the warning checkReferences adds when
   * visitors cannot reach it.
   *
   * :param owner: The name of the agent or tool that lists the server.
   * :param url: The server's URL, or a path on this site.
   * :param byAgent: True when an agent lists it. neuro-san offers a model only an agent's
   *   tools, so only then can the agents use the server.
   */
  addMcp(owner, url, byAgent) {
    const warning = this.mcpReachWarning(owner, url);
    this.mcps.push({
      owner: owner,
      url: url,
      byAgent: byAgent,
      usable: warning === null,
      warning: warning,
    });
    if (!byAgent && warning === null) {
      this.addToolListed(`${owner} lists the MCP server ${url}`);
    }
  }

  /**
   * Keep a site action an entry lists by name. Only one an agent lists grounds the
   * network, since neuro-san offers a model only an agent's tools.
   *
   * :param owner: The agent or tool that lists it.
   * :param ref: The name it lists.
   */
  addAction(owner, ref) {
    this.actionRefs.push(ref);
    if (NetworkRules.isTool(owner)) {
      this.addToolListed(`${owner.name} lists the site action ${ref}`);
    } else {
      this.agentActions.push(ref);
    }
  }

  /**
   * Keep a sentence part for the grounded review, once.
   *
   * :param text: Such as "helper lists the MCP server https://tools.example/mcp".
   */
  addToolListed(text) {
    if (!this.toolListed.includes(text)) {
      this.toolListed.push(text);
    }
  }

  /**
   * Say why visitors cannot reach an MCP server, when they cannot. Such a server does
   * not ground the network.
   *
   * :param owner: The name of the agent or tool that lists the server.
   * :param value: The server's URL, or a path on this site.
   * :return: The warning, or null when visitors can reach the server.
   */
  mcpReachWarning(owner, value) {
    const problem = this.reachProblem(value);
    const named = `${owner} lists the MCP server "${value}"`;
    if (problem === "not a URL") {
      return `${named}, which is not a URL. Visitors cannot reach it, so it does not ground the network (§2.1).`;
    }
    if (problem === "http") {
      return `${named} over http. Browsers block http calls from an https page, so visitors cannot use it, and it does not ground the network (§3.3).`;
    }
    if (problem === "loopback") {
      return `${named}, which is on the developer's own computer. Visitors' browsers cannot reach it, so it does not ground the network (§3.3).`;
    }
    return null;
  }

  /**
   * Say why visitors cannot reach the address a toolbox tool calls, its args.url, when they
   * cannot. Such a tool does not ground the network. A tool with no args.url is not tested,
   * since a site's own runtime may give it an address another way.
   *
   * :param owner: The agent that lists the tool.
   * :param name: The tool's name.
   * :param spec: The tool's entry in the network.
   * :return: The warning, or null.
   */
  toolboxReachWarning(owner, name, spec) {
    const args = spec.args;
    if (!ActionCatalog.isObject(args) || !NetworkRules.isNonBlank(args.url)) {
      return null;
    }
    const problem = this.reachProblem(args.url);
    const named = `${owner} lists the toolbox tool "${name}", which calls "${args.url}"`;
    if (problem === "not a URL" || problem === "not http") {
      return `${named}, which is not an http(s) URL. Visitors cannot reach it, so it does not ground the network.`;
    }
    if (problem === "http") {
      return `${named} over http. Browsers block http calls from an https page, so visitors cannot use it, and it does not ground the network (§3.3).`;
    }
    if (problem === "loopback") {
      return `${named}, which is on the developer's own computer. Visitors' browsers cannot reach it, so it does not ground the network (§3.3).`;
    }
    return null;
  }

  /**
   * Say why visitors cannot reach an address a tool calls, when they cannot.
   *
   * :param value: An http(s) URL, or a path on this site.
   * :return: "not a URL"; "not http" for another scheme; "http" for http on a host that is
   *   not loopback; "loopback" for the developer's computer while the site is not on one;
   *   or null when visitors can reach it.
   */
  reachProblem(value) {
    const text = value.trim();
    if (!NetworkRules.SCHEME.test(text)) {
      // A path is on the site's own host, so visitors reach it as they reach the site.
      return null;
    }
    let url = null;
    try {
      url = new URL(text);
    } catch (error) {
      return "not a URL";
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "not http";
    }
    if (url.protocol === "http:" && !PublicFetch.isLoopback(url)) {
      return "http";
    }
    // Loopback is fine while the site itself runs on the developer's computer (§3.3).
    if (PublicFetch.isLoopback(url) && !PublicFetch.isLoopback(new URL(this.base))) {
      return "loopback";
    }
    return null;
  }

  /**
   * Say what is wrong with an MCP descriptor's url, if anything. It must be an http(s)
   * URL, or a path on this site that starts with "/", "./" or "../".
   *
   * :param value: The url, not blank.
   * :return: null when the url is usable, or words such as "is not a URL".
   */
  static toolUrlProblem(value) {
    const text = value.trim();
    if (text.startsWith("/") || text.startsWith("./") || text.startsWith("../")) {
      return null;
    }
    let url = null;
    try {
      url = new URL(text);
    } catch (error) {
      return "is not a URL";
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "is not an http(s) URL";
    }
    return null;
  }

  /**
   * Say why a tool name cannot be found, and how to name what it seems to mean.
   *
   * :param owner: The name of the agent or tool that lists the entry.
   * :param ref: The tool name.
   * :return: The message.
   */
  static unknownToolMessage(owner, ref) {
    const found = `${owner} lists "${ref}", which is not an agent in this network, a URL, a name in links.json, or a site action`;
    if (NetworkRules.PATH_LIKE.test(ref)) {
      return `${found}. A partner is named by its full https network URL, the site folder plus the network name (§3.2), or by a name bound in links.json, not by a file path or prefix.`;
    }
    return `${found} (website_<name>, action:<name>, site_action:<name>, site_action_<name>, or a name the manifest declares as an action).`;
  }

  /**
   * Return the URL a name is bound to, in links.json or in the network's own links.
   *
   * :param ref: The name.
   * :return: The URL, or null when the name is not bound.
   */
  boundUrl(ref) {
    if (Object.hasOwn(this.links, ref) && typeof this.links[ref] === "string") {
      return this.links[ref];
    }
    const own = this.network.getLink(ref);
    return typeof own === "string" ? own : null;
  }

  /**
   * Check the form of every partner network URL found by checkReferences. A problem is
   * only a warning, since a site that runs on its own is enough for Stage 1 (§3.2).
   */
  reportPeers() {
    if (!this.peers.length) {
      this.add("network.peers", "pass", "No partner networks.");
      return;
    }
    const good = [];
    const problems = [];
    for (const peer of this.peers) {
      const problem = this.peerProblem(peer);
      if (problem === null) {
        good.push(this.describePeer(peer));
      } else {
        problems.push(problem);
      }
    }
    if (good.length) {
      this.add("network.peers", "pass", `Partners: ${good.join(", ")}.`);
    }
    for (const problem of problems) {
      this.add("network.peers", "warn", `${problem} ${NetworkRules.PEER_NOTE}`);
    }
  }

  /**
   * Describe one partner for the report.
   *
   * :param peer: A partner whose URL has no problem.
   * :return: Text such as "ferry_desk → https://partner.example/ferries".
   */
  describePeer(peer) {
    return peer.via ? `${peer.via} → ${peer.url}` : peer.url;
  }

  /**
   * Say what is wrong with one partner URL: a URL string, or a binding in links.json or
   * the network's own links.
   *
   * :param peer: The partner: owner (the calling agent), url and via (the link name, or "").
   * :return: Why the call to the partner cannot work, in whole sentences, or null.
   */
  peerProblem(peer) {
    const named = peer.via ? `"${peer.via}" (${peer.url})` : peer.url;
    let url = null;
    try {
      // "/desk", or a binding such as "./peers/desk/desk", is read against the site's
      // folder, so the checks below still apply to it.
      url = new URL(peer.url, `${this.base}/`);
    } catch (error) {
      return `${peer.owner} calls ${named}, which is not a URL.`;
    }
    // "/name" is a network on this same site (§3.2), so only its name is checked.
    const sameSite = peer.url.startsWith("/");
    if (!sameSite && url.protocol !== "http:" && url.protocol !== "https:") {
      return `${peer.owner} calls ${named}, which is not an http(s) URL.`;
    }
    if (!sameSite && url.protocol === "http:" && !PublicFetch.isLoopback(url)) {
      return `${peer.owner} calls ${named} over http, which browsers block from an https page. Use https.`;
    }
    // The network name is the last part of the path, so a query or "#" leaves it as it is.
    if (!sameSite && url.pathname.endsWith("/")) {
      return `${peer.owner} calls ${named}, which names a folder, not a network. A partner URL ends in the partner's network name, with no "/" at the end.`;
    }
    const file = NetworkRules.fileName(url);
    if (file !== null) {
      return `${peer.owner} calls ${named}, which ends in the file name "${file}". A runtime reads the last part of a partner URL as the network name, so it looks for a network named "${file}". Use the partner's folder plus its network name.`;
    }
    // Loopback is fine while the site itself runs on the developer's computer (§3.3).
    if (!sameSite && PublicFetch.isLoopback(url) && !PublicFetch.isLoopback(new URL(this.base))) {
      return `${peer.owner} calls ${named}, which is on the developer's own computer, so visitors' browsers cannot reach it.`;
    }
    // The reference runtime calls a named partner only at a full URL, and other runtimes
    // may read a binding that is not one in other ways.
    if (peer.via && !NetworkRules.SCHEME.test(peer.url)) {
      return `${peer.owner} calls ${named}, which is not a full URL. The reference runtime calls a partner named in links.json or the network's links only at a full http(s) URL, so it refuses this call. Give the partner's full https network URL.`;
    }
    return null;
  }

  /**
   * Return the last part of a URL's path when it names a JSON or HOCON file.
   *
   * :param url: A URL object.
   * :return: The file name, such as "agent-manifest.json", or null.
   */
  static fileName(url) {
    const segments = url.pathname.split("/");
    const last = segments[segments.length - 1];
    return NetworkRules.FILE_NAME.test(last) ? last : null;
  }

  /**
   * Keep a call from one entry to another entry in this network, for checkReachable.
   *
   * :param owner: The agent or tool that lists the entry.
   * :param name: The agent or tool it lists.
   */
  addCall(owner, name) {
    if (!this.calls.has(owner)) {
      this.calls.set(owner, []);
    }
    this.calls.get(owner).push(name);
  }

  /**
   * Warn about agents that no agent reaches from the front agent, since a run that starts
   * there never runs them. The network still runs, so it is only a warning. A cycle is
   * fine.
   */
  checkReachable() {
    const front = this.entry.front_man;
    const place = this.names.indexOf(front);
    // With no such agent there is nowhere to start, and network.front_agent fails. It also
    // fails when front_man names a tool.
    if (place < 0 || !this.agentNames.includes(front)) {
      return;
    }
    const agents = this.network.config.tools;
    // The loaded network trims names and fills in commondefs, so the front agent is
    // found by its place in the list.
    const name = agents[place].name;
    const reached = this.reachedFrom(name);
    const missed = [];
    for (const agent of agents) {
      if (!reached.has(agent.name)) {
        missed.push(agent.name);
      }
    }
    if (!missed.length) {
      return;
    }
    this.add("network.agents", "warn", this.unreachedMessage(missed, front, name));
  }

  /**
   * Say which agents a run from the front agent never reaches, and why that matters.
   *
   * :param missed: The names of the agents not reached, in file order.
   * :param front: The front agent's name, as the manifest gives it.
   * :param name: The front agent's name in the loaded network.
   * :return: The WARN message.
   */
  unreachedMessage(missed, front, name) {
    const list = missed.join(", ");
    const them = missed.length === 1 ? "it" : "them";
    const start = this.network.findFrontMan();
    // The reference runtime's run is a reason only when it starts at the front agent.
    // runtime.reference warns otherwise.
    if (start !== null && start !== name) {
      return `No agent reaches ${list} from the front agent "${front}", so a run that starts there never runs ${them}. The reference runtime starts at "${start}" instead (see runtime.reference).`;
    }
    const runs = missed.length === 1 ? "runs" : "run";
    return `${list} never ${runs}: no agent reaches ${them} from the front agent "${front}". The reference runtime runs the network without ${them}.`;
  }

  /**
   * Find the agents a run reaches from one agent. Each agent is visited once, so a cycle
   * ends.
   *
   * :param start: The name of the agent the run starts at.
   * :return: A Set of the names reached, start included.
   */
  reachedFrom(start) {
    const reached = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const name = stack.pop();
      for (const next of this.callsFrom(name)) {
        if (!reached.has(next)) {
          reached.add(next);
          stack.push(next);
        }
      }
    }
    return reached;
  }

  /**
   * Name the agents in this network that one agent can call: those in its tools, and
   * those in its args.tools.
   *
   * :param name: The agent's name.
   * :return: The names: those in its tools first, then those in its args.tools.
   */
  callsFrom(name) {
    const calls = [];
    for (const next of this.calls.get(name) || []) {
      calls.push(next);
    }
    const spec = this.network.getAgentSpec(name);
    for (const next of NetworkRules.argsTools(spec)) {
      // neuro-san follows only the names of agents in this network.
      if (typeof next === "string" && this.network.getAgentSpec(next) !== null) {
        calls.push(next);
      }
    }
    return calls;
  }

  /**
   * Return what an agent's args.tools lists. neuro-san reads it as the agents a coded tool
   * may call: a list of names, or a dict whose values are names.
   *
   * :param agent: The agent object, or null.
   * :return: The list's items or the dict's values, or [] for any other value.
   */
  static argsTools(agent) {
    if (!ActionCatalog.isObject(agent) || !ActionCatalog.isObject(agent.args)) {
      return [];
    }
    const tools = agent.args.tools;
    if (Array.isArray(tools)) {
      return tools;
    }
    if (ActionCatalog.isObject(tools)) {
      return Object.values(tools);
    }
    return [];
  }

  /**
   * Check that the agents can use a grounded capability (§6): an MCP server visitors can
   * reach, a site action, coded tools with a declared bundle, or a toolbox tool. One in a
   * tools list counts only when an agent lists it, since neuro-san offers a model only an
   * agent's tools. A site action that the manifest's agentTools list offers counts on its
   * own.
   */
  checkGrounded() {
    const found = [];
    const reachable = [];
    for (const server of this.mcps) {
      if (server.usable && server.byAgent) {
        reachable.push(server.url);
      }
    }
    if (reachable.length) {
      found.push(`MCP: ${reachable.join(", ")}`);
    }
    if (this.agentActions.length) {
      found.push(`site actions named by agents: ${this.agentActions.join(", ")}`);
    }
    for (const list of this.catalog.offered) {
      found.push(`site actions in the manifest's ${list.source}: ${list.names.join(", ")}`);
    }
    const coded = this.codedAgents();
    const listed = [];
    const named = [];
    for (const name of coded) {
      if (this.codedRefs.has(name)) {
        listed.push(name);
        // Only a class name, a string, says which code runs, so only that grounds.
        if (NetworkRules.isNonBlank(this.network.getAgentSpec(name).class)) {
          named.push(name);
        }
      }
    }
    const bundle = this.bundle();
    if (named.length && bundle !== null) {
      found.push(`coded tools ${named.join(", ")} with the bundle ${bundle}`);
    }
    if (this.toolboxRefs.size) {
      found.push(`toolbox tools named by agents: ${this.toolboxNames()}`);
    }
    if (found.length) {
      this.groundedPass = true;
      this.add("network.grounded", "pass", `${found.join("; ")}.`);
      return;
    }
    this.add("network.grounded", "review", this.groundedReview(NetworkRules.codedNote(coded, listed, bundle)));
  }

  /**
   * Count the MCP servers that visitors cannot reach.
   *
   * :return: The count.
   */
  unreachableMcpCount() {
    let count = 0;
    for (const server of this.mcps) {
      if (!server.usable) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Name the toolbox tools that agents list, each with its toolbox when the names differ.
   *
   * :return: The names, joined with commas.
   */
  toolboxNames() {
    const names = [];
    for (const [name, toolbox] of this.toolboxRefs) {
      names.push(name === toolbox ? name : `${name} (${toolbox})`);
    }
    return names.join(", ");
  }

  /**
   * Say why the network's coded tools do not ground it.
   *
   * :param coded: The names of the agents that are coded tools.
   * :param listed: Those of them that some agent lists.
   * :param bundle: The manifest's coded-tool bundle, or null.
   * :return: The sentences, or "" when the network has no coded tools.
   */
  static codedNote(coded, listed, bundle) {
    const sentences = [];
    if (coded.length && !listed.length) {
      const one = coded.length === 1;
      sentences.push(`No agent lists the coded tool${one ? "" : "s"} ${coded.join(", ")}, so the agents cannot call ${one ? "it" : "them"}.`);
    }
    if (coded.length && bundle === null) {
      sentences.push("The network's coded tools need the manifest's coded_tools.bundle (see network.coded_tools).");
    }
    return sentences.join(" ");
  }

  /**
   * Write the review for a network whose files show no grounded capability its agents
   * can use, with what the page check counts.
   *
   * :param codedReason: Why the network's coded tools do not ground it, or "".
   * :return: The message.
   */
  groundedReview(codedReason) {
    const sentences = [];
    if (this.catalog.declaresActions()) {
      sentences.push(`The manifest declares site actions (${this.catalog.describeDeclared()}), but no agent lists one and no agentTools list offers one.`);
    } else {
      sentences.push("Found no MCP server, site action, coded tool or toolbox tool in the public files that the agents can use.");
    }
    const unreachable = this.unreachableMcpCount();
    if (unreachable && unreachable === this.mcps.length) {
      sentences.push("Visitors cannot reach the network's MCP servers (see network.references).");
    } else if (unreachable) {
      sentences.push("Visitors cannot reach some of the network's MCP servers (see network.references).");
    }
    if (this.toolListed.length) {
      sentences.push(`neuro-san offers a model only an agent's tools, so these do not count: ${this.toolListed.join("; ")} (§2).`);
    }
    if (codedReason) {
      sentences.push(codedReason);
    }
    if (this.catalog.declaresActions()) {
      sentences.push("Agents must be able to use at least one grounded capability (§6). The page check settles this: it passes when the page offers one to its agents and an agent calls it.");
    } else {
      sentences.push("Agents must be able to use at least one grounded capability (§6), so a site with none fails. A site can register site actions in its page code alone, so the page check settles this.");
    }
    sentences.push(NetworkRules.GROUNDED_COUNTS);
    if (this.agentCallsPartners) {
      sentences.push(NetworkRules.PARTNER_GROUNDING);
    }
    sentences.push(NetworkRules.RUNTIME_ACTIONS);
    return sentences.join(" ");
  }

  /**
   * Check that every private-context allow rule names its fields, in a form neuro-san
   * reads (§2, §2.1, §3.2).
   */
  checkPrivateContext() {
    const rules = [];
    let ok = true;
    for (const agent of this.network.config.tools) {
      const allow = agent.allow;
      if (allow === null || typeof allow !== "object") {
        continue;
      }
      for (const direction of NetworkRules.SLY_DIRECTIONS) {
        const rule = NetworkRules.slyRule(allow, direction);
        if (rule === null) {
          continue;
        }
        const problem = NetworkRules.ruleProblem(rule.value);
        if (problem !== null) {
          this.add("network.private_context", "fail", `${agent.name}'s ${rule.name} ${problem}`);
          ok = false;
          continue;
        }
        const fields = NetworkRules.allowedFields(rule.value);
        rules.push(`${agent.name} ${rule.label}: ${fields.length ? fields.join(", ") : "none"}`);
      }
    }
    if (!ok) {
      return;
    }
    if (rules.length) {
      this.add("network.private_context", "pass", `Named fields only. ${rules.join("; ")}.`);
      return;
    }
    this.add("network.private_context", "pass", "No agent passes private context to another (deny by default).");
  }

  /**
   * Find an agent's sly_data rule for one direction, as neuro-san reads it. A plain
   * allow.sly_data rule counts as to_downstream, but only when allow.to_downstream has no
   * sly_data key at all: neuro-san reads that key first, and a null there is still its
   * rule (leaf_common field_extractor.py; external_activation_prepper.py).
   *
   * :param allow: The agent's allow block, an object.
   * :param direction: One of SLY_DIRECTIONS.
   * :return: The rule as { name, label, value }, such as name "allow.sly_data" and label
   *   "to_downstream (allow.sly_data)", or null when there is none. A rule set to null is
   *   no rule.
   */
  static slyRule(allow, direction) {
    const block = allow[direction];
    if (ActionCatalog.isObject(block) && Object.hasOwn(block, "sly_data")) {
      if (block.sly_data === null || block.sly_data === undefined) {
        return null;
      }
      return {
        name: `allow.${direction}.sly_data`,
        label: direction,
        value: block.sly_data,
      };
    }
    if (direction !== "to_downstream" || allow.sly_data === null || allow.sly_data === undefined) {
      return null;
    }
    return {
      name: "allow.sly_data",
      label: "to_downstream (allow.sly_data)",
      value: allow.sly_data,
    };
  }

  /**
   * Say why an allow rule's sly_data fails, if it does. neuro-san reads a list of field
   * names, a dict that maps field names to true, false or a new name, or a boolean.
   *
   * :param value: The sly_data value of an allow rule, not null.
   * :return: The rest of the FAIL message, which follows the rule's name, or null when
   *   the rule names its fields.
   */
  static ruleProblem(value) {
    if (value === true) {
      return "is true, which passes every field. Name each field instead (§2.1).";
    }
    if (value === false) {
      return null;
    }
    if (Array.isArray(value)) {
      return NetworkRules.listProblem(value);
    }
    if (ActionCatalog.isObject(value)) {
      return NetworkRules.dictProblem(value);
    }
    const kind = typeof value === "string" ? ", a string" : "";
    return `is ${NetworkRules.show(value)}${kind}. ${NetworkRules.SLY_FORMS} Name each field in a list instead.`;
  }

  /**
   * Say why a list rule fails, if it does.
   *
   * :param value: The rule, a list.
   * :return: The rest of the FAIL message for the first problem, or null.
   */
  static listProblem(value) {
    for (const item of value) {
      if (item === "*") {
        return `is ${NetworkRules.show(value)}. ${NetworkRules.STAR_NOTE}`;
      }
      // neuro-san skips a null item.
      if (item !== null && typeof item !== "string") {
        return `lists ${NetworkRules.show(item)}, which is not a field name. A list holds field names as strings (§2).`;
      }
    }
    return null;
  }

  /**
   * Say why a dict rule fails, if it does.
   *
   * :param value: The rule, a plain object.
   * :return: The rest of the FAIL message for the first problem, or null.
   */
  static dictProblem(value) {
    for (const key of Object.keys(value)) {
      if (key === "*") {
        return `is ${NetworkRules.show(value)}. ${NetworkRules.STAR_NOTE}`;
      }
      const field = value[key];
      if (typeof field !== "boolean" && typeof field !== "string") {
        return `maps "${key}" to ${NetworkRules.show(field)}. A dict maps each field name to true, false or a new name (§2).`;
      }
    }
    return null;
  }

  /**
   * Name the fields an allow rule passes. The rule has no problem that ruleProblem finds.
   *
   * :param value: The sly_data value: false, a list or a dict.
   * :return: The fields, in the rule's order. A renamed field reads like
   *   "user_id as customer_id".
   */
  static allowedFields(value) {
    const fields = [];
    if (Array.isArray(value)) {
      for (const item of value) {
        // neuro-san skips a null item.
        if (typeof item === "string") {
          fields.push(item);
        }
      }
      return fields;
    }
    if (ActionCatalog.isObject(value)) {
      for (const key of Object.keys(value)) {
        // A field set to false does not pass.
        if (value[key] === true) {
          fields.push(key);
        } else if (typeof value[key] === "string") {
          fields.push(`${key} as ${value[key]}`);
        }
      }
    }
    return fields;
  }

  /**
   * Check that coded tools come with a bundle the manifest declares (§2.2, §5).
   */
  checkCodedTools() {
    const coded = this.codedAgents();
    if (!coded.length) {
      this.add("network.coded_tools", "pass", "No coded tools.");
      return;
    }
    const bundle = this.bundle();
    if (bundle === null) {
      this.add("network.coded_tools", "warn", `Coded tools (class): ${coded.join(", ")}, but the manifest declares no coded_tools.bundle, so a runtime has no code to run them with.`);
      return;
    }
    this.add("network.coded_tools", "pass", `Coded tools ${coded.join(", ")} use the bundle ${bundle}.`);
  }

  /**
   * Name the coded tools: the entries with a "class", as the reference runtime sorts them.
   *
   * :return: The tools' names, in file order.
   */
  codedAgents() {
    const coded = [];
    for (const agent of this.network.config.tools) {
      if (agent.class) {
        coded.push(agent.name);
      }
    }
    return coded;
  }

  /**
   * Return the coded-tool bundle the manifest declares.
   *
   * :return: coded_tools.bundle when it is a string that is not blank, else null.
   */
  bundle() {
    const tools = this.manifest.coded_tools;
    const bundle = tools !== null && typeof tools === "object" ? tools.bundle : null;
    return typeof bundle === "string" && bundle.trim() ? bundle : null;
  }

  /**
   * Report, as warnings only, what the reference runtime would refuse or do differently.
   * It always adds at least one finding.
   */
  checkReferenceRuntime() {
    let errors = [];
    try {
      errors = validateNetwork(this.network).errors;
    } catch (error) {
      errors = [error.message];
    }
    const warnings = [];
    if (errors.length) {
      warnings.push(NetworkRules.runtimeMessage(errors, this.actionRefs, this.linkRefs));
    }
    const front = this.network.findFrontMan();
    const wanted = this.entry.front_man;
    // The loaded network trims names, so compare with the front agent's loaded name.
    const place = this.names.indexOf(wanted);
    const loaded = place < 0 ? wanted : this.network.config.tools[place].name;
    const startsAtFront = front === null || front === loaded;
    if (!startsAtFront) {
      const where = this.frontReason(front);
      if (this.agentNames.includes(wanted)) {
        warnings.push(`The reference runtime starts at "${front}", ${where}, not at front_man "${wanted}". Put the front agent first.`);
      } else {
        warnings.push(`The reference runtime starts at "${front}", ${where}, because front_man "${wanted}" is not an agent in the network.`);
      }
    }
    if (!NetworkRules.nameFitsUrl(this.entry.name)) {
      warnings.push(`A URL changes the network name "${this.entry.name}". Sites carry their own copies of the runtime, and a partner whose runtime compares the name as it appears in the URL cannot reach this network. Use only ASCII letters, digits, "-", "_" and "." in network names.`);
    }
    for (const message of this.toolWarnings()) {
      warnings.push(message);
    }
    if (!errors.length && startsAtFront) {
      // This says only that the network loads and where it starts. Next to a warning
      // it is a fact, not a pass.
      this.add("runtime.reference", warnings.length ? "info" : "pass", "The reference runtime loads it and starts at the front agent.");
    }
    for (const message of warnings) {
      this.add("runtime.reference", "warn", message);
    }
  }

  /**
   * Say which tools and site actions the reference runtime would not handle as the files mean.
   *
   * :return: One message for each problem found.
   */
  toolWarnings() {
    const messages = [];
    const skipped = [];
    for (const list of this.catalog.offeredOnlyElsewhere()) {
      skipped.push(`${list.names.join(", ")} (from ${list.source})`);
    }
    if (skipped.length) {
      messages.push(`The reference runtime gives agents tools only for the actions in the manifest's actions.agentTools, so it would not give them ${skipped.join("; ")}.`);
    }
    // runner.js matches each action's name against the list's items, so an object never matches.
    const objects = this.catalog.referenceObjectNames();
    if (objects.length) {
      messages.push(`The reference runtime reads only names written as strings in actions.agentTools, so it would not give agents these actions written as objects: ${objects.join(", ")}.`);
    }
    for (const message of this.mcpPolicyWarnings()) {
      messages.push(message);
    }
    return messages;
  }

  /**
   * Say which MCP servers the reference runtime's peer policy refuses. It checks every MCP
   * url an agent lists before it lists the server's tools, so the agent then fails when
   * it runs.
   *
   * :return: One message for each agent and url that the policy refuses.
   */
  mcpPolicyWarnings() {
    const messages = [];
    const seen = new Set();
    for (const server of this.mcps) {
      const key = `${server.owner}\n${server.url}`;
      // A server visitors cannot reach has its own warning, which comes first. The
      // reference runtime contacts only the servers an agent lists, so it refuses no other.
      if (!server.usable || !server.byAgent || seen.has(key) || NetworkRules.peerPolicyAllows(server.url, this.manifest)) {
        continue;
      }
      seen.add(key);
      messages.push(this.mcpPolicyMessage(server));
    }
    return messages;
  }

  /**
   * Say whether the reference runtime's peer policy lets an agent contact a URL.
   *
   * :param url: The URL as the network lists it.
   * :param manifest: The parsed manifest.
   * :return: True when the policy allows it.
   */
  static peerPolicyAllows(url, manifest) {
    try {
      // Origins a visitor links at run time are not in the files, so the set is empty.
      return manifestAllowsPeer(url, manifest, new Set());
    } catch (error) {
      // It throws on an allowed_peers that is not a list, and then contacts nothing.
      return false;
    }
  }

  /**
   * Say why the reference runtime's peer policy refuses an MCP server, and how to fix it.
   *
   * :param server: The MCP server: owner and url.
   * :return: The message.
   */
  mcpPolicyMessage(server) {
    if (!NetworkRules.SCHEME.test(server.url.trim())) {
      return `${server.owner} lists the MCP server "${server.url}" by a path. The reference runtime contacts an MCP server only at a full URL, even with an open peer policy, so it refuses this one and ${server.owner} fails when it runs. Use the full https URL, and add its origin to allowed_peers.`;
    }
    // Every server that reaches here parsed as a URL in mcpReachWarning.
    const origin = new URL(server.url.trim()).origin;
    const fails = `so the reference runtime refuses it and ${server.owner} fails when it runs`;
    const policy = this.manifest.peer_policy || this.manifest.web_policy;
    if (policy !== null && typeof policy === "object" && policy.mode === "open") {
      return `${server.owner} lists the MCP server "${server.url}", but the peer policy denies ${origin}, ${fails}.`;
    }
    return `${server.owner} lists the MCP server "${server.url}", but allowed_peers does not list ${origin}, ${fails}. Add "${origin}" to allowed_peers.`;
  }

  /**
   * Say whether a network name stays the same as the last part of a URL. A runtime that
   * reads that part as written, without decoding it, looks for exactly that name.
   *
   * :param name: The network name.
   * :return: True when a partner's URL can carry the name unchanged.
   */
  static nameFitsUrl(name) {
    if (name.includes("/")) {
      return false;
    }
    let url = null;
    try {
      url = new URL(`https://partner.example/agents/${name}`);
    } catch (error) {
      return false;
    }
    // A URL encodes a space or a non-ASCII letter, drops "." and "..", and reads "?" and
    // "#" as the start of a query or fragment.
    return url.pathname === `/agents/${name}` && url.search === "" && url.hash === "";
  }

  /**
   * Say why the reference runtime starts at an agent.
   *
   * :param front: The agent the reference runtime starts at.
   * :return: Words such as "the first agent with instructions".
   */
  frontReason(front) {
    const spec = this.network.getAgentSpec(front);
    // The runtime starts at the first agent with instructions that is not a coded or
    // toolbox tool. With none, it takes the first agent in the file.
    if (spec !== null && spec.instructions && !spec.class && !spec.toolbox) {
      return "the first agent with instructions";
    }
    if (spec !== null && NetworkRules.isTool(spec)) {
      return "the first entry in the file, which is a tool";
    }
    return "the first agent in the file";
  }

  /**
   * Summarize the reference runtime's validation errors in one message.
   *
   * :param errors: The runtime's error messages.
   * :param actionRefs: The tool names accepted as site actions.
   * :param linkRefs: The tool names bound to partners.
   * :return: The message, with a hint for each kind of missing tool it knows.
   */
  static runtimeMessage(errors, actionRefs, linkRefs) {
    const shown = errors.slice(0, NetworkRules.RUNTIME_ERRORS_SHOWN);
    let message = `Sites that use the reference runtime cannot load this network. It reports: ${shown.join(" ")}`;
    if (errors.length > shown.length) {
      message += ` And ${errors.length - shown.length} more.`;
    }
    // Sets, so many errors and many names take time in proportion to their count.
    const actions = new Set(actionRefs);
    const links = new Set(linkRefs);
    let action = false;
    let link = false;
    for (const error of errors) {
      const match = NetworkRules.MISSING_TOOL.exec(String(error));
      if (match === null) {
        continue;
      }
      action = action || actions.has(match[1]);
      link = link || links.has(match[1]);
    }
    if (action) {
      message += " It offers the site actions in the manifest's actions.agentTools as website_<name> tools. List none, and every agent gets every action. Or list each one an agent calls as website_<name>, with a toolbox entry such as {\"name\": \"website_<name>\", \"toolbox\": \"website_<name>\"}, which the skill's build adds.";
    }
    if (link) {
      message += " A partner named in links.json also needs that name in the network's link_slots.";
    }
    return message;
  }

  /**
   * Turn a name into the tool name the reference runtime offers a model. This is a copy of
   * safeName in runtime/runner.js:30-32, so the file check reads no more runtime files.
   *
   * :param name: The name, such as an agent's name or a partner's network path.
   * :return: The name with each character but a letter, digit or "_" written as "_", with
   *   no leading "_", at most 60 characters, or "tool" when nothing is left.
   */
  static safeName(name) {
    return name.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "").slice(0, 60) || "tool";
  }

  /**
   * Return what the page check needs to know about this network (NetworkFacts). Call it
   * after check().
   *
   * :return: name, frontMan, hoconUrl, maxSteps, cruse, grounded, agents, partnerUrls,
   *   mcpUrls and modelNames; or null when the network was not loaded.
   */
  facts() {
    if (this.network === null) {
      return null;
    }
    // The loaded network keeps the file's order, so the raw and loaded entries line up
    // (runtime/kernel.js:142-178).
    const raw = this.config.tools;
    const loaded = this.network.config.tools;
    const agents = [];
    for (let index = 0; index < loaded.length; index += 1) {
      agents.push(this.agentFacts(raw[index], loaded[index]));
    }
    return {
      name: this.entry.name,
      frontMan: this.entry.front_man,
      hoconUrl: NetworkRules.runtimeUrl(this.base, this.entry.hocon),
      maxSteps: NetworkRules.stepsOf(this.network.config.max_steps),
      cruse: Boolean(this.network.config.cruse),
      grounded: this.groundedPass,
      agents: agents,
      partnerUrls: this.partnerUrls(),
      mcpUrls: this.mcpFacts(),
      modelNames: this.modelNames(),
    };
  }

  /**
   * Return what the page check needs to know about one entry of the network's tools.
   *
   * :param rawAgent: The entry as the file has it.
   * :param agent: The same entry in the loaded network, with names trimmed, commondefs
   *   filled in and the network's defaults pushed down.
   * :return: name, safeName, kind ("agent", "coded" or "toolbox"), instructions (the
   *   file's text), expanded (after commondefs), maxSteps and tools (one ToolRefFacts per
   *   entry of its tools, in order).
   */
  agentFacts(rawAgent, agent) {
    let kind = "agent";
    if (NetworkRules.isToolboxTool(agent)) {
      kind = "toolbox";
    } else if (NetworkRules.isTool(agent)) {
      kind = "coded";
    }
    const tools = [];
    if (Array.isArray(agent.tools)) {
      for (const ref of agent.tools) {
        tools.push(this.refFacts(ref));
      }
    }
    return {
      name: agent.name,
      safeName: NetworkRules.safeName(agent.name),
      kind: kind,
      instructions: typeof rawAgent.instructions === "string" ? rawAgent.instructions : "",
      expanded: typeof agent.instructions === "string" ? agent.instructions : "",
      maxSteps: NetworkRules.stepsOf(agent.max_steps),
      tools: tools,
    };
  }

  /**
   * Read a max_steps value the way the page check plans with it.
   *
   * :param value: A max_steps value from the loaded network.
   * :return: The value when it is a positive integer, else DEFAULT_MAX_STEPS.
   */
  static stepsOf(value) {
    return Number.isInteger(value) && value > 0 ? value : NetworkRules.DEFAULT_MAX_STEPS;
  }

  /**
   * Classify one entry of an agent's tools as checkReference does, and name the tool the
   * reference runtime offers for it.
   *
   * :param ref: The entry, such as a name, a URL or an MCP descriptor.
   * :return: ref (the entry as written, or an MCP descriptor's url), kind ("agent",
   *   "coded", "toolbox", "action", "mcp", "partner", "link" or "unknown") and toolName
   *   (the offered name, or null for an MCP server or an entry nothing can call).
   */
  refFacts(ref) {
    const kind = this.network.classifyTool(ref).kind;
    if (kind === "mcp") {
      return NetworkRules.mcpRefFacts(ref);
    }
    if (kind === "remote") {
      return NetworkRules.refFact(ref, "partner", this.remoteToolName(ref));
    }
    if (kind === "toolbox") {
      // A toolbox named with a site-action prefix gives the agents that site action.
      const spec = this.network.getAgentSpec(ref);
      const toolKind = ActionCatalog.isPrefixed(spec.toolbox) ? "action" : "toolbox";
      return NetworkRules.refFact(ref, toolKind, NetworkRules.safeName(ref));
    }
    if (kind === "coded" || kind === "agent") {
      return NetworkRules.refFact(ref, kind, NetworkRules.safeName(ref));
    }
    // A name bound in links.json or the network's links calls that partner.
    if (this.boundUrl(ref) !== null) {
      return NetworkRules.refFact(ref, "partner", NetworkRules.safeName(ref));
    }
    if (kind === "link") {
      return NetworkRules.refFact(ref, "link", NetworkRules.safeName(ref));
    }
    if (ActionCatalog.isPrefixed(ref) || this.catalog.knows(ref)) {
      return NetworkRules.refFact(ref, "action", NetworkRules.actionToolName(ref));
    }
    return NetworkRules.refFact(ref, "unknown", null);
  }

  /**
   * Make one ToolRefFacts.
   *
   * :param ref: The entry as written, or an MCP descriptor's url.
   * :param kind: The entry's kind.
   * :param toolName: The name the reference runtime offers, or null.
   * :return: ref, kind and toolName.
   */
  static refFact(ref, kind, toolName) {
    return {
      ref: ref,
      kind: kind,
      toolName: toolName,
    };
  }

  /**
   * Classify an entry the reference runtime reads as an MCP server.
   *
   * :param ref: A URL with /mcp, or an entry that is not a string.
   * :return: A ToolRefFacts of kind "mcp", or of kind "unknown", with the entry written
   *   as JSON, when it is not an MCP descriptor with a usable url.
   */
  static mcpRefFacts(ref) {
    if (typeof ref === "string") {
      return NetworkRules.refFact(ref, "mcp", null);
    }
    if (ActionCatalog.isObject(ref) && NetworkRules.descriptorProblem("", ref) === null) {
      return NetworkRules.refFact(ref.url, "mcp", null);
    }
    return NetworkRules.refFact(NetworkRules.show(ref), "unknown", null);
  }

  /**
   * Name the tool the reference runtime offers for a partner network URL: its path
   * without the leading "/", made safe (runtime/runner.js:216).
   *
   * :param ref: A full http(s) URL, or "/name" for a network on this site.
   * :return: The tool name, or null when the URL cannot be read, since the reference
   *   runtime then offers no tool.
   */
  remoteToolName(ref) {
    try {
      return NetworkRules.safeName(parseExternalAgent(ref, this.base).agentName);
    } catch (error) {
      return null;
    }
  }

  /**
   * Name the tool the reference runtime offers for a site action an agent names: the
   * action's name after website_, without the prefix the agent wrote (runtime/runner.js:259).
   *
   * :param ref: The name, such as "action:save_note" or a name the manifest declares.
   * :return: The tool name, such as "website_save_note".
   */
  static actionToolName(ref) {
    for (const prefix of ActionCatalog.PREFIXES) {
      if (ref.startsWith(prefix) && ref.length > prefix.length) {
        return `website_${ref.slice(prefix.length)}`;
      }
    }
    return `website_${ref}`;
  }

  /**
   * List the partner network URLs this network names, each absolute as the reference
   * runtime reads it: "/name" under the site's folder, a full URL as it is.
   *
   * :return: The URLs, each once, sorted. One that cannot be read as a URL is left out.
   */
  partnerUrls() {
    const urls = new Set();
    for (const peer of this.peers) {
      const url = NetworkRules.runtimeUrl(this.base, peer.url.trim());
      if (url !== null) {
        urls.add(url);
      }
    }
    return Array.from(urls).sort();
  }

  /**
   * Resolve a path or URL against the site's folder as the reference runtime does: a full
   * http(s) URL as it is, and anything else added to the folder (runtime/remote.js:23-26).
   *
   * :param base: The site's folder, no trailing "/".
   * :param value: The path or URL, such as "./harbor.network.json" or "/ferries".
   * :return: The absolute URL, written as new URL() writes it, or null when it is not a URL.
   */
  static runtimeUrl(base, value) {
    try {
      return new URL(resolveUrl(base, value)).href;
    } catch (error) {
      return null;
    }
  }

  /**
   * List the MCP servers this network's entries name, for the page check.
   *
   * :return: One {owner, url, byAgent, usable} per server listed, in order. url is
   *   absolute against the site's folder, as a browser on the site's page reads it; one
   *   that is not a URL stays as written.
   */
  mcpFacts() {
    const servers = [];
    for (const server of this.mcps) {
      let url = server.url;
      try {
        url = new URL(server.url.trim(), `${this.base}/`).href;
      } catch (error) {
        url = server.url;
      }
      servers.push({
        owner: server.owner,
        url: url,
        byAgent: server.byAgent,
        usable: server.usable,
      });
    }
    return servers;
  }

  /**
   * List the model names the network and its agents set in llm_config, as the loaded
   * network has them, so with commondefs filled in.
   *
   * :return: The names, each once, sorted.
   */
  modelNames() {
    const names = new Set();
    NetworkRules.addModelName(names, this.network.config.llm_config);
    for (const agent of this.network.config.tools) {
      NetworkRules.addModelName(names, agent.llm_config);
    }
    return Array.from(names).sort();
  }

  /**
   * Add an llm_config's model_name to a set, when it names one.
   *
   * :param names: The set of names.
   * :param llmConfig: An llm_config value, which may be missing or not an object.
   */
  static addModelName(names, llmConfig) {
    if (ActionCatalog.isObject(llmConfig) && typeof llmConfig.model_name === "string" && llmConfig.model_name.trim()) {
      names.add(llmConfig.model_name.trim());
    }
  }
}
