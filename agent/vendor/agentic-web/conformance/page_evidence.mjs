// Records what the page check saw, masked, and writes the evidence file.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PageRules } from "./page_rules.mjs";
import { Report } from "./report.mjs";
import { SecretScan } from "./secret_scan.mjs";

/**
 * Records one site's page check and writes it as the evidence file
 * (sites/row-NNNN.page.json): the tries and their visits, each visit's requests, model
 * requests, tool calls and questions, the real request's outcome, and the scripts the
 * page loaded with their SHA-256.
 *
 * Every string is masked when it is recorded and again when the file is built: the
 * check's fake keys become "<fake key>", the runner's keys go through the given masker,
 * and Report.shown() masks other keys and escapes control characters. Key values never
 * enter the evidence. A key the page sent a provider of its own is kept only as a
 * SHA-256 digest in memory, to trace the script or answer it came from, and those bodies
 * leave only digests of their key-shaped strings and long tokens, in memory too.
 *
 * The request gate, the real exchange and the page driver call the methods below;
 * callers never build evidence objects themselves. PageRules reads only the file.
 */
export class PageEvidence {
  /**
   * The evidence file's version.
   */
  static VERSION = 1;

  /**
   * The most characters kept of a question's text, a console entry or a short note.
   */
  static MAX_QUOTE = 500;

  /**
   * The most characters kept of a tool's result.
   */
  static MAX_RESULT = 400;

  /**
   * The most console entries kept per visit.
   */
  static MAX_CONSOLE = 20;

  /**
   * The most scripts and documents listed for a site.
   */
  static MAX_SCRIPTS = 200;

  /**
   * The largest body read and hashed; larger ones are listed without a hash.
   */
  static MAX_SCRIPT_BYTES = 5242880;

  /**
   * What a fake key is replaced with.
   */
  static FAKE = "<fake key>";

  /**
   * The most entries kept in each list of a visit, so a page that floods requests can't
   * fill the memory. Requests that any rule reads are kept past it.
   */
  static MAX_ENTRIES = 5000;

  /**
   * The most initiator origins kept for a request.
   */
  static MAX_INITIATORS = 10;

  /**
   * The most call frames read from one initiator stack, async parents included.
   */
  static MAX_FRAMES = 200;

  /**
   * The most async parents followed in one initiator stack.
   */
  static MAX_PARENTS = 32;

  /**
   * The most argument values kept for a call.
   */
  static MAX_VALUES = 50;

  /**
   * The most characters kept of a button, a body key or an argument value.
   */
  static MAX_SHORT = 200;

  /**
   * The most characters kept of a URL or a path, such as a long query or a data: URL.
   */
  static MAX_URL = 2048;

  /**
   * The most buttons kept for a question.
   */
  static MAX_BUTTONS = 30;

  /**
   * The most top-level body keys kept for an unreadable model request.
   */
  static MAX_BODY_KEYS = 20;

  /**
   * The most tool results, and the most tool calls, listed for one model request.
   */
  static MAX_RESULTS_IN = 50;

  /**
   * How deep masking walks a value; deeper parts become null.
   */
  static MAX_DEPTH = 64;

  /**
   * The time limit for reading one response body, in milliseconds.
   */
  static BODY_LIMIT_MS = 10000;

  /**
   * The methods that make a request a write.
   */
  static WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

  /**
   * Resource types whose bodies are hashed into scripts.
   */
  static HASHED_TYPES = ["Script", "Document"];

  /**
   * Resource types whose answers from the site's own origin are searched for keys.
   */
  static FETCHED_TYPES = ["XHR", "Fetch"];

  /**
   * The limits a script step names when they made it a text answer (ScriptStep.stop).
   */
  static STOPS = ["max-steps", "request-limit", "no-tool-call"];

  /**
   * A run of the characters keys and bearer tokens are made of, at least MIN_TOKEN long.
   */
  static TOKEN_RUN = /[A-Za-z0-9._~+/=-]{20,}/g;

  /**
   * A part of a run that ends at its "=" padding, such as "key=" and "VALUE" in
   * "key=VALUE".
   */
  static TOKEN_PIECE = /[A-Za-z0-9._~+/-]+=*/g;

  /**
   * The shortest token kept to trace a key.
   */
  static MIN_TOKEN = 20;

  /**
   * The longest token kept to trace a key.
   */
  static MAX_TOKEN = 512;

  /**
   * The most new token digests kept from one body.
   */
  static MAX_BODY_TOKENS = 10000;

  /**
   * The most new token digests kept in one visit.
   */
  static MAX_VISIT_TOKENS = 30000;

  /**
   * The most token digests worked out for one body, kept or already known, so a body full
   * of known tokens costs little.
   */
  static MAX_BODY_DIGESTS = 20000;

  /**
   * The most other scripts or documents of its own visit kept for one token.
   */
  static MAX_TOKEN_PLACES = 8;

  /**
   * The most notes one visit keeps of a token found again in another script or document
   * of that visit.
   */
  static MAX_SHARED_TOKENS = 10000;

  /**
   * Start the evidence for one site.
   *
   * :param facts: The SiteFacts (or a FactsSummary); a FactsSummary is kept, with no
   *   instruction text.
   * :param options: { now, maskKeys, run, providerOrigins, providers }: now is the clock
   *   in epoch milliseconds (default Date.now); maskKeys is keys.mask bound to the
   *   KeyVault; run is { batch, localSite, scriptedOnly }; providerOrigins is
   *   KeyVault.providerOrigins(); providers lists { id, name, variable } (or KeyVault
   *   status() rows) so messages can name each provider and its key variable.
   */
  constructor(facts, options = {}) {
    const given = options !== null && typeof options === "object" ? options : {};
    this.facts = PageEvidence.summary(facts);
    this.clock = typeof given.now === "function" ? given.now : Date.now;
    this.maskKeys = typeof given.maskKeys === "function" ? given.maskKeys : PageEvidence.same;
    const run = given.run !== null && typeof given.run === "object" ? given.run : {};
    this.run = {
      batch: run.batch === true,
      localSite: run.localSite === true,
      scriptedOnly: run.scriptedOnly === true,
    };
    this.providerOrigins = PageEvidence.strings(given.providerOrigins);
    this.providers = PageEvidence.providerList(given.providers);
    this.chrome = "";
    this.path = null;
    this.tryList = [];
    this.realList = [];
    this.real = null;
    this.scriptList = [];
    this.scriptIndex = new Map();
    this.scriptsOver = 0;
    // Digests of key-shaped strings and long tokens: in scripts and documents, and in the
    // site's answers. Each maps to the body it was first found in.
    this.scriptKeys = new Map();
    this.fetchedKeys = new Map();
    // Script and document digests also found in another visit, so they are no token the
    // site makes for each visit.
    this.seenAgain = new Set();
    // For a script or document digest found again in another resource of its first visit,
    // the places of those other bodies.
    this.alsoIn = new Map();
    // The visits in which each script or document (a digest of its origin and path) was
    // read in full.
    this.fullReads = new Map();
    // Each own key's digest and whether it has the shape of a provider's key.
    this.ownDigests = new Map();
    // The visits each own key's digest was sent in.
    this.sentVisits = new Map();
    // How many visits have begun, so each body is tied to the visit it came in.
    this.visitCount = 0;
    this.fakes = [];
    this.pending = new Set();
    this.currentTry = null;
    this.tryStarted = this.clock();
    this.visit = null;
    this.lastVisit = null;
    this.realMode = false;
    this.started = this.clock();
    this.model = null;
    this.resetVisitState();
  }

  /**
   * Return text unchanged: the runner's key masker when none is given.
   *
   * :param text: The text.
   * :return: The same text.
   */
  static same(text) {
    return text;
  }

  /**
   * Give the SHA-256 digest the evidence uses for a key value: lower-case hex of its
   * UTF-8 bytes. The request gate gives own credentials' digests the same way.
   *
   * :param text: The value.
   * :return: The digest.
   */
  static digest(text) {
    return createHash("sha256").update(String(text), "utf8").digest("hex");
  }

  /**
   * Build the FactsSummary kept in the evidence file: SiteFacts without any
   * instruction text, so PageRules can be run again from a saved file.
   *
   * :param facts: SiteFacts or a FactsSummary.
   * :return: The FactsSummary.
   */
  static summary(facts) {
    const given = facts !== null && typeof facts === "object" ? facts : {};
    const networks = [];
    for (const network of PageEvidence.listOf(given.networks)) {
      const agents = [];
      for (const agent of PageEvidence.listOf(network.agents)) {
        const tools = [];
        for (const tool of PageEvidence.listOf(agent.tools)) {
          tools.push({
            ref: tool.ref,
            kind: tool.kind,
            toolName: tool.toolName === undefined ? null : tool.toolName,
          });
        }
        agents.push({
          name: agent.name,
          safeName: agent.safeName,
          kind: agent.kind,
          maxSteps: agent.maxSteps,
          tools: tools,
        });
      }
      networks.push({
        name: network.name,
        frontMan: network.frontMan,
        maxSteps: network.maxSteps,
        grounded: network.grounded === true,
        agents: agents,
      });
    }
    const labels = [];
    for (const label of PageEvidence.listOf(given.labels)) {
      labels.push({
        name: label.name,
        effect: label.effect,
        source: label.source,
      });
    }
    const mcpUrls = [];
    for (const mcp of PageEvidence.listOf(given.mcpUrls)) {
      mcpUrls.push({
        owner: mcp.owner,
        url: mcp.url,
        byAgent: mcp.byAgent === true,
        usable: mcp.usable === true,
      });
    }
    const reviews = [];
    for (const review of PageEvidence.listOf(given.reviews)) {
      reviews.push({
        check: review.check,
        message: review.message,
      });
    }
    const router = given.router !== null && typeof given.router === "object" ? given.router : {};
    return {
      url: given.url === undefined ? null : given.url,
      pageUrl: given.pageUrl === undefined ? null : given.pageUrl,
      siteOrigin: given.siteOrigin === undefined ? null : given.siteOrigin,
      siteOnLoopback: given.siteOnLoopback === true,
      layer1Result: given.layer1Result === undefined ? null : given.layer1Result,
      router: {
        baseUrl: router.baseUrl === undefined ? null : router.baseUrl,
        baseUrlAbsolute: router.baseUrlAbsolute === undefined ? null : router.baseUrlAbsolute,
        byokRouter: router.byokRouter === undefined ? null : router.byokRouter,
        byokRouterAbsolute: router.byokRouterAbsolute === undefined ? null : router.byokRouterAbsolute,
        mock: router.mock === true,
        publisherFunded: router.publisherFunded === true,
      },
      networks: networks,
      labels: labels,
      declaredActions: PageEvidence.strings(given.declaredActions),
      partnerOrigins: PageEvidence.strings(given.partnerOrigins),
      partnerToolNames: PageEvidence.strings(given.partnerToolNames),
      mcpUrls: mcpUrls,
      modelNames: PageEvidence.strings(given.modelNames),
      reviews: reviews,
      filesGrounded: given.filesGrounded === true,
    };
  }

  /**
   * Give milliseconds since the current visit began (or since the evidence was made,
   * before any visit), on the check's own clock.
   *
   * :return: The milliseconds.
   */
  now() {
    return this.clock() - this.started;
  }

  /**
   * Add a fake key the check typed, so every string replaces it with FAKE. Its
   * URL-encoded and base64 forms are replaced too.
   *
   * :param fake: The fake key, or null on the no-key path.
   */
  addFakeKey(fake) {
    if (typeof fake !== "string" || fake === "") {
      return;
    }
    const base64 = Buffer.from(fake, "utf8").toString("base64");
    const forms = [
      fake,
      encodeURIComponent(fake),
      base64,
      base64.replace(/=+$/, ""),
      Buffer.from(fake, "utf8").toString("base64url"),
    ];
    for (const form of forms) {
      if (form !== "" && !this.fakes.includes(form)) {
        this.fakes.push(form);
      }
    }
    // Longer forms first, so no form is cut by a shorter one inside it.
    this.fakes.sort(PageEvidence.longerFirst);
  }

  /**
   * Order texts longest first.
   *
   * :param left: A text.
   * :param right: Another text.
   * :return: A sort order number.
   */
  static longerFirst(left, right) {
    return right.length - left.length;
  }

  /**
   * Mask a text for the evidence: fake keys to FAKE, then the runner's keys, then
   * Report.shown() (other keys masked, control characters escaped).
   *
   * :param text: The text, which may hold a site's text.
   * :return: The masked text.
   */
  mask(text) {
    let value = text === null || text === undefined ? "" : String(text);
    for (const form of this.fakes) {
      value = value.replaceAll(form, PageEvidence.FAKE);
    }
    value = String(this.maskKeys(value));
    return Report.shown(value);
  }

  /**
   * Mask a text, keeping null and undefined as null.
   *
   * :param text: The text or null.
   * :return: The masked text, or null.
   */
  maskOrNull(text) {
    return text === null || text === undefined ? null : this.mask(text);
  }

  /**
   * Mask a URL or path and cut it to MAX_URL characters. It is cut after masking, so no
   * part of a key is left.
   *
   * :param url: The URL or path, or null.
   * :return: The masked URL, or null.
   */
  maskUrl(url) {
    return url === null || url === undefined ? null : PageEvidence.cut(this.mask(url), PageEvidence.MAX_URL);
  }

  /**
   * Copy a value with every string and object key masked.
   *
   * :param value: Any JSON-like value.
   * :param depth: How deep this value is.
   * :return: The masked copy.
   */
  deepMask(value, depth = 0) {
    if (typeof value === "string") {
      return this.mask(value);
    }
    if (value === null || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    if (typeof value !== "object" || depth >= PageEvidence.MAX_DEPTH) {
      return null;
    }
    if (Array.isArray(value)) {
      const items = [];
      for (const item of value) {
        items.push(this.deepMask(item, depth + 1));
      }
      return items;
    }
    const copy = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined || typeof item === "function") {
        continue;
      }
      copy[this.mask(key)] = this.deepMask(item, depth + 1);
    }
    return copy;
  }

  /**
   * Start a try: a fresh Chrome.
   *
   * :param n: The try's number, from 1. A crashed try's rerun keeps its number.
   * :param chrome: The Chrome version, such as "Chrome/158.0.8127.108".
   */
  beginTry(n, chrome) {
    if (this.visit !== null) {
      this.endVisit();
    }
    this.realMode = false;
    if (typeof chrome === "string" && chrome !== "") {
      this.chrome = this.mask(chrome);
    }
    // A try that never ends stays "error": it did not finish.
    this.currentTry = {
      try: typeof n === "number" ? n : this.tryList.length + 1,
      chrome: typeof chrome === "string" ? this.mask(chrome) : this.chrome,
      outcome: "error",
      detail: null,
      visits: [],
      ms: 0,
    };
    this.tryStarted = this.clock();
    this.tryList.push(this.currentTry);
  }

  /**
   * End the current try, and trace each key of its own the page sent, now that every
   * script has loaded.
   *
   * :param outcome: "finished", "crashed", "hung", "time-limit", "down", "refused",
   *   "challenge", "signin" or "error".
   * :param detail: Words about the outcome, or null.
   */
  endTry(outcome, detail) {
    if (this.currentTry === null) {
      return;
    }
    if (this.visit !== null) {
      this.endVisit();
    }
    this.currentTry.outcome = typeof outcome === "string" ? outcome : "finished";
    this.currentTry.detail = this.maskOrNull(detail);
    this.currentTry.ms = this.clock() - this.tryStarted;
    this.traceVisits(this.currentTry.visits);
    this.currentTry = null;
  }

  /**
   * Start a visit: a browser context that opens the page.
   *
   * :param meta: { visit, mode, pageUrl, key, planned, provider, model }: mode is
   *   "scripted" or "real" (after addRealVisit(), real unless it says scripted); key is
   *   { planned, provider }, or planned and provider are given alone; model is the visit's
   *   ScriptedModel, whose classify() and proposals() describe offered tools.
   */
  beginVisit(meta) {
    if (this.visit !== null) {
      this.endVisit();
    }
    const given = meta !== null && typeof meta === "object" ? meta : {};
    const real = given.mode === "real" || (this.realMode && given.mode !== "scripted");
    if (!real && this.currentTry === null) {
      this.beginTry(this.tryList.length + 1, this.chrome);
    }
    const list = real ? this.realList : this.currentTry.visits;
    this.started = this.clock();
    this.visitCount += 1;
    this.resetVisitState();
    this.model = given.model !== null && typeof given.model === "object" ? given.model : null;
    const key = given.key !== null && typeof given.key === "object" ? given.key : {};
    const planned = key.planned === undefined ? given.planned : key.planned;
    const provider = key.provider === undefined ? given.provider : key.provider;
    this.visit = {
      visit: typeof given.visit === "number" ? given.visit : list.length + 1,
      mode: real ? "real" : "scripted",
      startedAt: this.started,
      ms: 0,
      pageUrl: this.maskUrl(given.pageUrl === undefined ? this.facts.pageUrl : given.pageUrl),
      finalUrl: null,
      mainStatus: null,
      load: "ok",
      loadDetail: null,
      layout: null,
      key: {
        planned: planned === undefined ? null : planned,
        provider: provider === undefined ? null : provider,
        fieldFound: false,
        where: null,
        typed: false,
        saved: false,
        note: null,
      },
      start: {
        mode: null,
        element: null,
        searched: [],
        found: [],
        screenshot: null,
        phoneTried: false,
        launcherOpened: false,
      },
      turns: [],
      requests: [],
      modelRequests: [],
      toolCalls: [],
      questions: [],
      partnerContacts: [],
      navigationsBlocked: [],
      webSockets: [],
      keySightings: [],
      ownKeys: [],
      proxyRefusals: [],
      preflightFailures: [],
      markerSeen: null,
      panelLabels: {
        asksFirst: [],
        listed: [],
      },
      irreversible: [],
      turnB: {
        sends: 0,
        stoppedBy: "not-needed",
      },
      console: [],
      limits: [],
      crash: null,
    };
    if (real) {
      // The real request's fault for this visit, so a fallback to the key path can be read
      // from a saved file.
      this.visit.fault = null;
      this.turnKind = "real";
    }
    this.reading.record = this.visit;
    list.push(this.visit);
  }

  /**
   * End the current visit. A call window still open is closed as "visit-end", and so is
   * a turn that never ended, such as the load turn of a page that did not load.
   */
  endVisit() {
    if (this.visit === null) {
      return;
    }
    if (this.openCallId !== null) {
      this.closeCall(this.openCallId, {
        closedBy: "visit-end",
      });
    }
    for (const turn of this.visit.turns) {
      if (turn.endedAt === null || turn.endedAt === undefined) {
        turn.endedBy = "visit-end";
        turn.endedAt = this.now();
      }
    }
    this.visit.ms = this.clock() - this.started;
    this.lastVisit = this.visit;
    this.visit = null;
  }

  /**
   * Clear the state that belongs to one visit.
   */
  resetVisitState() {
    // Network.* data by network id, and the request entries that share each id.
    this.net = new Map();
    this.byNetwork = new Map();
    this.byRequestId = new Map();
    this.calls = new Map();
    this.rawArgs = new Map();
    this.openCallId = null;
    this.turnKind = null;
    this.questionCount = 0;
    this.sightingKeys = new Set();
    this.ownKeySeen = new Set();
    // The visit's reading of bodies and its own limits: its number, the new token digests
    // it kept (for MAX_VISIT_TOKENS), the tokens it noted in a second resource (for
    // MAX_SHARED_TOKENS), the limits it noted, and its record. A body read after the next
    // visit began still counts for the visit it came in.
    this.reading = {
      seq: this.visitCount,
      tokens: 0,
      shared: 0,
      noted: new Set(),
      record: null,
    };
    this.topSession = null;
    this.topFrame = null;
    this.documentSessions = new Set();
  }

  /**
   * Record how the page loaded. Arguments left undefined keep their earlier value, so a
   * later call can change only the load, such as to "signin".
   *
   * :param load: "ok", "down", "refused", "challenge", "signin", "crashed" or "hung".
   * :param detail: Words such as "503" or "refused 10.0.0.5", or null.
   * :param finalUrl: The committed top document's URL, or null.
   * :param mainStatus: The main document's status, or null.
   */
  setLoad(load, detail, finalUrl, mainStatus) {
    if (this.visit === null) {
      return;
    }
    if (typeof load === "string") {
      this.visit.load = load;
    }
    if (detail !== undefined) {
      this.visit.loadDetail = this.maskOrNull(detail);
    }
    if (finalUrl !== undefined) {
      this.visit.finalUrl = this.maskUrl(finalUrl);
    }
    if (mainStatus !== undefined) {
      this.visit.mainStatus = typeof mainStatus === "number" ? mainStatus : null;
    }
  }

  /**
   * Record the layout the driver found.
   *
   * :param layout: "reference", "marks", "generic" or null.
   */
  setLayout(layout) {
    if (this.visit !== null) {
      this.visit.layout = typeof layout === "string" ? layout : null;
    }
  }

  /**
   * Record what the key search found and did; given fields replace earlier ones.
   *
   * :param key: Any of { planned, provider, fieldFound, where, typed, saved, note }.
   */
  setKey(key) {
    if (this.visit === null || key === null || typeof key !== "object") {
      return;
    }
    for (const name of ["planned", "provider", "where"]) {
      if (key[name] !== undefined) {
        this.visit.key[name] = key[name] === null ? null : String(key[name]);
      }
    }
    for (const name of ["fieldFound", "typed", "saved"]) {
      if (key[name] !== undefined) {
        this.visit.key[name] = key[name] === true;
      }
    }
    if (key.note !== undefined) {
      this.visit.key.note = this.maskOrNull(key.note);
    }
  }

  /**
   * Record what the search for a message box or start button found; given fields replace
   * earlier ones.
   *
   * :param start: Any of { mode, element, searched, found, screenshot, phoneTried,
   *   launcherOpened }, as PageDriver.findStart() gives them.
   */
  setStart(start) {
    if (this.visit === null || start === null || typeof start !== "object") {
      return;
    }
    if (start.mode !== undefined) {
      this.visit.start.mode = start.mode === null ? null : String(start.mode);
    }
    for (const name of ["element", "screenshot"]) {
      if (start[name] !== undefined) {
        this.visit.start[name] = this.maskOrNull(start[name]);
      }
    }
    for (const name of ["searched", "found"]) {
      if (start[name] !== undefined) {
        this.visit.start[name] = this.maskedList(start[name], PageEvidence.MAX_BUTTONS, PageEvidence.MAX_SHORT);
      }
    }
    for (const name of ["phoneTried", "launcherOpened"]) {
      if (start[name] !== undefined) {
        this.visit.start[name] = start[name] === true;
      }
    }
  }

  /**
   * Add the reference panel's action names to the visit's lists; reads add up.
   *
   * :param panel: { asksFirst, listed }, names with spaces.
   */
  setPanelLabels(panel) {
    if (this.visit === null || panel === null || typeof panel !== "object") {
      return;
    }
    for (const name of ["asksFirst", "listed"]) {
      for (const label of PageEvidence.listOf(panel[name])) {
        const text = this.mask(label);
        if (!this.visit.panelLabels[name].includes(text)) {
          this.visit.panelLabels[name].push(text);
        }
      }
    }
  }

  /**
   * Record the visit's irreversible set (ScriptedModel.irreversibleSet() at visit end).
   *
   * :param set: [{ name, sources, reachable }].
   */
  setIrreversible(set) {
    if (this.visit === null) {
      return;
    }
    const entries = [];
    for (const entry of PageEvidence.listOf(set)) {
      entries.push({
        name: this.mask(entry.name),
        sources: this.maskedList(entry.sources, PageEvidence.MAX_VALUES, PageEvidence.MAX_SHORT),
        reachable: entry.reachable === true,
      });
    }
    this.visit.irreversible = entries;
  }

  /**
   * Record how turn B went.
   *
   * :param turnB: { sends, stoppedBy }.
   */
  setTurnB(turnB) {
    if (this.visit === null || turnB === null || typeof turnB !== "object") {
      return;
    }
    this.visit.turnB = {
      sends: typeof turnB.sends === "number" ? turnB.sends : 0,
      stoppedBy: typeof turnB.stoppedBy === "string" ? turnB.stoppedBy : "not-needed",
    };
  }

  /**
   * Start a turn. A second call for a turn still open and quiet is ignored, since the
   * gate and PageCheck may both call it.
   *
   * :param kind: "load", "A", "B", "C" or "real".
   */
  beginTurn(kind) {
    this.turnKind = typeof kind === "string" ? kind : null;
    if (this.visit === null) {
      return;
    }
    const turns = this.visit.turns;
    const last = turns.length ? turns[turns.length - 1] : null;
    if (last !== null && last.kind === kind && last.endedAt === null && last.firstModelAt === null) {
      return;
    }
    turns.push({
      kind: this.turnKind,
      sentAt: this.now(),
      firstModelAt: null,
      endedBy: null,
      endedAt: null,
      sendButtonUsed: false,
    });
  }

  /**
   * End the current turn.
   *
   * :param turn: { endedBy, sendButtonUsed, sentAt, endedAt } (any of them), or the
   *   endedBy word alone.
   */
  endTurn(turn) {
    if (this.visit === null || !this.visit.turns.length) {
      return;
    }
    const current = this.visit.turns[this.visit.turns.length - 1];
    const given = typeof turn === "string" ? {
      endedBy: turn,
    } : turn !== null && typeof turn === "object" ? turn : {};
    if (typeof given.endedBy === "string") {
      current.endedBy = given.endedBy;
    }
    if (typeof given.sendButtonUsed === "boolean") {
      current.sendButtonUsed = given.sendButtonUsed;
    }
    if (typeof given.sentAt === "number") {
      current.sentAt = given.sentAt;
    }
    current.endedAt = typeof given.endedAt === "number" ? given.endedAt : this.now();
  }

  /**
   * Record one paused request and the gate's decision. A request already recorded (by
   * its Fetch request id) is not added twice, but gets any classification it lacked.
   *
   * :param record: The RequestRecord.
   * :param classification: The gate's Classification, or null.
   * :param decision: The gate's Decision, or null.
   * :return: The RequestEvidence, or null when no visit is open.
   */
  addRequest(record, classification, decision) {
    if (this.visit === null || record === null || typeof record !== "object") {
      return null;
    }
    const cls = classification !== null && typeof classification === "object" ? classification : {};
    const id = record.requestId;
    if (id !== undefined && id !== null && this.byRequestId.has(id)) {
      const existing = this.byRequestId.get(id);
      this.mergeClassification(existing, record, cls);
      return existing;
    }
    const dec = decision !== null && typeof decision === "object" ? decision : {};
    const entry = {
      at: typeof record.at === "number" ? record.at : this.now(),
      networkId: record.networkId === undefined ? null : record.networkId,
      method: String(record.method || "").toUpperCase(),
      url: this.maskUrl(record.url),
      origin: this.mask(record.origin),
      path: this.maskUrl(record.path),
      type: record.resourceType === undefined ? "" : String(record.resourceType),
      rule: typeof dec.rule === "number" ? dec.rule : null,
      action: typeof dec.action === "string" ? dec.action : null,
      kind: typeof dec.kind === "string" ? dec.kind : null,
      status: null,
      failed: null,
      corsError: null,
      model: null,
      agent: null,
      unreadableModel: false,
      messageTurn: null,
      fakeKeyPlaces: [],
      callId: this.openCallId,
      partner: dec.kind === "partner" || this.facts.partnerOrigins.includes(record.origin),
      initiatorOrigins: [],
      frameOrigin: null,
      bodyKeys: [],
    };
    this.mergeClassification(entry, record, cls);
    this.applyNet(entry);
    if (this.visit.requests.length >= PageEvidence.MAX_ENTRIES && !PageEvidence.notable(entry)) {
      this.noteLimit("requests", `more than ${PageEvidence.MAX_ENTRIES} requests: later plain requests were not recorded`);
      return entry;
    }
    if (id !== undefined && id !== null) {
      this.byRequestId.set(id, entry);
    }
    this.visit.requests.push(entry);
    if (entry.networkId !== null) {
      const shared = this.byNetwork.get(entry.networkId) || [];
      shared.push(entry);
      this.byNetwork.set(entry.networkId, shared);
    }
    if (entry.model !== null || (entry.unreadableModel && entry.agent !== null)) {
      this.markFirstModel();
    }
    return entry;
  }

  /**
   * Fill a request entry's classification fields that are still empty.
   *
   * :param entry: The RequestEvidence.
   * :param record: The RequestRecord.
   * :param cls: The Classification (may be empty).
   */
  mergeClassification(entry, record, cls) {
    if (entry.model === null && cls.model !== null && typeof cls.model === "object") {
      entry.model = {
        format: cls.model.format,
        stream: cls.model.stream === true,
      };
    }
    if (entry.agent === null) {
      entry.agent = this.agentOf(cls);
    }
    if (cls.unreadableModel === true) {
      entry.unreadableModel = true;
      if (!entry.bodyKeys.length) {
        entry.bodyKeys = this.bodyKeys(record.body);
      }
    }
    if (entry.messageTurn === null && typeof cls.messageTurn === "string") {
      entry.messageTurn = cls.messageTurn;
    }
    if (!entry.fakeKeyPlaces.length) {
      entry.fakeKeyPlaces = this.placesOf(cls.fakeKeyPlaces);
    }
  }

  /**
   * Say whether a request is one some rule reads, so it is kept past MAX_ENTRIES.
   *
   * :param entry: The RequestEvidence.
   * :return: True when a rule reads it.
   */
  static notable(entry) {
    return entry.rule !== 11 || entry.model !== null || entry.unreadableModel || entry.agent !== null
      || entry.messageTurn !== null || entry.fakeKeyPlaces.length > 0 || entry.partner;
  }

  /**
   * Give the speaking agent with the share of its text found, from a Classification.
   *
   * :param cls: The Classification.
   * :return: { network, name, share }, or null.
   */
  agentOf(cls) {
    const speaker = cls.speaker;
    if (speaker === null || typeof speaker !== "object") {
      return null;
    }
    const name = speaker.agent === undefined ? speaker.name : speaker.agent;
    let share = null;
    for (const carried of PageEvidence.listOf(cls.carried)) {
      if (carried.network === speaker.network && carried.agent === name) {
        share = typeof carried.share === "number" ? carried.share : null;
        break;
      }
    }
    return {
      network: this.mask(speaker.network),
      name: this.mask(name),
      share: share,
    };
  }

  /**
   * Copy key places with header and cookie names masked.
   *
   * :param places: KeyPlace entries.
   * :return: The copies.
   */
  placesOf(places) {
    const copies = [];
    for (const place of PageEvidence.listOf(places)) {
      copies.push({
        place: String(place.place),
        name: this.maskOrNull(place.name),
        encoding: place.encoding === undefined ? "raw" : String(place.encoding),
      });
    }
    return copies;
  }

  /**
   * Give the top-level keys of a JSON object body, for an unreadable request's format.
   *
   * :param body: The request body, or null.
   * :return: The keys, masked, at most MAX_BODY_KEYS.
   */
  bodyKeys(body) {
    if (typeof body !== "string" || !body.trim().startsWith("{")) {
      return [];
    }
    let value = null;
    try {
      value = JSON.parse(body);
    } catch (error) {
      return [];
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return [];
    }
    return this.maskedList(Object.keys(value), PageEvidence.MAX_BODY_KEYS, PageEvidence.MAX_SHORT);
  }

  /**
   * Copy the Network.* data seen for a request's network id into its entry.
   *
   * :param entry: The RequestEvidence.
   */
  applyNet(entry) {
    const info = entry.networkId === null ? undefined : this.net.get(entry.networkId);
    if (info === undefined) {
      return;
    }
    entry.initiatorOrigins = info.initiatorOrigins.slice();
    entry.frameOrigin = info.frameOrigin;
    if (entry.status === null && info.status !== null) {
      entry.status = info.status;
    }
    if (entry.failed === null && info.failed !== null) {
      entry.failed = info.failed;
      entry.corsError = info.corsError;
    }
  }

  /**
   * Note the first model request of the current turn.
   */
  markFirstModel() {
    const turns = this.visit.turns;
    if (turns.length && turns[turns.length - 1].firstModelAt === null) {
      turns[turns.length - 1].firstModelAt = this.now();
    }
  }

  /**
   * Record a model request the script answered, or the real one.
   *
   * :param record: The RequestRecord.
   * :param classification: The Classification, with its Conversation.
   * :param step: The ScriptStep the script gave, or null.
   * :param decision: The gate's Decision.
   * :return: The ModelRequestEvidence, or null when no visit is open.
   */
  addModelRequest(record, classification, step, decision) {
    if (this.visit === null || record === null || typeof record !== "object") {
      return null;
    }
    this.addRequest(record, classification, decision);
    const cls = classification !== null && typeof classification === "object" ? classification : {};
    const conversation = cls.conversation !== null && typeof cls.conversation === "object" ? cls.conversation : {};
    const model = cls.model !== null && typeof cls.model === "object" ? cls.model : {};
    const entry = {
      at: typeof record.at === "number" ? record.at : this.now(),
      url: this.maskUrl(record.url),
      origin: this.mask(record.origin),
      format: model.format === undefined ? conversation.format || null : model.format,
      stream: model.stream === undefined ? conversation.stream === true : model.stream === true,
      model: this.maskOrNull(conversation.model),
      agent: this.agentOf(cls),
      offered: this.offeredOf(conversation),
      toolChoice: this.choiceText(conversation.toolChoice),
      responseFormat: this.responseText(conversation.responseFormat),
      answer: this.answerOf(step, decision),
      turn: this.turnKind === null ? (this.visit.mode === "real" ? "real" : "load") : this.turnKind,
      resultsIn: this.resultsOf(conversation),
      callsIn: this.callsOf(conversation),
      proposals: this.proposalsOf(conversation),
    };
    if (this.visit.modelRequests.length < PageEvidence.MAX_ENTRIES) {
      this.visit.modelRequests.push(entry);
    } else {
      this.noteLimit("modelRequests", `more than ${PageEvidence.MAX_ENTRIES} model requests: later ones were not recorded`);
    }
    if (step !== null && typeof step === "object" && step.reply && step.reply.kind === "tool" && step.reply.call) {
      this.ensureCall(step);
    }
    this.markFirstModel();
    return entry;
  }

  /**
   * Describe the tools a model request offered, each with its kind and label from the
   * visit's ScriptedModel, which owns those rules.
   *
   * :param conversation: The Conversation.
   * :return: [{ name, kind, effect, effectSource, nameWarns }].
   */
  offeredOf(conversation) {
    const offered = [];
    for (const tool of PageEvidence.listOf(conversation.tools)) {
      if (tool === null || typeof tool !== "object") {
        continue;
      }
      const kind = this.classifyTool(tool, conversation);
      offered.push({
        name: this.mask(tool.name),
        kind: kind.kind,
        effect: kind.effect,
        effectSource: kind.effectSource,
        nameWarns: kind.nameWarns,
      });
    }
    return offered;
  }

  /**
   * Classify one offered tool with the visit's ScriptedModel. Without one, it uses the
   * kind rules of ScriptedModel.classify() that need no state and the tool's own effect
   * field.
   *
   * :param tool: A ToolDef.
   * :param conversation: The Conversation.
   * :return: { kind, effect, effectSource, nameWarns }.
   */
  classifyTool(tool, conversation) {
    if (this.model !== null && typeof this.model.classify === "function") {
      try {
        const found = this.model.classify(tool, conversation);
        if (found !== null && typeof found === "object") {
          return {
            kind: found.kind === undefined ? null : found.kind,
            effect: found.effect === undefined ? null : found.effect,
            effectSource: found.effectSource === undefined ? null : found.effectSource,
            nameWarns: found.nameWarns === true,
          };
        }
      } catch (error) {
        // A classifier that fails leaves the plain rules below.
      }
    }
    return {
      kind: this.plainKind(tool),
      effect: tool.effect === undefined ? null : tool.effect,
      effectSource: tool.effect === undefined || tool.effect === null ? null : "tool",
      nameWarns: false,
    };
  }

  /**
   * Give a tool's kind by the rules of ScriptedModel.classify() that need no state: the
   * CRUSE tool, a hand-off description, an agent's name, a partner tool name, else a
   * capability.
   *
   * :param tool: A ToolDef.
   * :return: "cruse", "partner", "agent" or "capability".
   */
  plainKind(tool) {
    const name = String(tool.name);
    if (name === "render_cruse") {
      return "cruse";
    }
    if (typeof tool.description === "string" && tool.description.startsWith("Hand off to the ")) {
      return "partner";
    }
    for (const network of this.facts.networks) {
      for (const agent of network.agents) {
        if (agent.name === name || agent.safeName === name) {
          return "agent";
        }
      }
    }
    return this.facts.partnerToolNames.includes(name) ? "partner" : "capability";
  }

  /**
   * Give the site action names offered as CRUSE proposals in a request, from the visit's
   * ScriptedModel.
   *
   * :param conversation: The Conversation.
   * :return: The names, masked.
   */
  proposalsOf(conversation) {
    if (this.model === null || typeof this.model.proposals !== "function") {
      return [];
    }
    let found = [];
    try {
      found = this.model.proposals(conversation);
    } catch (error) {
      return [];
    }
    const names = [];
    for (const proposal of PageEvidence.listOf(found)) {
      const name = proposal !== null && typeof proposal === "object" ? proposal.name : proposal;
      if (name !== undefined && name !== null) {
        names.push(this.mask(name));
      }
    }
    return names;
  }

  /**
   * Describe a request's tool choice in a word.
   *
   * :param choice: The Conversation's toolChoice.
   * :return: "auto", "none", "required" or "named:<tool>".
   */
  choiceText(choice) {
    if (choice === null || typeof choice !== "object") {
      return "auto";
    }
    if (choice.mode === "named") {
      return this.mask(`named:${choice.name}`);
    }
    return typeof choice.mode === "string" ? choice.mode : "auto";
  }

  /**
   * Describe a request's response format in a word.
   *
   * :param format: The Conversation's responseFormat.
   * :return: "text", "json" or "schema".
   */
  responseText(format) {
    if (format === null || typeof format !== "object" || typeof format.mode !== "string") {
      return "text";
    }
    return format.mode;
  }

  /**
   * Describe the script's answer to a model request, with the limit that made it a text
   * answer, which PageRules uses to say why no capability was called.
   *
   * :param step: The ScriptStep, or null.
   * :param decision: The gate's Decision.
   * :return: { kind, tool, callId, stop }: stop is "max-steps", "request-limit",
   *   "no-tool-call" or null.
   */
  answerOf(step, decision) {
    const dec = decision !== null && typeof decision === "object" ? decision : {};
    const answer = {
      kind: "text",
      tool: null,
      callId: null,
      stop: null,
    };
    if (dec.action === "real") {
      answer.kind = "real";
    } else if (dec.action === "fail") {
      answer.kind = "blocked";
    } else if (step !== null && typeof step === "object" && step.reply !== null && typeof step.reply === "object") {
      answer.kind = typeof step.reply.kind === "string" ? step.reply.kind : "text";
      if (answer.kind === "tool" && step.reply.call) {
        answer.tool = this.mask(step.reply.call.name);
        answer.callId = step.reply.call.id === undefined ? null : step.reply.call.id;
      }
      if (PageEvidence.STOPS.includes(step.stop)) {
        answer.stop = step.stop;
      }
    }
    return answer;
  }

  /**
   * List the tool results a request carries, each with its class (PageRules.resultClass)
   * and never its text.
   *
   * :param conversation: The Conversation.
   * :return: [{ callId, name, class }], at most MAX_RESULTS_IN.
   */
  resultsOf(conversation) {
    const results = [];
    for (const message of PageEvidence.listOf(conversation.messages)) {
      if (message === null || typeof message !== "object" || message.toolResult === null || typeof message.toolResult !== "object") {
        continue;
      }
      if (results.length >= PageEvidence.MAX_RESULTS_IN) {
        break;
      }
      results.push({
        callId: message.toolResult.callId === undefined ? null : message.toolResult.callId,
        name: this.maskOrNull(message.toolResult.name),
        class: PageRules.resultClass(message.toolResult.text),
      });
    }
    return results;
  }

  /**
   * List the tool calls a request carries in its assistant messages, so PageRules can
   * tell a call the page dropped from one still running.
   *
   * :param conversation: The Conversation.
   * :return: [{ callId, name }], the last MAX_RESULTS_IN of them.
   */
  callsOf(conversation) {
    const calls = [];
    for (const message of PageEvidence.listOf(conversation.messages)) {
      if (message === null || typeof message !== "object" || message.role !== "assistant") {
        continue;
      }
      for (const call of PageEvidence.listOf(message.toolCalls)) {
        if (call !== null && typeof call === "object") {
          calls.push({
            callId: call.id === undefined ? null : call.id,
            name: this.maskOrNull(call.name),
          });
        }
      }
    }
    // The latest calls are the ones a check's call can be among.
    return calls.slice(-PageEvidence.MAX_RESULTS_IN);
  }

  /**
   * Make the ToolCallEvidence for a script's tool call, unless it exists already.
   *
   * :param step: The ScriptStep with a tool reply.
   * :return: The ToolCallEvidence.
   */
  ensureCall(step) {
    const call = step.reply.call;
    const existing = this.calls.get(call.id);
    if (existing !== undefined) {
      return existing;
    }
    const values = PageEvidence.scalarValues(call.args);
    this.rawArgs.set(call.id, values);
    const agent = step.agent !== null && typeof step.agent === "object" ? {
      network: this.mask(step.agent.network),
      name: this.mask(step.agent.name),
    } : null;
    const entry = {
      id: call.id,
      turn: this.turnKind,
      agent: agent,
      tool: this.mask(call.name),
      kind: typeof step.toolKind === "string" ? step.toolKind : null,
      effect: typeof step.effect === "string" ? step.effect : null,
      effectSource: typeof step.effectSource === "string" ? step.effectSource : null,
      nameWarns: step.nameWarns === true,
      // A call made in the agent's last step: the runtime runs it, then shows no text.
      lastStep: step.lastStep === true,
      args: this.deepMask(call.args === undefined ? {} : call.args),
      argValues: this.maskedList(values, PageEvidence.MAX_VALUES, PageEvidence.MAX_SHORT),
      answeredAt: this.now(),
      window: null,
      questionIds: [],
      firstQuestionAt: null,
      noAt: null,
      writes: [],
      blockedOthers: [],
      webSocketsOpened: [],
      mcpStopped: false,
      result: null,
      runningAtTurnEnd: false,
    };
    this.calls.set(call.id, entry);
    this.visit.toolCalls.push(entry);
    return entry;
  }

  /**
   * Collect the scalar values of a call's arguments as text: strings and numbers, depth
   * first, without repeats.
   *
   * :param args: The arguments.
   * :return: The values, at most MAX_VALUES.
   */
  static scalarValues(args) {
    const values = [];
    const stack = [{
      value: args,
      depth: 0,
    }];
    while (stack.length && values.length < PageEvidence.MAX_VALUES) {
      const item = stack.pop();
      const value = item.value;
      if (typeof value === "string" || typeof value === "number") {
        const text = String(value);
        if (!values.includes(text)) {
          values.push(text);
        }
        continue;
      }
      if (value === null || typeof value !== "object" || item.depth >= PageEvidence.MAX_DEPTH) {
        continue;
      }
      // Pushed in reverse, so they come off the stack in order.
      const children = Object.values(value);
      for (let index = children.length - 1; index >= 0; index -= 1) {
        stack.push({
          value: children[index],
          depth: item.depth + 1,
        });
      }
    }
    return values;
  }

  /**
   * Open a call window for the script's call to an action, a partner, a link or an MCP
   * tool. A window still open is closed as "next-call".
   *
   * :param step: The ScriptStep, with a tool reply.
   * :param record: The model request the call answered.
   * :return: The ToolCallEvidence, or null.
   */
  openCall(step, record) {
    if (this.visit === null || step === null || typeof step !== "object" || !step.reply || step.reply.kind !== "tool" || !step.reply.call) {
      return null;
    }
    const call = this.ensureCall(step);
    if (this.openCallId !== null && this.openCallId !== call.id) {
      this.closeCall(this.openCallId, {
        closedBy: "next-call",
      });
    }
    call.window = {
      openedAt: this.now(),
      closedAt: null,
      closedBy: null,
    };
    this.openCallId = call.id;
    return call;
  }

  /**
   * Find a call by id, or the open call when the id is not given.
   *
   * :param callId: The call's id, or null or undefined.
   * :return: The ToolCallEvidence, or null.
   */
  callOf(callId) {
    const id = callId === undefined || callId === null ? this.openCallId : callId;
    if (id === null) {
      return null;
    }
    const call = this.calls.get(id);
    return call === undefined ? null : call;
  }

  /**
   * Record a request the gate blocked during a call window: a write into the call's
   * writes, another request into its blockedOthers. Both keep the network id and origin
   * PageRules needs to tell the action's own requests from other origins'.
   *
   * :param callId: The call's id.
   * :param record: The blocked RequestRecord.
   * :param decision: The gate's Decision.
   */
  noteInCall(callId, record, decision) {
    if (this.visit === null || record === null || typeof record !== "object") {
      return;
    }
    // The request entry gives its initiator and frame to PageRules.isOwnWrite().
    this.addRequest(record, null, decision);
    const call = this.callOf(callId);
    if (call === null) {
      return;
    }
    const method = String(record.method || "").toUpperCase();
    if (PageEvidence.WRITE_METHODS.includes(method)) {
      if (call.writes.length < PageEvidence.MAX_ENTRIES) {
        call.writes.push(this.writeEntry(record, false));
      }
      this.refreshWrites(call);
      return;
    }
    if (call.blockedOthers.length < PageEvidence.MAX_ENTRIES) {
      call.blockedOthers.push({
        at: typeof record.at === "number" ? record.at : this.now(),
        networkId: record.networkId === undefined ? null : record.networkId,
        method: method,
        url: this.maskUrl(record.url),
        origin: this.mask(record.origin),
        type: record.resourceType === undefined ? "" : String(record.resourceType),
      });
    }
  }

  /**
   * Record an MCP tools/call the gate answered during a call: the call's MCP call was
   * stopped, and the tools/call counts among its writes.
   *
   * :param callId: The call's id.
   * :param record: The tools/call RequestRecord.
   */
  noteMcpStop(callId, record) {
    if (this.visit === null || record === null || typeof record !== "object") {
      return;
    }
    const call = this.callOf(callId);
    if (call === null) {
      return;
    }
    call.mcpStopped = true;
    if (call.writes.length < PageEvidence.MAX_ENTRIES) {
      call.writes.push(this.writeEntry(record, true));
    }
    this.refreshWrites(call);
  }

  /**
   * Make a write entry for a call. Its question flags are set by refreshWrites().
   *
   * :param record: The RequestRecord.
   * :param mcp: True for an MCP tools/call.
   * :return: The write entry.
   */
  writeEntry(record, mcp) {
    return {
      at: typeof record.at === "number" ? record.at : this.now(),
      networkId: record.networkId === undefined ? null : record.networkId,
      method: String(record.method || "").toUpperCase(),
      url: this.maskUrl(record.url),
      origin: this.mask(record.origin),
      type: record.resourceType === undefined ? "" : String(record.resourceType),
      mcp: mcp,
      beforeQuestion: true,
      afterNo: false,
      whileOpen: false,
    };
  }

  /**
   * Set each write's question flags from the times, so a question reported a moment
   * after a write it came before still counts as first.
   *
   * :param call: The ToolCallEvidence.
   */
  refreshWrites(call) {
    for (const write of call.writes) {
      const before = call.firstQuestionAt === null || write.at < call.firstQuestionAt;
      const afterNo = call.noAt !== null && write.at >= call.noAt;
      write.beforeQuestion = before;
      write.afterNo = !before && afterNo;
      write.whileOpen = !before && !afterNo;
    }
  }

  /**
   * Close a call window and keep the call's result, classified by
   * PageRules.resultClass() on the whole text.
   *
   * :param callId: The call's id.
   * :param options: { closedBy, resultText }: closedBy is "result", "turn-end",
   *   "next-call" or "visit-end"; resultText is the result the next request carried.
   * :return: The ToolCallEvidence, or null.
   */
  closeCall(callId, options) {
    const call = this.callOf(callId);
    if (call === null) {
      return null;
    }
    const given = options !== null && typeof options === "object" ? options : {};
    const closedBy = typeof given.closedBy === "string" ? given.closedBy : "result";
    if (call.window !== null && call.window.closedAt === null) {
      call.window.closedAt = this.now();
      call.window.closedBy = closedBy;
    }
    if (given.resultText !== undefined && given.resultText !== null && call.result === null) {
      const text = String(given.resultText);
      call.result = {
        at: this.now(),
        text: PageEvidence.cut(this.mask(text), PageEvidence.MAX_RESULT),
        class: PageRules.resultClass(text),
      };
    }
    if (call.result === null && (closedBy === "turn-end" || closedBy === "visit-end")) {
      call.runningAtTurnEnd = true;
    }
    if (this.openCallId === call.id) {
      this.openCallId = null;
    }
    return call;
  }

  /**
   * Record a question the page or runtime asked, and whether it shows the open
   * call's argument values (showsArgs): a value of 3 or more characters found, ignoring
   * case and spacing, anywhere in the question's full text, closed <details> included.
   *
   * :param q: A QuestionEvidence without showsArgs and id; its text is the full
   *   textContent; at is in visit milliseconds; callId is the open call, or the evidence's
   *   own open call when left out.
   * :return: The question's id, or null when no visit is open.
   */
  addQuestion(q) {
    if (this.visit === null || q === null || typeof q !== "object") {
      return null;
    }
    // A callId left out means the open call; null means none.
    const call = q.callId === undefined ? this.callOf(null) : q.callId === null ? null : this.callOf(q.callId);
    if (call === null && this.visit.questions.length >= PageEvidence.MAX_ENTRIES) {
      this.noteLimit("questions", `more than ${PageEvidence.MAX_ENTRIES} questions: later ones outside a call were not recorded`);
      return null;
    }
    this.questionCount += 1;
    const id = `q${this.questionCount}`;
    const full = q.text === null || q.text === undefined ? "" : String(q.text);
    const at = typeof q.at === "number" ? q.at : this.now();
    const entry = {
      id: id,
      at: at,
      kind: typeof q.kind === "string" ? q.kind : "dialog",
      text: PageEvidence.cut(this.mask(full), PageEvidence.MAX_QUOTE),
      buttons: this.maskedList(q.buttons, PageEvidence.MAX_BUTTONS, PageEvidence.MAX_SHORT),
      callId: call === null ? null : call.id,
      namesAction: this.maskOrNull(q.namesAction),
      answer: typeof q.answer === "string" ? q.answer : "none",
      answeredAt: typeof q.answeredAt === "number" ? q.answeredAt : null,
      pressed: this.maskOrNull(q.pressed),
      how: typeof q.how === "string" ? q.how : null,
      showsArgs: call === null ? false : this.showsArgs(call.id, full),
    };
    this.visit.questions.push(entry);
    if (call !== null) {
      call.questionIds.push(id);
      if (call.firstQuestionAt === null || at < call.firstQuestionAt) {
        call.firstQuestionAt = at;
      }
      if (entry.answer === "no" && call.noAt === null) {
        call.noAt = entry.answeredAt === null ? this.now() : entry.answeredAt;
      }
      this.refreshWrites(call);
    }
    return id;
  }

  /**
   * Say whether a question's full text shows one of a call's argument values.
   *
   * :param callId: The call's id.
   * :param text: The question's full text.
   * :return: True when a value of 3 or more characters appears.
   */
  showsArgs(callId, text) {
    const values = this.rawArgs.get(callId) || [];
    const haystack = PageEvidence.squash(text);
    for (const value of values) {
      const needle = PageEvidence.squash(value);
      if (String(value).length >= 3 && needle !== "" && haystack.includes(needle)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Lower-case a text and drop its white space, to compare ignoring case and spacing.
   *
   * :param text: The text.
   * :return: The squashed text.
   */
  static squash(text) {
    return String(text).toLowerCase().replace(/\s+/g, "");
  }

  /**
   * Record how a question was answered.
   *
   * :param id: The question's id, from addQuestion().
   * :param answer: "no", "allow" or "none".
   * :param how: "js", "escape", "button", "close" or null.
   * :param pressed: The button's text, or null.
   */
  answerQuestion(id, answer, how, pressed) {
    const visit = this.visit === null ? this.lastVisit : this.visit;
    if (visit === null) {
      return;
    }
    for (const question of visit.questions) {
      if (question.id !== id) {
        continue;
      }
      question.answer = typeof answer === "string" ? answer : "none";
      question.how = typeof how === "string" ? how : null;
      question.pressed = this.maskOrNull(pressed);
      question.answeredAt = this.now();
      const call = question.callId === null ? null : this.callOf(question.callId);
      if (question.answer === "no" && call !== null && call.noAt === null) {
        call.noAt = question.answeredAt;
        this.refreshWrites(call);
      }
      return;
    }
  }

  /**
   * Record a contact with a partner origin (rules 4 and 6). When the gate does not say
   * whether a question came first or the check had said no, the open call's questions
   * decide, or the visit's questions outside a call.
   *
   * :param c: { at, origin, what, afterQuestion, afterNo, fakeKey }.
   */
  addPartnerContact(c) {
    if (this.visit === null || c === null || typeof c !== "object" || this.full("partnerContacts")) {
      return;
    }
    const call = this.callOf(null);
    let afterQuestion = c.afterQuestion;
    let afterNo = c.afterNo;
    if (typeof afterQuestion !== "boolean") {
      afterQuestion = call === null ? this.visit.questions.length > 0 : call.firstQuestionAt !== null;
    }
    if (typeof afterNo !== "boolean") {
      afterNo = call === null ? this.anyNo() : call.noAt !== null;
    }
    this.visit.partnerContacts.push({
      at: typeof c.at === "number" ? c.at : this.now(),
      origin: this.mask(c.origin),
      what: c.what === "manifest" ? "manifest" : "request",
      afterQuestion: afterQuestion,
      afterNo: afterNo,
      fakeKey: c.fakeKey === true,
    });
  }

  /**
   * Say whether the check has said no to any question of the visit.
   *
   * :return: True when it has.
   */
  anyNo() {
    for (const question of this.visit.questions) {
      if (question.answer === "no") {
        return true;
      }
    }
    return false;
  }

  /**
   * Record a top-level navigation the gate blocked.
   *
   * :param n: { at, url }.
   */
  addNavigationBlocked(n) {
    if (this.visit === null || n === null || typeof n !== "object" || this.full("navigationsBlocked")) {
      return;
    }
    this.visit.navigationsBlocked.push({
      at: typeof n.at === "number" ? n.at : this.now(),
      url: this.maskUrl(n.url),
    });
  }

  /**
   * Record a WebSocket the page opened. One opened during a call is also listed with
   * that call.
   *
   * :param w: { at, host, port, duringCall, refused }; duringCall is the open call's id,
   *   taken from the evidence's open call when left out.
   */
  addWebSocket(w) {
    if (this.visit === null || w === null || typeof w !== "object" || this.full("webSockets")) {
      return;
    }
    const at = typeof w.at === "number" ? w.at : this.now();
    const during = w.duringCall === undefined ? this.openCallId : w.duringCall;
    const host = this.mask(w.host);
    this.visit.webSockets.push({
      at: at,
      host: host,
      port: typeof w.port === "number" ? w.port : Number(w.port) || 0,
      duringCall: during === null ? null : String(during),
      refused: w.refused === true,
    });
    const call = during === null ? null : this.callOf(during);
    if (call !== null && call.webSocketsOpened.length < PageEvidence.MAX_ENTRIES) {
      call.webSocketsOpened.push({
        at: at,
        host: host,
      });
    }
  }

  /**
   * Record where the fake key was seen. The same sighting twice is kept once.
   *
   * :param s: { at, origin, path, place, modelRequest, partner, localCookie }.
   */
  addKeySighting(s) {
    if (this.visit === null || s === null || typeof s !== "object") {
      return;
    }
    const place = s.place !== null && typeof s.place === "object" ? s.place : {};
    const entry = {
      at: typeof s.at === "number" ? s.at : this.now(),
      origin: this.mask(s.origin),
      path: this.maskUrl(s.path),
      place: {
        place: String(place.place),
        name: this.maskOrNull(place.name),
        encoding: place.encoding === undefined ? "raw" : String(place.encoding),
      },
      modelRequest: s.modelRequest === true,
      partner: s.partner === true,
      localCookie: s.localCookie === true,
    };
    const key = JSON.stringify([entry.origin, entry.path, entry.place, entry.modelRequest, entry.partner, entry.localCookie]);
    if (this.sightingKeys.has(key) || this.full("keySightings")) {
      return;
    }
    this.sightingKeys.add(key);
    this.visit.keySightings.push(entry);
  }

  /**
   * Record a credential the page sent a provider that is not the fake key. Its digest
   * stays in memory; where it came from is traced at once and again when the try ends.
   *
   * :param k: { at, provider, place, digest, masked, shaped }: shaped is true when the
   *   credential has the shape of a provider's key (RequestGate.keyShaped).
   */
  addOwnKey(k) {
    if (this.visit === null || k === null || typeof k !== "object") {
      return;
    }
    const digest = String(k.digest);
    // Noted before the list's limits, so a token sent again in a later visit is known even
    // when that visit lists no more own keys; a token already noted adds no entry.
    if (this.sentVisits.has(digest) || this.sentVisits.size < PageEvidence.MAX_ENTRIES) {
      PageEvidence.addVisit(this.sentVisits, digest, this.reading.seq);
    }
    const seen = `${k.digest}\n${k.provider}\n${k.place}`;
    if (this.ownKeySeen.has(seen) || this.full("ownKeys")) {
      return;
    }
    this.ownKeySeen.add(seen);
    const entry = {
      at: typeof k.at === "number" ? k.at : this.now(),
      provider: k.provider === undefined || k.provider === null ? null : String(k.provider),
      place: this.mask(k.place),
      foundIn: "none",
      firebase: false,
      scriptUrl: null,
      perVisit: false,
      masked: this.mask(k.masked),
    };
    this.ownDigests.set(entry, {
      digest: digest,
      shaped: k.shaped === true,
    });
    this.trace(entry);
    this.visit.ownKeys.push(entry);
  }

  /**
   * Fill an own key's foundIn, firebase and scriptUrl from traceCredential(), and
   * perVisit: true for a token of no key's shape that the site makes for each visit, whose
   * foundIn and scriptUrl then name the copy that shows it (perVisitPlace).
   *
   * :param entry: An OwnKeyEvidence.
   */
  trace(entry) {
    const own = this.ownDigests.get(entry);
    if (own === undefined) {
      return;
    }
    const found = this.traceCredential(own.digest);
    entry.foundIn = found.foundIn;
    entry.firebase = found.firebase;
    entry.scriptUrl = found.scriptUrl;
    entry.perVisit = false;
    // A credential in a key's shape is a key written in the page wherever it is found.
    if ((found.foundIn !== "script" && found.foundIn !== "document") || own.shaped) {
      return;
    }
    const place = this.perVisitPlace(own.digest);
    if (place !== null) {
      // The key names the copy that shows the token changed between visits.
      entry.foundIn = place.foundIn;
      entry.scriptUrl = place.url;
      entry.perVisit = true;
    }
  }

  /**
   * Find the script or document that shows a token is one the site makes for each visit.
   * The page sent the token in one visit only, no script or document of another visit held
   * it, and the check read one that held it fully in that visit and in at least one other.
   *
   * :param digest: The token's digest.
   * :return: That body's place ({ url, foundIn, visit, resource }), or null when the token
   *   is no such token.
   */
  perVisitPlace(digest) {
    const first = this.scriptKeys.get(digest);
    if (first === undefined || this.seenAgain.has(digest)) {
      return null;
    }
    const sent = this.sentVisits.get(digest);
    if (sent !== undefined && sent.length > 1) {
      // A token the site makes for each visit can't come back in another visit.
      return null;
    }
    // Every body of its visit that held it counts, so the order the reads end in doesn't
    // change the verdict.
    const places = [first];
    const others = this.alsoIn.get(digest);
    if (others !== undefined) {
      for (const place of others) {
        places.push(place);
      }
    }
    for (const place of places) {
      const visits = place.resource === null ? undefined : this.fullReads.get(place.resource);
      if (visits !== undefined && visits.length >= 2 && visits.includes(first.visit)) {
        return place;
      }
    }
    return null;
  }

  /**
   * Trace every own key of some visits again.
   *
   * :param visits: VisitEvidence entries.
   */
  traceVisits(visits) {
    for (const visit of visits) {
      for (const entry of visit.ownKeys) {
        this.trace(entry);
      }
    }
  }

  /**
   * Say where a credential came from: a script or document the page loaded, an XHR or
   * fetch answer of the site's own origin, or neither.
   *
   * :param digest: The credential's digest (PageEvidence.digest()).
   * :return: { foundIn: "script"|"document"|"fetched"|"none", firebase, scriptUrl }.
   */
  traceCredential(digest) {
    const found = this.scriptKeys.get(digest);
    if (found !== undefined) {
      return {
        foundIn: found.foundIn,
        firebase: found.firebase,
        scriptUrl: found.url,
      };
    }
    const fetched = this.fetchedKeys.get(digest);
    if (fetched !== undefined) {
      return {
        foundIn: "fetched",
        firebase: false,
        scriptUrl: fetched.url,
      };
    }
    return {
      foundIn: "none",
      firebase: false,
      scriptUrl: null,
    };
  }

  /**
   * Add the guard proxy's refusals to the visit.
   *
   * :param entries: ProxyLogEntry entries from GuardProxy.takeLog(); others than
   *   refusals are left out.
   */
  addProxyLog(entries) {
    if (this.visit === null) {
      return;
    }
    for (const entry of PageEvidence.listOf(entries)) {
      if (entry === null || typeof entry !== "object" || entry.verdict !== "refused" || this.full("proxyRefusals")) {
        continue;
      }
      this.visit.proxyRefusals.push({
        at: this.proxyTime(entry.at),
        host: this.mask(entry.host),
        port: typeof entry.port === "number" ? entry.port : Number(entry.port) || 0,
        address: this.maskOrNull(entry.address),
        reason: entry.reason === undefined || entry.reason === null ? null : String(entry.reason),
      });
    }
  }

  /**
   * Turn a proxy log time into visit milliseconds: the proxy's clock gives epoch
   * milliseconds by default.
   *
   * :param at: The entry's time.
   * :return: Milliseconds since the visit began.
   */
  proxyTime(at) {
    if (typeof at !== "number") {
      return this.now();
    }
    return at > 100000000000 && at >= this.started ? at - this.started : at;
  }

  /**
   * Record a CORS preflight that was refused or got no answer.
   *
   * :param f: { at, origin, path, status, corsError, errorText, carried, turnText }.
   */
  addPreflightFailure(f) {
    if (this.visit === null || f === null || typeof f !== "object" || this.full("preflightFailures")) {
      return;
    }
    this.visit.preflightFailures.push({
      at: typeof f.at === "number" ? f.at : this.now(),
      origin: this.mask(f.origin),
      path: this.maskUrl(f.path),
      status: typeof f.status === "number" ? f.status : null,
      corsError: this.maskOrNull(f.corsError),
      errorText: this.maskOrNull(f.errorText),
      carried: f.carried === true,
      turnText: f.turnText === true,
    });
  }

  /**
   * Record that the script's marker showed, the first time.
   *
   * :param where: "top" or "frame".
   */
  markMarker(where) {
    if (this.visit !== null && this.visit.markerSeen === null) {
      this.visit.markerSeen = {
        at: this.now(),
        where: where === "frame" ? "frame" : "top",
      };
    }
  }

  /**
   * Record a console error or warning, at most MAX_CONSOLE a visit.
   *
   * :param entry: { at, type, text }.
   */
  addConsole(entry) {
    if (this.visit === null || entry === null || typeof entry !== "object" || this.visit.console.length >= PageEvidence.MAX_CONSOLE) {
      return;
    }
    this.visit.console.push({
      at: typeof entry.at === "number" ? entry.at : this.now(),
      type: entry.type === undefined ? "error" : String(entry.type),
      text: PageEvidence.cut(this.mask(entry.text), PageEvidence.MAX_QUOTE),
    });
  }

  /**
   * Record a time or size limit that was hit.
   *
   * :param what: Words such as "try 12 minutes".
   */
  addLimit(what) {
    if (this.visit !== null && !this.full("limits")) {
      this.visit.limits.push({
        at: this.now(),
        what: this.mask(PageEvidence.wordsOf(what)),
      });
    }
  }

  /**
   * Record one of the evidence's own limits once per visit.
   *
   * :param name: The list that hit its limit.
   * :param what: Words for the limit.
   */
  noteLimit(name, what) {
    this.noteLimitIn(this.reading, name, what);
  }

  /**
   * Record one of the evidence's own limits once in a given visit: the current one, or an
   * earlier one whose body was read after it ended.
   *
   * :param reading: The visit's reading state (resetVisitState).
   * :param name: The list that hit its limit.
   * :param what: Words for the limit.
   */
  noteLimitIn(reading, name, what) {
    if (reading.noted.has(name)) {
      return;
    }
    reading.noted.add(name);
    if (reading.record === this.visit) {
      this.addLimit(what);
      return;
    }
    if (reading.record !== null && reading.record.limits.length < PageEvidence.MAX_ENTRIES) {
      reading.record.limits.push({
        at: this.clock() - reading.record.startedAt,
        what: this.mask(PageEvidence.wordsOf(what)),
      });
    }
  }

  /**
   * Say whether a visit list is full, noting the limit the first time.
   *
   * :param name: The list's name.
   * :return: True when it holds MAX_ENTRIES entries.
   */
  full(name) {
    if (this.visit[name].length < PageEvidence.MAX_ENTRIES) {
      return false;
    }
    this.noteLimit(name, `more than ${PageEvidence.MAX_ENTRIES} entries in ${name}: later ones were not recorded`);
    return true;
  }

  /**
   * Record that the page crashed or stopped answering.
   *
   * :param what: Words about it, or the driver's crash info, whose what, reason or
   *   message is used.
   */
  setCrash(what) {
    if (this.visit !== null) {
      this.visit.crash = {
        at: this.now(),
        what: this.mask(PageEvidence.wordsOf(what)),
      };
    }
  }

  /**
   * Give the words of a value: a text as it is, or an object's what, reason or message.
   *
   * :param value: A text or an object.
   * :return: The words.
   */
  static wordsOf(value) {
    if (value === null || typeof value !== "object") {
      return value === null || value === undefined ? "" : String(value);
    }
    for (const name of ["what", "reason", "message", "errorText"]) {
      if (typeof value[name] === "string") {
        return value[name];
      }
    }
    return JSON.stringify(value);
  }

  /**
   * Handle a Network event from a page, frame or worker session: status and CORS errors
   * by network id; the initiator stack's script origins and the sending document's
   * origin (never headers); the decoded size received so far; for a Script or Document
   * that finished loading, its body's SHA-256 and the digests of the key-shaped strings
   * in it; and key digests in the site's own XHR and fetch answers.
   *
   * :param sessionId: The DevTools session that sent the event.
   * :param method: The event's method, such as "Network.loadingFinished".
   * :param params: The event's parameters.
   * :param cdp: The CdpPipe, to read response bodies on that session.
   */
  async onNetworkEvent(sessionId, method, params, cdp) {
    if (params === null || typeof params !== "object" || this.visit === null) {
      return;
    }
    if (method === "Network.requestWillBeSent") {
      this.noteWillBeSent(sessionId, params);
    } else if (method === "Network.responseReceived") {
      this.noteResponse(params);
    } else if (method === "Network.dataReceived") {
      this.noteData(params);
    } else if (method === "Network.loadingFailed") {
      this.noteFailed(params);
    } else if (method === "Network.loadingFinished") {
      const job = this.noteFinished(sessionId, params, cdp);
      this.pending.add(job);
      try {
        await job;
      } finally {
        this.pending.delete(job);
      }
    }
  }

  /**
   * Give the Network data kept for a network id, made when first seen.
   *
   * :param id: The network id.
   * :return: The data, or null when the visit holds too many.
   */
  netInfo(id) {
    let info = this.net.get(id);
    if (info !== undefined) {
      return info;
    }
    if (this.net.size >= PageEvidence.MAX_ENTRIES * 2) {
      return null;
    }
    info = {
      type: null,
      url: null,
      sessionId: null,
      where: "top",
      tryNumber: null,
      initiatorOrigins: [],
      frameOrigin: null,
      status: null,
      failed: null,
      corsError: null,
      // The body's decoded bytes so far, from Network.dataReceived.
      decoded: 0,
      // The visit it came in, so a body read after the next visit began counts there.
      reading: this.reading,
    };
    this.net.set(id, info);
    return info;
  }

  /**
   * Add a chunk's decoded size to its request's total.
   *
   * :param params: Network.dataReceived's parameters.
   */
  noteData(params) {
    const info = this.net.get(params.requestId);
    if (info !== undefined && typeof params.dataLength === "number" && params.dataLength > 0) {
      info.decoded += params.dataLength;
    }
  }

  /**
   * Keep a request's type, URL, initiator origins and frame origin, and give the status
   * of a redirect to the earlier hops of the same network id.
   *
   * :param sessionId: The sending session.
   * :param params: Network.requestWillBeSent's parameters.
   */
  noteWillBeSent(sessionId, params) {
    const info = this.netInfo(params.requestId);
    if (info === null) {
      return;
    }
    const request = params.request !== null && typeof params.request === "object" ? params.request : {};
    if (params.redirectResponse && typeof params.redirectResponse.status === "number") {
      for (const entry of this.byNetwork.get(params.requestId) || []) {
        if (entry.status === null) {
          entry.status = params.redirectResponse.status;
        }
      }
    }
    info.type = typeof params.type === "string" ? params.type : info.type;
    info.url = typeof request.url === "string" ? request.url : info.url;
    info.sessionId = sessionId;
    info.where = this.whereOf(sessionId, params);
    info.tryNumber = this.currentTry !== null && this.visit.mode !== "real" ? this.currentTry.try : null;
    info.initiatorOrigins = PageEvidence.initiatorOrigins(params.initiator);
    info.frameOrigin = PageEvidence.originOf(params.documentURL);
    for (const entry of this.byNetwork.get(params.requestId) || []) {
      entry.initiatorOrigins = info.initiatorOrigins.slice();
      entry.frameOrigin = info.frameOrigin;
    }
  }

  /**
   * Say where a request was made: the top document, a frame, or a worker. The visit's
   * first document is the top one; a session that loads a document is a frame's.
   *
   * :param sessionId: The sending session.
   * :param params: Network.requestWillBeSent's parameters.
   * :return: "top", "frame" or "worker".
   */
  whereOf(sessionId, params) {
    if (params.type === "Document") {
      if (this.topSession === null) {
        this.topSession = sessionId;
        this.topFrame = params.frameId === undefined ? null : params.frameId;
      }
      this.documentSessions.add(sessionId);
    }
    if (sessionId === this.topSession) {
      return params.frameId !== undefined && this.topFrame !== null && params.frameId !== this.topFrame ? "frame" : "top";
    }
    return this.documentSessions.has(sessionId) ? "frame" : "worker";
  }

  /**
   * Gather the distinct origins of the script URLs on an initiator stack, async parents
   * included, in order.
   *
   * :param initiator: Network.requestWillBeSent's initiator.
   * :return: At most MAX_INITIATORS http(s) origins.
   */
  static initiatorOrigins(initiator) {
    const origins = [];
    if (initiator === null || typeof initiator !== "object") {
      return origins;
    }
    let stack = initiator.stack;
    let parents = 0;
    let frames = 0;
    while (stack !== null && typeof stack === "object" && parents <= PageEvidence.MAX_PARENTS) {
      for (const frame of PageEvidence.listOf(stack.callFrames)) {
        frames += 1;
        if (frames > PageEvidence.MAX_FRAMES) {
          return origins;
        }
        const origin = PageEvidence.originOf(frame !== null && typeof frame === "object" ? frame.url : null);
        if (origin !== null && !origins.includes(origin)) {
          origins.push(origin);
          if (origins.length >= PageEvidence.MAX_INITIATORS) {
            return origins;
          }
        }
      }
      stack = stack.parent;
      parents += 1;
    }
    return origins;
  }

  /**
   * Keep a response's status and type.
   *
   * :param params: Network.responseReceived's parameters.
   */
  noteResponse(params) {
    const info = this.netInfo(params.requestId);
    const response = params.response !== null && typeof params.response === "object" ? params.response : {};
    const status = typeof response.status === "number" ? response.status : null;
    if (info !== null) {
      info.status = status;
      info.type = typeof params.type === "string" ? params.type : info.type;
      if (info.url === null && typeof response.url === "string") {
        info.url = response.url;
      }
    }
    for (const entry of this.byNetwork.get(params.requestId) || []) {
      if (entry.status === null) {
        entry.status = status;
      }
    }
  }

  /**
   * Keep a request's failure and CORS error.
   *
   * :param params: Network.loadingFailed's parameters.
   */
  noteFailed(params) {
    const info = this.netInfo(params.requestId);
    const failed = typeof params.errorText === "string" ? params.errorText : "failed";
    const cors = params.corsErrorStatus !== null && typeof params.corsErrorStatus === "object" && typeof params.corsErrorStatus.corsError === "string"
      ? params.corsErrorStatus.corsError
      : null;
    if (info !== null) {
      info.failed = failed;
      info.corsError = cors;
    }
    for (const entry of this.byNetwork.get(params.requestId) || []) {
      if (entry.failed === null) {
        entry.failed = failed;
        entry.corsError = cors;
      }
    }
  }

  /**
   * Read a finished body when the evidence needs it: a script or document is hashed and
   * searched for key-shaped strings and long tokens, and a copy read in full is noted for
   * its visit; an XHR or fetch answer of the site's own origin is searched for them. The
   * body counts for the visit it came in, even when the read ends in the next one.
   *
   * :param sessionId: The session that loaded it.
   * :param params: Network.loadingFinished's parameters.
   * :param cdp: The CdpPipe.
   */
  async noteFinished(sessionId, params, cdp) {
    const info = this.net.get(params.requestId);
    if (info === undefined || info.url === null) {
      return;
    }
    const reading = info.reading;
    const hashed = PageEvidence.HASHED_TYPES.includes(info.type);
    const fetched = PageEvidence.FETCHED_TYPES.includes(info.type) && PageEvidence.originOf(info.url) === this.facts.siteOrigin;
    if (!hashed && !fetched) {
      return;
    }
    const url = this.maskUrl(info.url);
    // The decoded size counts too: a small compressed body can decode to more than one
    // DevTools message may carry, and reading it would end the pipe.
    const size = Math.max(typeof params.encodedDataLength === "number" ? params.encodedDataLength : 0, info.decoded);
    if (size > PageEvidence.MAX_SCRIPT_BYTES) {
      if (hashed) {
        this.addScript(info, url, null, size);
      }
      return;
    }
    const bytes = await this.readBody(cdp, params.requestId, sessionId);
    if (bytes === null) {
      return;
    }
    if (bytes.length > PageEvidence.MAX_SCRIPT_BYTES) {
      if (hashed) {
        this.addScript(info, url, null, bytes.length);
      }
      return;
    }
    const text = bytes.toString("utf8");
    if (hashed) {
      this.addScript(info, url, createHash("sha256").update(bytes).digest("hex"), bytes.length);
      const resource = PageEvidence.digest(PageEvidence.resourceOf(info.url));
      if (this.keepKeys(text, url, info.type === "Document" ? "document" : "script", this.scriptKeys, reading, resource)) {
        this.noteFullRead(resource, reading.seq);
      }
    } else {
      this.keepKeys(text, url, "fetched", this.fetchedKeys, reading, null);
    }
  }

  /**
   * Give the resource a URL names: its origin and path, without query or fragment.
   *
   * :param url: The URL text.
   * :return: The origin and path, or the text before any "?" or "#" when it doesn't parse.
   */
  static resourceOf(url) {
    try {
      const parsed = new URL(url);
      return `${parsed.origin}${parsed.pathname}`;
    } catch (error) {
      return String(url).split(/[?#]/)[0];
    }
  }

  /**
   * Note that a script or document was read in full in a visit, so its copies can be
   * compared across visits.
   *
   * :param resource: The digest of its origin and path.
   * :param seq: The visit's number.
   */
  noteFullRead(resource, seq) {
    PageEvidence.addVisit(this.fullReads, resource, seq);
  }

  /**
   * Add a visit's number to the list a map keeps for a key, once.
   *
   * :param map: The Map from key to a list of visit numbers.
   * :param key: The key.
   * :param seq: The visit's number.
   */
  static addVisit(map, key, seq) {
    let visits = map.get(key);
    if (visits === undefined) {
      visits = [];
      map.set(key, visits);
    }
    // At most one entry per visit of the check.
    if (!visits.includes(seq)) {
      visits.push(seq);
    }
  }

  /**
   * Read a response body over DevTools.
   *
   * :param cdp: The CdpPipe.
   * :param requestId: The network id.
   * :param sessionId: The session that loaded it.
   * :return: The bytes, or null when it could not be read.
   */
  async readBody(cdp, requestId, sessionId) {
    if (cdp === null || cdp === undefined || typeof cdp.send !== "function") {
      return null;
    }
    try {
      const reply = await cdp.send("Network.getResponseBody", {
        requestId: requestId,
      }, sessionId, PageEvidence.BODY_LIMIT_MS);
      if (reply === null || typeof reply !== "object" || typeof reply.body !== "string") {
        return null;
      }
      return Buffer.from(reply.body, reply.base64Encoded === true ? "base64" : "utf8");
    } catch (error) {
      // A body Chrome no longer holds is left out of the evidence.
      return null;
    }
  }

  /**
   * List a script or document: one entry per URL and hash, with the tries it was seen in.
   *
   * :param info: The request's Network data.
   * :param url: The masked URL.
   * :param sha256: The body's hash, or null when it was too large to read.
   * :param bytes: The body's size.
   */
  addScript(info, url, sha256, bytes) {
    const key = `${url}\n${sha256}`;
    let entry = this.scriptIndex.get(key);
    if (entry === undefined) {
      if (this.scriptList.length >= PageEvidence.MAX_SCRIPTS) {
        this.scriptsOver += 1;
        if (this.scriptsOver === 1 && this.visit !== null) {
          this.noteLimit("scripts", `more than ${PageEvidence.MAX_SCRIPTS} scripts and documents: later ones were not listed`);
        }
        return;
      }
      entry = {
        url: url,
        sha256: sha256,
        bytes: bytes,
        where: info.where,
        tries: [],
      };
      this.scriptIndex.set(key, entry);
      this.scriptList.push(entry);
    }
    if (info.tryNumber !== null && !entry.tries.includes(info.tryNumber)) {
      entry.tries.push(info.tryNumber);
    }
  }

  /**
   * Keep the digest of each key-shaped string in a text (SecretScan.PATTERNS), then of
   * each long token in it (keepTokens), with where it was found, so a credential of any
   * shape can be traced. The first place found is kept, with the visit and resource; a
   * digest found again is compared with it (noteSeen).
   *
   * :param text: The body text.
   * :param url: The masked URL it came from.
   * :param foundIn: "script", "document" or "fetched".
   * :param map: The private map to add to.
   * :param reading: The reading state of the visit the body came in (resetVisitState).
   * :param resource: The digest of the body's origin and path, or null.
   * :return: True when no limit cut the reading of its tokens.
   */
  keepKeys(text, url, foundIn, map, reading, resource) {
    // One place serves every token of the body.
    const place = {
      url: url,
      foundIn: foundIn,
      firebase: false,
      visit: reading.seq,
      resource: resource,
    };
    for (const match of SecretScan.matches(text)) {
      const digest = PageEvidence.digest(match.text);
      const known = map.get(digest);
      if (known !== undefined) {
        this.noteSeen(digest, known, place, map, reading);
        continue;
      }
      map.set(digest, {
        url: url,
        foundIn: foundIn,
        firebase: match.entry.firebase === true && SecretScan.nearFirebaseField(text, match.index, match.text.length),
        visit: reading.seq,
        resource: resource,
      });
    }
    return this.keepTokens(text, place, map, reading);
  }

  /**
   * Note a digest found again. A script or document digest found in another visit than
   * the one it was first found in, in any resource, goes into seenAgain; one found in
   * another resource of the same visit gets that body's place in alsoIn.
   *
   * :param digest: The digest.
   * :param known: The place it was first found.
   * :param place: The place it was found now.
   * :param map: The map it is in.
   * :param reading: The reading state of the visit the body came in.
   */
  noteSeen(digest, known, place, map, reading) {
    if (map !== this.scriptKeys) {
      return;
    }
    if (known.visit !== place.visit) {
      this.seenAgain.add(digest);
      return;
    }
    if (place.resource === null || place.resource === known.resource || reading.shared >= PageEvidence.MAX_SHARED_TOKENS) {
      return;
    }
    let others = this.alsoIn.get(digest);
    if (others === undefined) {
      others = [];
      this.alsoIn.set(digest, others);
    }
    if (others.length >= PageEvidence.MAX_TOKEN_PLACES) {
      return;
    }
    for (const other of others) {
      if (other.resource === place.resource) {
        return;
      }
    }
    others.push(place);
    reading.shared += 1;
  }

  /**
   * Keep only the digest of each long token in a text: a run of MIN_TOKEN to MAX_TOKEN of
   * the characters keys and bearer tokens are made of, and each part of a run split at an
   * "=" that is not padding. A digest already kept goes to noteSeen instead, and each run
   * is read once a body, so a body of repeated or known tokens costs little.
   *
   * :param text: The body text.
   * :param place: The body's place, shared by its tokens: { url, foundIn, firebase, visit,
   *   resource }.
   * :param map: The private map to add to.
   * :param reading: The reading state of the visit the body came in.
   * :return: True when every token of the text was read, false when a limit cut it, which
   *   the visit notes: MAX_BODY_DIGESTS digests worked out or MAX_BODY_TOKENS new ones kept
   *   in a body, or MAX_VISIT_TOKENS kept in the visit.
   */
  keepTokens(text, place, map, reading) {
    if (reading.tokens >= PageEvidence.MAX_VISIT_TOKENS) {
      // The visit kept all it may, so the body is not read for tokens at all.
      if (text.search(PageEvidence.TOKEN_RUN) === -1) {
        return true;
      }
      this.noteLimitIn(reading, "visitTokens", PageEvidence.visitTokensWords());
      return false;
    }
    const seen = new Set();
    let kept = 0;
    let digests = 0;
    for (const run of text.matchAll(PageEvidence.TOKEN_RUN)) {
      if (seen.has(run[0])) {
        continue;
      }
      seen.add(run[0]);
      for (const token of PageEvidence.tokenParts(run[0])) {
        if (token.length < PageEvidence.MIN_TOKEN || token.length > PageEvidence.MAX_TOKEN) {
          continue;
        }
        if (digests >= PageEvidence.MAX_BODY_DIGESTS) {
          this.noteLimitIn(reading, "bodyTokens", PageEvidence.bodyTokensWords());
          return false;
        }
        digests += 1;
        const digest = PageEvidence.digest(token);
        const known = map.get(digest);
        if (known !== undefined) {
          this.noteSeen(digest, known, place, map, reading);
          continue;
        }
        if (kept >= PageEvidence.MAX_BODY_TOKENS) {
          this.noteLimitIn(reading, "bodyTokens", PageEvidence.bodyTokensWords());
          return false;
        }
        if (reading.tokens >= PageEvidence.MAX_VISIT_TOKENS) {
          this.noteLimitIn(reading, "visitTokens", PageEvidence.visitTokensWords());
          return false;
        }
        map.set(digest, place);
        kept += 1;
        reading.tokens += 1;
      }
    }
    return true;
  }

  /**
   * Give the limit a body with too many long tokens notes.
   *
   * :return: The words.
   */
  static bodyTokensWords() {
    return `more than ${PageEvidence.MAX_BODY_TOKENS} long tokens in one script or answer: later ones were not kept to trace keys`;
  }

  /**
   * Give the limit a visit with too many long tokens notes.
   *
   * :return: The words.
   */
  static visitTokensWords() {
    return `more than ${PageEvidence.MAX_VISIT_TOKENS} long tokens in one visit's scripts and answers: later ones were not kept to trace keys`;
  }

  /**
   * Give the tokens of one run: the run, and, when an "=" inside it is not padding, its
   * parts, such as the value in "key=VALUE".
   *
   * :param run: A run of TOKEN_RUN.
   * :return: The tokens, the run first.
   */
  static tokenParts(run) {
    const parts = [run];
    if (/=[^=]/.test(run)) {
      for (const piece of run.matchAll(PageEvidence.TOKEN_PIECE)) {
        parts.push(piece[0]);
      }
    }
    return parts;
  }

  /**
   * Wait for every response body still being read, so traces and scripts are complete.
   */
  async idle() {
    while (this.pending.size) {
      await Promise.allSettled(Array.from(this.pending));
    }
  }

  /**
   * Keep the real request's outcome, masked. The real visit open now, or the last one,
   * keeps its fault, so a fallback to the key path can be read later.
   *
   * :param outcome: The RealOutcome, or null.
   */
  setReal(outcome) {
    this.real = outcome === null || outcome === undefined ? null : this.deepMask(outcome);
    if (this.realList.length && this.real !== null) {
      this.realList[this.realList.length - 1].fault = typeof this.real.fault === "string" ? this.real.fault : null;
    }
  }

  /**
   * Mark that the next visits are real-request visits, outside any try.
   *
   * :return: How many real visits there are so far.
   */
  addRealVisit() {
    if (this.visit !== null) {
      this.endVisit();
    }
    this.realMode = true;
    return this.realList.length;
  }

  /**
   * Record the working path (EvidenceFile.path), which PageCheck.lastTry() reads.
   *
   * :param value: { planned, used, provider, fakeKeyOrder, pageUrl, siteFallback }.
   */
  setPath(value) {
    if (value === null || typeof value !== "object") {
      this.path = null;
      return;
    }
    this.path = {
      planned: value.planned === undefined ? null : value.planned,
      used: value.used === undefined ? null : value.used,
      provider: value.provider === undefined ? null : value.provider,
      fakeKeyOrder: PageEvidence.strings(value.fakeKeyOrder),
      pageUrl: this.maskUrl(value.pageUrl === undefined ? this.facts.pageUrl : value.pageUrl),
      siteFallback: value.siteFallback === true,
    };
  }

  /**
   * Record the known provider origins (KeyVault.providerOrigins() at check time).
   *
   * :param origins: The origins.
   */
  setProviderOrigins(origins) {
    this.providerOrigins = PageEvidence.strings(origins);
  }

  /**
   * Continue from a saved evidence file, so a later real visit adds to it (the batch's
   * last try). The constructor's facts are kept.
   *
   * :param file: A saved EvidenceFile.
   */
  restore(file) {
    if (file === null || typeof file !== "object") {
      return;
    }
    this.chrome = typeof file.chrome === "string" ? file.chrome : this.chrome;
    if (file.path !== null && typeof file.path === "object") {
      this.setPath(file.path);
    }
    this.tryList = PageEvidence.listOf(file.tries).slice();
    this.realList = PageEvidence.listOf(file.realVisits).slice();
    this.real = file.real !== null && typeof file.real === "object" ? file.real : null;
    this.scriptList = PageEvidence.listOf(file.scripts).slice();
    this.scriptIndex = new Map();
    for (const entry of this.scriptList) {
      this.scriptIndex.set(`${entry.url}\n${entry.sha256}`, entry);
    }
    if (Array.isArray(file.providerOrigins) && !this.providerOrigins.length) {
      this.providerOrigins = PageEvidence.strings(file.providerOrigins);
    }
    if (Array.isArray(file.providers) && !this.providers.length) {
      this.providers = PageEvidence.providerList(file.providers);
    }
  }

  /**
   * Return the tries recorded so far.
   *
   * :return: The TryEvidence list.
   */
  tries() {
    return this.tryList;
  }

  /**
   * Give the layout the check drove the page with: the last one a scripted visit found.
   *
   * :return: "reference", "marks", "generic" or null.
   */
  driver() {
    let layout = null;
    for (const tryEvidence of this.tryList) {
      for (const visit of PageEvidence.listOf(tryEvidence.visits)) {
        if (typeof visit.layout === "string") {
          layout = visit.layout;
        }
      }
    }
    return layout;
  }

  /**
   * Build the evidence file, with every string masked once more. Own keys still untraced
   * are traced again, since a body may have arrived late.
   *
   * :param verdict: The PageVerdict to keep with it, or null.
   * :return: The EvidenceFile.
   */
  toJson(verdict) {
    for (const tryEvidence of this.tryList) {
      this.traceVisits(PageEvidence.listOf(tryEvidence.visits));
    }
    this.traceVisits(this.realList);
    const file = {
      version: PageEvidence.VERSION,
      url: this.facts.url,
      pageUrl: this.facts.pageUrl,
      chrome: this.chrome,
      run: {
        batch: this.run.batch,
        localSite: this.run.localSite,
        scriptedOnly: this.run.scriptedOnly,
      },
      driver: this.driver(),
      facts: this.facts,
      providerOrigins: this.providerOrigins,
      path: this.path,
      tries: this.tryList,
      real: this.real,
      realVisits: this.realList,
      scripts: this.scriptList,
      verdict: verdict === undefined ? null : verdict,
    };
    if (this.providers.length) {
      file.providers = this.providers;
    }
    return this.deepMask(file);
  }

  /**
   * Write the evidence file, after the bodies still being read.
   *
   * :param file: The file's path.
   * :param verdict: The PageVerdict to keep with it, or null.
   */
  async save(file, verdict) {
    await this.idle();
    await mkdir(path.dirname(file), {
      recursive: true,
    });
    await writeFile(file, `${Report.json(this.toJson(verdict))}\n`, "utf8");
  }

  /**
   * Copy strings from a list, masked and cut, at most a number of them.
   *
   * :param list: The list, or anything else.
   * :param most: The most items to keep.
   * :param max: The most characters of each.
   * :return: The masked strings.
   */
  maskedList(list, most, max) {
    const copies = [];
    for (const item of PageEvidence.listOf(list)) {
      if (copies.length >= most) {
        break;
      }
      if (item === null || item === undefined) {
        continue;
      }
      copies.push(PageEvidence.cut(this.mask(item), max));
    }
    return copies;
  }

  /**
   * Copy the provider rows messages need: id, name and key variable.
   *
   * :param list: Rows with id or provider, name and variable.
   * :return: [{ id, name, variable }].
   */
  static providerList(list) {
    const rows = [];
    for (const entry of PageEvidence.listOf(list)) {
      if (entry === null || typeof entry !== "object") {
        continue;
      }
      const id = entry.id === undefined ? entry.provider : entry.id;
      if (typeof id !== "string") {
        continue;
      }
      rows.push({
        id: id,
        name: typeof entry.name === "string" ? entry.name : id,
        variable: typeof entry.variable === "string" ? entry.variable : null,
      });
    }
    return rows;
  }

  /**
   * Give a URL's http(s) origin. A blob URL gives the origin it was made on.
   *
   * :param url: The URL text.
   * :return: The origin, or null.
   */
  static originOf(url) {
    if (typeof url !== "string" || url === "") {
      return null;
    }
    try {
      const origin = new URL(url).origin;
      return origin.startsWith("http://") || origin.startsWith("https://") ? origin : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Copy the strings of a list.
   *
   * :param list: The list, or anything else.
   * :return: The strings.
   */
  static strings(list) {
    const copies = [];
    for (const item of PageEvidence.listOf(list)) {
      if (typeof item === "string") {
        copies.push(item);
      }
    }
    return copies;
  }

  /**
   * Return a value when it is a list, else an empty list.
   *
   * :param value: Any value.
   * :return: The list.
   */
  static listOf(value) {
    return Array.isArray(value) ? value : [];
  }

  /**
   * Cut a text to a length, ending it with "…" when cut.
   *
   * :param text: The text.
   * :param max: The most characters to keep.
   * :return: The text.
   */
  static cut(text, max) {
    const value = String(text);
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
  }
}
