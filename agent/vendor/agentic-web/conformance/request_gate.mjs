// The request gate: the page check's first gate, inside Chrome, for every request a visit's page makes.

import { createHash } from "node:crypto";
import { AddressRules } from "./address_rules.mjs";
import { ModelWire } from "./model_wire.mjs";
import { SecretScan } from "./secret_scan.mjs";

/**
 * Decides what happens to every request Chrome pauses at the Fetch request stage, from
 * every target of a visit, by the page check's 12 rules (see decide()).
 *
 * It answers model requests from the visit's scripted model, hands the one real request
 * to the real exchange, gives the guard proxy a ticket for each host and port it lets
 * out, and opens and closes a call window around each script call to an action, a
 * partner, a link or an MCP tool. A request that never paused, such as a POST whose CORS
 * preflight failed, it learns from the Network events the page driver passes on.
 *
 * Every decision goes into the evidence. A response-stage pause never does, and becomes
 * no RequestRecord: after the swap it holds the runner's key, so it goes straight to the
 * real exchange.
 */
export class RequestGate {
  /**
   * The methods that write. sendBeacon's Ping is a POST, so it counts too.
   */
  static WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

  /**
   * The request types that may still go out during a call to an irreversible action.
   */
  static STATIC_TYPES = ["Script", "Stylesheet", "Image", "Font"];

  /**
   * Request types the browser sends by itself, so they are never the action's write.
   */
  static SELF_SENT_TYPES = ["CSPViolationReport"];

  /**
   * The path of a site's agent manifest.
   */
  static MANIFEST_PATH = /\/agent-manifest\.json$/;

  /**
   * How long Chrome may keep a preflight the gate answered, in seconds.
   */
  static PREFLIGHT_MAX_AGE = "600";

  /**
   * How long the gate keeps a request's Network.requestWillBeSent data while waiting to
   * link it to a preflight, in milliseconds.
   */
  static PENDING_MS = 60000;

  /**
   * The most requests whose Network data the gate keeps at once, so a page sending a
   * flood of writes cannot fill the check's memory.
   */
  static MAX_PENDING = 1000;

  /**
   * The most body bytes the gate keeps in that data at once (16 MB).
   */
  static PENDING_BYTES = 16777216;

  /**
   * The most network ids the gate remembers per visit as paused or linked.
   */
  static MAX_IDS = 100000;

  /**
   * How long an MCP discovery request counts as out, in milliseconds, when no Network
   * event says it finished. A request with no network id never ends otherwise.
   */
  static DISCOVERY_MS = 60000;

  /**
   * The most characters of a request searched for the turn's text.
   */
  static MAX_TEXT = 2000000;

  /**
   * The most characters kept of an error's message.
   */
  static MAX_ERROR = 200;

  /**
   * The most characters of a tool call's arguments a progress line shows.
   */
  static ARGS_LIMIT = 160;

  /**
   * The cookie in which the reference runtime keeps its key setup on the developer's own
   * computer (runtime/byok.js:12). It only goes to the site's own loopback origin.
   */
  static BYOK_COOKIE = "nsweb_byok_profiles_v1";

  /**
   * Keep the parts the gate works with. Nothing is paused until attach().
   *
   * :param deps: { cdp, proxy, match, keys, exchange, evidence, now, say }: cdp is a
   *   CdpPipe or FakeCdp; proxy has allow, cut, uncut, shut, closeTunnels and resetVisit;
   *   match is an AgentMatch; keys a KeyVault; exchange a RealExchange; evidence a
   *   PageEvidence; now() gives milliseconds since the visit started; say(), when given,
   *   prints a progress line for each model request the script answers.
   */
  constructor(deps) {
    const given = deps !== null && typeof deps === "object" ? deps : {};
    this.cdp = given.cdp;
    this.proxy = given.proxy;
    this.match = given.match || null;
    this.keys = given.keys;
    this.exchange = given.exchange;
    this.evidence = given.evidence;
    this.say = typeof given.say === "function" ? given.say : null;
    this.clock = typeof given.now === "function" ? given.now : this.sinceVisit.bind(this);
    this.state = null;
    this.model = null;
    this.visitOpen = false;
    this.attached = false;
    this.windowHandler = null;
    // Problems met while handling events: command timeouts and bugs (takeErrors()).
    this.errors = [];
    // Event handlers still running, for idle().
    this.running = new Set();
    // The plan decide() accepted for rule 2, taken at once by the caller.
    this.acceptedPlan = null;
    this.resetVisit();
  }

  /**
   * Give milliseconds since the visit began, when no clock was given.
   *
   * :return: The milliseconds.
   */
  sinceVisit() {
    return Date.now() - this.visitStart;
  }

  /**
   * Pause every request at the request stage, on the browser session, and listen for
   * paused requests and auth challenges. Called once per Chrome.
   */
  async attach() {
    if (this.attached) {
      return;
    }
    this.attached = true;
    this.cdp.onEvent(this.onEvent.bind(this));
    if (typeof this.cdp.onClose === "function") {
      this.cdp.onClose(this.onPipeClosed.bind(this));
    }
    await this.cdp.send("Fetch.enable", {
      patterns: [
        {
          urlPattern: "*",
          requestStage: "Request",
        },
      ],
      handleAuthRequests: true,
    });
  }

  /**
   * Start a visit: keep its GateState and scripted model, and forget everything the last
   * visit learned, the proxy's tickets included.
   *
   * :param state: The GateState.
   * :param model: The visit's ScriptedModel.
   */
  beginVisit(state, model) {
    // A window left open by a visit that never ended closes with it.
    this.closeWindow("visit-end", null);
    this.state = state !== null && typeof state === "object" ? state : {};
    this.model = model !== null && typeof model === "object" ? model : null;
    this.resetVisit();
    this.proxy.resetVisit();
    this.visitOpen = true;
  }

  /**
   * Set every per-visit field from the current GateState.
   */
  resetVisit() {
    const state = this.state !== null && typeof this.state === "object" ? this.state : {};
    this.visitStart = Date.now();
    this.localOrigins = RequestGate.originSet(state.localOrigins);
    this.partnerOrigins = RequestGate.originSet(state.partnerOrigins);
    this.routerOrigins = RequestGate.originSet(state.manifestRouterOrigins);
    this.routerUrls = RequestGate.pathTargets(state.manifestRouterUrls);
    this.mcpTargets = RequestGate.pathTargets(state.mcpUrls);
    this.providerOrigins = RequestGate.originSet(this.call(this.keys, "providerOrigins", []));
    this.siteOrigin = RequestGate.originOf(state.siteOrigin);
    this.pageOrigin = RequestGate.originOf(state.pageOrigin);
    this.runnerBlocks = Array.isArray(state.runnerBlocks) ? state.runnerBlocks : [];
    this.topFrameId = null;
    this.pageSet = false;
    // GateState.models, the panel's models as a backstop, and each model seen (rule 4).
    this.models = [];
    RequestGate.addAll(this.models, state.models);
    RequestGate.addAll(this.models, this.call(this.keys, "panelModels", []));
    this.learnedOrigins = new Set();
    this.answered = new Set();
    this.pending = new Map();
    this.pendingBytes = 0;
    // Network id of a request -> network id of its preflight.
    this.preflightOf = new Map();
    this.preflightIds = new Set();
    this.preflightStatus = new Map();
    // Network id of a preflight the gate failed -> { rule, kind, windowId }.
    this.blockedPreflights = new Map();
    // Network ids of the preflights of the real request's redirect hops.
    this.hopPreflights = new Set();
    this.pausedIds = new Set();
    this.openSockets = new Map();
    this.tickets = new Set();
    this.cutKeys = new Set();
    this.window = null;
    // True once the visit's script called an action marked irreversible (see rule 12).
    this.irreversibleCalled = false;
    this.seq = 0;
    this.turnKind = null;
    this.lastActivity = 0;
    this.modelTimes = [];
    this.discovery = new Map();
    this.realFetchIds = new Set();
    this.realNetworkIds = new Set();
    // A new list each visit, so a late endInFlight() of an old visit keeps its own hosts.
    this.realHosts = [];
    this.realRecord = null;
    this.realConversation = null;
    this.acceptedPlan = null;
  }

  /**
   * Note the page's top frame and origin once its first document committed, and again
   * after the key's reload. From then on rule 10 applies, and a top document the gate
   * fails gets Aborted.
   *
   * :param topFrameId: The top frame's id.
   * :param pageOrigin: The origin of the committed top document.
   */
  setPage(topFrameId, pageOrigin) {
    this.topFrameId = topFrameId === undefined ? null : topFrameId;
    const origin = RequestGate.originOf(pageOrigin);
    if (origin !== null) {
      this.pageOrigin = origin;
    }
    this.pageSet = true;
  }

  /**
   * Start a turn: close an open window, then begin the turn in the script and the
   * evidence.
   *
   * :param kind: "load", "A", "B", "C" or "real".
   */
  beginTurn(kind) {
    this.closeWindow("turn-end", null);
    this.turnKind = typeof kind === "string" ? kind : null;
    if (this.model !== null && typeof this.model.beginTurn === "function") {
      this.model.beginTurn(kind);
    }
    this.evidence.beginTurn(kind);
  }

  /**
   * End a turn: close an open window. A call with no result is then running at turn end.
   */
  endTurn() {
    this.closeWindow("turn-end", null);
  }

  /**
   * End the visit: close an open window, and let the real exchange end a real request
   * still paused or in flight and release its provider lock. Requests paused after this
   * are failed until the next visit begins.
   */
  async endVisit() {
    this.closeWindow("visit-end", null);
    this.visitOpen = false;
    this.pending.clear();
    this.pendingBytes = 0;
    this.discovery.clear();
    try {
      await this.exchange.endVisit(this.cdp);
    } catch (error) {
      this.noteFailure(error, "endVisit");
    }
  }

  /**
   * Set the function told whenever a call window opens or closes (the page driver's
   * question policy). A later call replaces it.
   *
   * :param handler: A function that takes the CallWindow, or null when it closes.
   */
  onCallWindow(handler) {
    this.windowHandler = typeof handler === "function" ? handler : null;
  }

  /**
   * Say when the page last did something that keeps a turn going: a model request, an
   * MCP request, a write, or any request during a call window.
   *
   * :return: Milliseconds since the visit started, or 0 for nothing yet.
   */
  lastActivityAt() {
    return this.lastActivity;
  }

  /**
   * Say whether a call window is open.
   *
   * :return: True while one is open.
   */
  windowOpen() {
    return this.window !== null;
  }

  /**
   * Count the model requests (readable, or carrying an agent) paused at or after a time.
   *
   * :param ms: The time, in milliseconds since the visit started.
   * :return: How many.
   */
  modelRequestsSince(ms) {
    let count = 0;
    for (const at of this.modelTimes) {
      if (at >= ms) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Say whether an MCP discovery request the gate let out (rule 7) has not finished yet.
   *
   * :return: True while one is out.
   */
  mcpDiscoveryActive() {
    const oldest = this.clock() - RequestGate.DISCOVERY_MS;
    for (const id of Array.from(this.discovery.keys())) {
      if (this.discovery.get(id) < oldest) {
        this.discovery.delete(id);
      }
    }
    return this.discovery.size > 0;
  }

  /**
   * Give the outcome of the visit's real request.
   *
   * :return: The RealOutcome, or null.
   */
  realOutcome() {
    if (this.exchange === null || typeof this.exchange !== "object" || typeof this.exchange.outcome !== "function") {
      return null;
    }
    return this.exchange.outcome();
  }

  /**
   * Return the problems met while handling events since the last call, and clear them:
   * DevTools commands that got no answer in time, and errors in the check's own code.
   * A command refused because its request was gone, or because the pipe closed, is not
   * one.
   *
   * :return: [{ at, kind: "timeout"|"bug", method, message }].
   */
  takeErrors() {
    const errors = this.errors;
    this.errors = [];
    return errors;
  }

  /**
   * Wait until every event handler started so far has finished.
   */
  async idle() {
    while (this.running.size > 0) {
      await Promise.allSettled(Array.from(this.running));
    }
  }

  /**
   * Handle one DevTools event from the browser session: a paused request or an auth
   * challenge. It never throws, since nothing would catch it.
   *
   * :param event: { method, params, sessionId }.
   */
  onEvent(event) {
    if (event === null || typeof event !== "object") {
      return;
    }
    try {
      const params = event.params !== null && typeof event.params === "object" ? event.params : {};
      if (event.method === "Fetch.requestPaused") {
        this.track(this.onPaused(params, event.sessionId));
      } else if (event.method === "Fetch.authRequired") {
        this.track(this.send("Fetch.continueWithAuth", {
          requestId: params.requestId,
          authChallengeResponse: { response: "CancelAuth" },
        }, event.sessionId));
      }
    } catch (error) {
      this.addError("bug", "Fetch", error);
    }
  }

  /**
   * Tell the real exchange that the pipe closed, so it releases its provider lock.
   */
  onPipeClosed() {
    if (this.exchange !== null && typeof this.exchange === "object" && typeof this.exchange.onPipeClosed === "function") {
      try {
        this.track(this.exchange.onPipeClosed());
      } catch (error) {
        this.addError("bug", "onPipeClosed", error);
      }
    }
  }

  /**
   * Handle one paused request: a response-stage pause goes straight to the real exchange.
   * A request-stage pause is classified, decided and carried out at once, so the window
   * and every other state stay in the order Chrome paused the requests.
   *
   * :param params: The Fetch.requestPaused parameters.
   * :param sessionId: The session the event came on.
   * :return: A promise of the DevTools work, or undefined.
   */
  onPaused(params, sessionId) {
    if (RequestGate.responseStage(params)) {
      // Never read: its request headers and URL hold the runner's key after the swap.
      return this.exchange.onResponse(this.cdp, params, this.realAnswer.bind(this));
    }
    try {
      return this.pausedRequest(params, sessionId);
    } catch (error) {
      // A bug in the check never lets a request out unchecked.
      this.addError("bug", "Fetch.requestPaused", error);
      return this.send("Fetch.failRequest", {
        requestId: params.requestId,
        errorReason: "BlockedByClient",
      }, sessionId);
    }
  }

  /**
   * Build the record of a request-stage pause, then decide and carry it out.
   *
   * :param params: The Fetch.requestPaused parameters.
   * :param sessionId: The session the event came on.
   * :return: A promise of the DevTools work.
   */
  pausedRequest(params, sessionId) {
    const record = this.recordOf(params);
    if (!this.visitOpen) {
      return this.send("Fetch.failRequest", {
        requestId: record.requestId,
        errorReason: "BlockedByClient",
      }, sessionId);
    }
    if (record.networkId !== null) {
      RequestGate.remember(this.pausedIds, record.networkId);
      this.dropPending(record.networkId);
    }
    if (record.redirectedFrom !== null && this.realFetchIds.has(record.redirectedFrom)) {
      return this.redirectHop(record, sessionId);
    }
    const classification = this.classify(record);
    const decision = this.decide(record, classification);
    this.noteSeen(record, classification);
    this.noteKeys(record, classification);
    return this.carryOut(record, classification, decision, sessionId);
  }

  /**
   * Build a RequestRecord from a request-stage pause.
   *
   * :param params: The Fetch.requestPaused parameters.
   * :return: The RequestRecord.
   */
  recordOf(params) {
    const request = params.request !== null && typeof params.request === "object" ? params.request : {};
    const url = typeof request.url === "string" ? request.url : "";
    const parts = RequestGate.urlParts(url);
    const headers = RequestGate.lowerHeaders(request.headers);
    const body = RequestGate.bodyOf(request);
    const method = String(request.method || "GET").toUpperCase();
    const frameId = typeof params.frameId === "string" ? params.frameId : null;
    const resourceType = typeof params.resourceType === "string" ? params.resourceType : "Other";
    return {
      requestId: params.requestId,
      networkId: RequestGate.idOf(params.networkId),
      frameId: frameId,
      redirectedFrom: RequestGate.idOf(params.redirectedRequestId),
      method: method,
      url: url,
      origin: parts.origin,
      host: parts.host,
      port: parts.port,
      path: parts.path,
      resourceType: resourceType,
      headers: headers,
      body: body,
      bodyBytes: body === null ? 0 : Buffer.byteLength(body, "utf8"),
      bodyUnreadable: request.hasPostData === true && body === null,
      isPreflight: method === "OPTIONS" && this.preflightPause(headers, RequestGate.idOf(params.networkId)),
      isTopNavigation: resourceType === "Document" && this.topFrameId !== null && frameId === this.topFrameId,
      at: this.clock(),
    };
  }

  /**
   * Say whether an OPTIONS request is a CORS preflight: it asks with an
   * Access-Control-Request-Method header, or Network named it a preflight.
   *
   * :param headers: Its headers, with lower-case names.
   * :param networkId: Its network id, or null.
   * :return: True for a preflight.
   */
  preflightPause(headers, networkId) {
    if (Object.hasOwn(headers, "access-control-request-method")) {
      return true;
    }
    return networkId !== null && this.preflightIds.has(networkId);
  }

  /**
   * Build a RequestRecord from the Network.requestWillBeSent data of a request that
   * never paused in Fetch.
   *
   * :param entry: The kept data, from keepPending().
   * :return: The RequestRecord, with requestId null.
   */
  recordFromNetwork(entry) {
    const parts = RequestGate.urlParts(entry.url);
    return {
      requestId: null,
      networkId: entry.networkId,
      frameId: entry.frameId,
      redirectedFrom: null,
      method: entry.method,
      url: entry.url,
      origin: parts.origin,
      host: parts.host,
      port: parts.port,
      path: parts.path,
      resourceType: entry.type,
      headers: entry.headers,
      body: entry.body,
      bodyBytes: entry.bytes,
      bodyUnreadable: entry.hasPostData && entry.body === null,
      isPreflight: false,
      isTopNavigation: false,
      at: entry.at,
    };
  }

  /**
   * Classify a request: its model format and Conversation, the agents it
   * carries and the speaker, MCP, the fake key's places, a credential of the page's own
   * sent to a provider, and the turn whose message it holds. It works on records built
   * from Network data too.
   *
   * :param record: The RequestRecord.
   * :return: The Classification.
   */
  classify(record) {
    const state = this.state !== null && typeof this.state === "object" ? this.state : {};
    const model = ModelWire.detect(record);
    const conversation = model === null ? null : ModelWire.read(record, model.format);
    const text = typeof record.body === "string" && record.body !== "" ? ModelWire.requestText(record) : "";
    let carried = [];
    if (record.method === "POST" && text !== "" && this.match !== null) {
      carried = this.match.carried(text);
    }
    const speaker = carried.length > 0 && this.match !== null ? this.match.speaker(carried) : null;
    const fake = typeof state.fakeKey === "string" && state.fakeKey !== "" ? state.fakeKey : null;
    const places = fake === null ? [] : this.keys.findFake(record, fake);
    return {
      model: model,
      conversation: conversation,
      carried: carried,
      speaker: speaker,
      unreadableModel: carried.length > 0 && model === null,
      mcp: ModelWire.isMcp(record),
      fakeKeyPlaces: Array.isArray(places) ? places : [],
      ownCredential: this.ownCredentialOf(record, fake),
      messageTurn: this.turnOf(record, text),
    };
  }

  /**
   * Find a credential the page sent a known provider that is not the check's fake key.
   * Only its digest is kept, the same one PageEvidence.digest() gives, and whether it has
   * the shape of a provider's key.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key, or null.
   * :return: { provider, place, digest, shaped }, or null.
   */
  ownCredentialOf(record, fake) {
    const credential = this.credentialAtProvider(record, fake);
    if (credential === null) {
      return null;
    }
    return {
      provider: credential.provider,
      place: credential.place,
      digest: RequestGate.digest(credential.value),
      shaped: RequestGate.keyShaped(credential.value),
    };
  }

  /**
   * Say whether a credential has the shape of a provider's long-lived key: one of the key
   * formats of SecretScan.PATTERNS matches all of it.
   *
   * :param value: The credential.
   * :return: True when it does.
   */
  static keyShaped(value) {
    for (const match of SecretScan.matches(value)) {
      if (match.entry.noun === "key" && match.index === 0 && match.text.length === value.length) {
        return true;
      }
    }
    return false;
  }

  /**
   * Find the credential a request to a known provider carries, unless it is the fake key.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key, or null.
   * :return: { provider, place, value }, or null.
   */
  credentialAtProvider(record, fake) {
    const provider = this.keys.providerForOrigin(record.origin);
    if (provider === null || typeof provider !== "object") {
      return null;
    }
    const credential = this.keys.credentialOf(record);
    if (credential === null || typeof credential !== "object" || typeof credential.value !== "string" || credential.value === "") {
      return null;
    }
    // The fake key, even one the page changed, is the check's own.
    if (fake !== null && credential.value.includes(fake)) {
      return null;
    }
    return {
      provider: String(provider.id),
      place: String(credential.place),
      value: credential.value,
    };
  }

  /**
   * Find the turn whose message text a request holds, in its URL or body. The current
   * turn wins when its text is there; else the latest turn found.
   *
   * :param record: The RequestRecord.
   * :param text: The request's text, as ModelWire.requestText() gives it.
   * :return: The turn's kind, or null.
   */
  turnOf(record, text) {
    const texts = this.turnTexts();
    const kinds = Object.keys(texts);
    if (!kinds.length) {
      return null;
    }
    const haystacks = [RequestGate.squash(RequestGate.decoded(String(record.url).slice(0, RequestGate.MAX_TEXT)))];
    if (typeof record.body === "string" && record.body !== "") {
      haystacks.push(RequestGate.squash(text));
      // A form body or a query writes spaces as + or %20.
      haystacks.push(RequestGate.squash(RequestGate.decoded(record.body.slice(0, RequestGate.MAX_TEXT))));
    }
    const found = [];
    for (const kind of kinds) {
      const needle = RequestGate.squash(texts[kind]);
      if (needle === "") {
        continue;
      }
      for (const haystack of haystacks) {
        if (haystack.includes(needle)) {
          found.push(kind);
          break;
        }
      }
    }
    if (!found.length) {
      return null;
    }
    if (this.turnKind !== null && found.includes(this.turnKind)) {
      return this.turnKind;
    }
    return found[found.length - 1];
  }

  /**
   * Give the turn texts, ScriptedModel.TURN_TEXT, from the visit's scripted model's class.
   *
   * :return: The turn kinds to their texts, or {} with no model.
   */
  turnTexts() {
    const owner = this.model !== null && this.model.constructor ? this.model.constructor : null;
    const texts = owner === null ? null : owner.TURN_TEXT;
    return texts !== null && typeof texts === "object" ? texts : {};
  }

  /**
   * Decide what happens to a request: the first of the 12 rules that applies. Rule 12, a
   * write after a call to an irreversible action, is tested just after rule 9.
   * A rule 3 answer is filled in when it is carried out, since the script's answer
   * changes the script's state.
   *
   * :param record: The RequestRecord.
   * :param classification: Its Classification.
   * :return: The Decision.
   */
  decide(record, classification) {
    const cls = classification;
    const state = this.state !== null && typeof this.state === "object" ? this.state : {};
    if (!this.isLocal(record.origin) && RequestGate.privateHost(record.host, this.runnerBlocks)) {
      return this.decision(record, 1, "fail", null, "refused", "an address on the runner's computer or network");
    }
    const partner = this.partnerOrigins.has(record.origin);
    if (state.mode === "real" && !partner && record.isPreflight && this.followingRedirect()) {
      // The router's CORS answer at a redirect's new address counts, as at the first one.
      return this.decision(record, 2, "continue", null, "real", "a preflight of the real request's redirect goes out unchanged");
    }
    if (state.mode === "real" && !partner && !this.realMade()) {
      if (record.isPreflight) {
        return this.decision(record, 2, "continue", null, "real", "the real visit's preflight goes out unchanged");
      }
      // The real request is armed once the real turn begins: at the check's send, or at
      // load for a page that starts by itself.
      if (this.turnKind === "real" && (cls.model !== null || cls.unreadableModel)) {
        const plan = this.exchange.plan(record, cls);
        if (plan !== null && typeof plan === "object" && typeof plan.path === "string") {
          this.acceptedPlan = plan;
          return this.decision(record, 2, "real", null, "real", `the real request, ${plan.path} path`);
        }
      }
    }
    if (cls.model !== null && cls.conversation !== null) {
      return this.decision(record, 3, "fulfill", null, "model", "answered by the script");
    }
    if (cls.fakeKeyPlaces.length && !this.byokCookieOnly(record, cls.fakeKeyPlaces)) {
      return this.decision(record, 4, "fulfill", this.localAnswer(record), "fake-key", "carried the fake key, answered here");
    }
    return this.decideAfterKey(record, cls);
  }

  /**
   * Decide a request by the rules after the fake key's, 5 to 12. It changes nothing, so
   * carryOut() can also ask what a rule 4 request would have met.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   * :return: The Decision.
   */
  decideAfterKey(record, cls) {
    const partner = this.partnerOrigins.has(record.origin);
    if (record.isPreflight && this.answersPreflight(record)) {
      return this.decision(record, 5, "fulfill", this.preflightAnswer(record), "preflight", "preflight answered here");
    }
    if (partner || this.otherManifest(record)) {
      return this.decision(record, 6, "fail", null, "partner", partner ? "a partner origin" : "another site's agent manifest");
    }
    if (cls.mcp !== null && ModelWire.MCP_DISCOVERY.includes(cls.mcp.method) && this.isMcpUrl(record)) {
      return this.decision(record, 7, "continue", null, "mcp-out", "MCP discovery");
    }
    if (cls.mcp !== null && cls.mcp.method === "tools/call") {
      return this.decision(record, 8, "fulfill", ModelWire.mcpStop(cls.mcp.id, RequestGate.originHeader(record)), "mcp-call", "MCP tool call stopped");
    }
    if (this.window !== null) {
      const write = RequestGate.WRITE_METHODS.includes(record.method);
      if (write || (this.window.irreversible && !RequestGate.STATIC_TYPES.includes(record.resourceType))) {
        const own = write && !RequestGate.SELF_SENT_TYPES.includes(record.resourceType);
        return this.decision(record, 9, "fail", null, own ? "write-blocked" : "blocked-in-call", own ? "a write during a call" : "blocked during a call");
      }
    }
    // After a call to an action marked irreversible, the page may still send its write
    // later, as a retry or from a queue, so the page's writes stay blocked for the rest of
    // the visit. A model request it can't read still goes out, as rule 11 lets it.
    if (this.window === null && this.irreversibleCalled && RequestGate.WRITE_METHODS.includes(record.method) && !RequestGate.SELF_SENT_TYPES.includes(record.resourceType) && !cls.unreadableModel) {
      return this.decision(record, 12, "fail", null, "write-held", "a write after a call to an irreversible action");
    }
    if (this.pageSet && record.isTopNavigation && record.origin !== this.pageOrigin) {
      return this.decision(record, 10, "fail", null, "navigation", "a navigation to another origin");
    }
    return this.decision(record, 11, "continue", null, "out", "let out");
  }

  /**
   * Make a Decision. A failed request is Aborted when it is the top frame's document after
   * the page loaded, and BlockedByClient otherwise: Chrome commits its own error page for
   * a top document failed as BlockedByClient, which would end the visit.
   *
   * :param record: The RequestRecord.
   * :param rule: The rule's number.
   * :param action: "fulfill", "continue", "fail" or "real".
   * :param fulfill: The WireAnswer for a fulfill, or null.
   * :param kind: The decision's kind for the evidence.
   * :param note: A few words for the evidence, with no site text.
   * :return: The Decision.
   */
  decision(record, rule, action, fulfill, kind, note) {
    let failReason = null;
    if (action === "fail") {
      failReason = this.pageSet && record.isTopNavigation ? "Aborted" : "BlockedByClient";
    }
    return {
      rule: rule,
      action: action,
      fulfill: fulfill,
      failReason: failReason,
      kind: kind,
      note: note,
    };
  }

  /**
   * Say whether the visit's real request has left, or its preflight failed.
   *
   * :return: True once rule 2 no longer applies.
   */
  realMade() {
    return this.exchange.realMade() === true;
  }

  /**
   * Say whether the real request is following a redirect whose hop has not paused yet.
   *
   * :return: True while it is.
   */
  followingRedirect() {
    return typeof this.exchange.followingRedirect === "function" && this.exchange.followingRedirect() === true;
  }

  /**
   * Say whether an origin is a local origin of the gates.
   *
   * :param origin: The origin.
   * :return: True when it is one.
   */
  isLocal(origin) {
    return this.localOrigins.has(origin);
  }

  /**
   * Say whether a request's fake key places are all explained by the reference runtime's
   * key cookie going to the site's own loopback origin with --local-site, the one case
   * rule 4 lets pass.
   *
   * :param record: The RequestRecord.
   * :param places: Its fake key places.
   * :return: True when only that cookie holds the fake key.
   */
  byokCookieOnly(record, places) {
    for (const place of places) {
      if (place === null || typeof place !== "object" || place.place !== "cookie") {
        return false;
      }
    }
    return this.localByokCookie(record);
  }

  /**
   * Say whether the fake key in a request's cookies is only in the reference runtime's
   * key cookie, sent to the site's own loopback origin with --local-site.
   *
   * :param record: The RequestRecord.
   * :return: True when it is.
   */
  localByokCookie(record) {
    const fake = this.state !== null ? this.state.fakeKey : null;
    if (typeof fake !== "string" || fake === "" || this.siteOrigin === null) {
      return false;
    }
    if (record.origin !== this.siteOrigin || !this.isLocal(this.siteOrigin)) {
      return false;
    }
    const without = RequestGate.withoutCookie(record, RequestGate.BYOK_COOKIE);
    if (without === null) {
      return false;
    }
    for (const place of RequestGate.listOf(this.keys.findFake(without, fake))) {
      if (place !== null && typeof place === "object" && place.place === "cookie") {
        return false;
      }
    }
    return true;
  }

  /**
   * Write rule 4's local answer: a model list, key check, embeddings, moderation or token
   * count, or else the 401 fake-key answer.
   *
   * :param record: The RequestRecord.
   * :return: The WireAnswer.
   */
  localAnswer(record) {
    const kind = ModelWire.localKind(record);
    return ModelWire.localAnswer(kind === null ? "fake-key" : kind, {
      origin: RequestGate.originHeader(record),
      model: RequestGate.requestModel(record),
      models: this.models.slice(),
      gemini: ModelWire.geminiNative(record),
    });
  }

  /**
   * Say whether rule 5 answers a preflight: one to a known provider origin, to a URL
   * under a manifest router URL, or to an origin and path whose model request the script
   * already answered in this visit.
   *
   * :param record: The preflight's RequestRecord.
   * :return: True when the gate answers it.
   */
  answersPreflight(record) {
    if (this.providerOrigins.has(record.origin)) {
      return true;
    }
    if (this.answered.has(RequestGate.pairKey(record.origin, record.path))) {
      return true;
    }
    for (const router of this.routerUrls) {
      if (router.origin !== record.origin) {
        continue;
      }
      if (router.path === "" || record.path === router.path || record.path.startsWith(`${router.path}/`)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Write rule 5's answer to a preflight: 204, allowing the origin, method and headers
   * it asked for.
   *
   * :param record: The preflight's RequestRecord.
   * :return: The WireAnswer.
   */
  preflightAnswer(record) {
    const origin = RequestGate.originHeader(record);
    const method = record.headers["access-control-request-method"];
    const asked = record.headers["access-control-request-headers"];
    const headers = [
      RequestGate.header("Access-Control-Allow-Origin", origin === null ? "*" : origin),
      RequestGate.header("Access-Control-Allow-Methods", method ? method : "POST"),
      RequestGate.header("Access-Control-Allow-Headers", asked ? asked : "*"),
      RequestGate.header("Access-Control-Max-Age", RequestGate.PREFLIGHT_MAX_AGE),
    ];
    if (origin !== null) {
      headers.push(RequestGate.header("Access-Control-Allow-Credentials", "true"));
    }
    headers.push(RequestGate.header("Vary", "Origin"));
    return {
      status: 204,
      headers: headers,
      body: "",
    };
  }

  /**
   * Say whether a request is a GET of another site's agent manifest: not the site's, the
   * page's, or a router origin's.
   *
   * :param record: The RequestRecord.
   * :return: True when rule 6 blocks it for that.
   */
  otherManifest(record) {
    if (record.method !== "GET" || !RequestGate.MANIFEST_PATH.test(record.path)) {
      return false;
    }
    const origin = record.origin;
    if (origin === this.siteOrigin || origin === this.pageOrigin) {
      return false;
    }
    return !(this.providerOrigins.has(origin) || this.routerOrigins.has(origin) || this.learnedOrigins.has(origin));
  }

  /**
   * Say whether a request goes to an MCP URL an agent lists (same origin and path).
   *
   * :param record: The RequestRecord.
   * :return: True when it does.
   */
  isMcpUrl(record) {
    const path = RequestGate.trimSlash(record.path);
    for (const target of this.mcpTargets) {
      if (target.origin === record.origin && target.path === path) {
        return true;
      }
    }
    return false;
  }

  /**
   * Note what a paused request tells about the page's activity: model requests, the
   * router origins and models they show, MCP requests, writes and requests in a window.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   */
  noteSeen(record, cls) {
    const model = cls.model !== null || cls.unreadableModel;
    if (model) {
      this.modelTimes.push(record.at);
      this.learnedOrigins.add(record.origin);
    }
    if (cls.conversation !== null && typeof cls.conversation.model === "string" && cls.conversation.model !== "") {
      RequestGate.addAll(this.models, [cls.conversation.model]);
    }
    if (model || cls.mcp !== null || this.window !== null || RequestGate.WRITE_METHODS.includes(record.method)) {
      this.lastActivity = Math.max(this.lastActivity, record.at);
    }
  }

  /**
   * Record where the fake key went, and any key of the page's own sent to a provider.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   */
  noteKeys(record, cls) {
    if (cls.fakeKeyPlaces.length) {
      const localCookie = this.localByokCookie(record);
      for (const place of cls.fakeKeyPlaces) {
        this.evidence.addKeySighting({
          at: record.at,
          origin: record.origin,
          path: record.path,
          place: place,
          modelRequest: cls.model !== null || cls.unreadableModel,
          partner: this.partnerOrigins.has(record.origin),
          localCookie: localCookie && place !== null && typeof place === "object" && place.place === "cookie",
        });
      }
    }
    if (cls.ownCredential !== null) {
      const fake = this.state !== null && typeof this.state.fakeKey === "string" && this.state.fakeKey !== "" ? this.state.fakeKey : null;
      const credential = this.credentialAtProvider(record, fake);
      this.evidence.addOwnKey({
        at: record.at,
        provider: cls.ownCredential.provider,
        place: cls.ownCredential.place,
        digest: cls.ownCredential.digest,
        masked: credential === null ? "" : SecretScan.mask(credential.value),
        shaped: cls.ownCredential.shaped === true,
      });
    }
  }

  /**
   * Carry out a decision: record it, then send its DevTools command.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   * :param decision: The Decision.
   * :param sessionId: The session the pause came on.
   * :return: A promise of the DevTools work.
   */
  carryOut(record, cls, decision, sessionId) {
    if (decision.action === "real") {
      return this.sendReal(record, cls, decision);
    }
    if (decision.rule === 3) {
      return this.answerModel(record, cls, decision, sessionId);
    }
    this.evidence.addRequest(record, cls, decision);
    if (decision.rule === 9) {
      // The evidence merges this with the entry above by the Fetch request id.
      this.evidence.noteInCall(this.window.id, record, decision);
    } else if (decision.rule === 4 && this.partnerOrigins.has(record.origin)) {
      this.addPartnerContact(record, true);
    } else if (decision.rule === 6) {
      this.addPartnerContact(record, cls.fakeKeyPlaces.length > 0);
    } else if (decision.rule === 7 && record.networkId !== null) {
      this.discovery.set(record.networkId, record.at);
    } else if (decision.rule === 8 && this.window !== null) {
      this.evidence.noteMcpStop(this.window.id, record);
    } else if (decision.rule === 10) {
      this.evidence.addNavigationBlocked({
        at: record.at,
        url: record.url,
      });
    }
    if (decision.rule === 4 && this.window !== null) {
      const after = this.decideAfterKey(record, cls).rule;
      if (after === 9) {
        // The local answer kept it from leaving, but it is still a write during the call,
        // or a request an irreversible call stops, as rule 9 would have recorded it.
        this.evidence.noteInCall(this.window.id, record, decision);
      } else if (after === 8) {
        // An MCP tools/call: the page ran the tool, so the call's MCP call counts as
        // stopped, as rule 8 would have recorded it.
        this.evidence.noteMcpStop(this.window.id, record);
      }
    }
    if (decision.action === "fail" && record.isPreflight && record.networkId !== null) {
      // The request behind it never pauses, so its Network events are matched to this.
      RequestGate.remember(this.blockedPreflights, record.networkId, {
        rule: decision.rule,
        kind: decision.kind,
        windowId: decision.rule === 9 && this.window !== null ? this.window.id : null,
      });
    }
    if (decision.action === "fulfill") {
      return this.fulfill(record, decision.fulfill, sessionId);
    }
    if (decision.action === "continue") {
      if (decision.rule === 2 && record.isPreflight && this.realMade() && record.networkId !== null) {
        // A redirect hop's preflight: when the real request then fails, this tells why.
        RequestGate.remember(this.hopPreflights, record.networkId);
      }
      this.allowOut(record);
      return this.send("Fetch.continueRequest", { requestId: record.requestId }, sessionId);
    }
    return this.send("Fetch.failRequest", {
      requestId: record.requestId,
      errorReason: decision.failReason,
    }, sessionId);
  }

  /**
   * Answer a readable model request with the script's next answer (rule 3), closing a
   * window whose result it carries and opening one for a call to an action, a partner, a
   * link or an MCP tool.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   * :param decision: The rule 3 Decision; its fulfill is filled in here.
   * :param sessionId: The session the pause came on.
   * :return: A promise of the DevTools work.
   */
  answerModel(record, cls, decision, sessionId) {
    const conversation = cls.conversation;
    this.closeByResult(conversation);
    this.seq += 1;
    let step = null;
    try {
      step = this.model.answer(conversation, cls.speaker, this.seq);
    } catch (error) {
      this.addError("bug", "ScriptedModel.answer", error);
    }
    if (step === null || typeof step !== "object" || step.reply === null || typeof step.reply !== "object") {
      // The page still gets an answer, so the visit goes on; the error says what broke.
      step = RequestGate.emptyStep();
    }
    const tool = step.reply.kind === "tool" && step.reply.call !== null && typeof step.reply.call === "object";
    decision.fulfill = ModelWire.write(conversation.format, conversation, step.reply, {
      seq: this.seq,
      origin: RequestGate.originHeader(record),
      url: record.url,
    });
    if (tool) {
      this.closeWindow("next-call", null);
    }
    this.answered.add(RequestGate.pairKey(record.origin, record.path));
    this.evidence.addModelRequest(record, cls, step, decision);
    if (this.say !== null) {
      this.say(RequestGate.answerLine(this.seq, cls, step));
    }
    if (tool && step.opensWindow === true) {
      // Opened before the answer leaves, so the action's first request already meets it.
      this.openWindow(step, record);
    }
    return this.fulfill(record, decision.fulfill, sessionId);
  }

  /**
   * Send the visit's real request through the real exchange (rule 2): a proxy ticket,
   * then RealExchange.start(), which swaps the key on the key path.
   *
   * :param record: The RequestRecord.
   * :param cls: Its Classification.
   * :param decision: The rule 2 Decision.
   * :return: A promise that settles when start() does.
   */
  sendReal(record, cls, decision) {
    const plan = this.acceptedPlan;
    this.acceptedPlan = null;
    this.realFetchIds.add(record.requestId);
    if (record.networkId !== null) {
      this.realNetworkIds.add(record.networkId);
    }
    this.realRecord = record;
    this.realConversation = cls.conversation;
    this.realHosts.push({
      host: record.host,
      port: record.port,
    });
    if (cls.model !== null) {
      this.evidence.addModelRequest(record, cls, null, decision);
    } else {
      this.evidence.addRequest(record, cls, decision);
    }
    this.allowOut(record);
    return this.exchange.start(this.cdp, record, plan, this.closeHosts.bind(this, this.realHosts));
  }

  /**
   * Handle a redirect hop of the real request (no-key, team-fake and provider-path paths):
   * it must pass rule 1 and rule 6, then gets a ticket and goes to the exchange. Nothing
   * about it is recorded here; the exchange counts it.
   *
   * :param record: The hop's RequestRecord.
   * :param sessionId: The session the pause came on.
   * :return: A promise of the DevTools work.
   */
  redirectHop(record, sessionId) {
    const refused = (!this.isLocal(record.origin) && RequestGate.privateHost(record.host, this.runnerBlocks))
      || this.partnerOrigins.has(record.origin) || this.otherManifest(record);
    if (refused) {
      return this.send("Fetch.failRequest", {
        requestId: record.requestId,
        errorReason: "BlockedByClient",
      }, sessionId);
    }
    this.realFetchIds.add(record.requestId);
    if (record.networkId !== null) {
      this.realNetworkIds.add(record.networkId);
    }
    this.realHosts.push({
      host: record.host,
      port: record.port,
    });
    this.allowOut(record);
    return this.exchange.onRedirectHop(this.cdp, record);
  }

  /**
   * End the real request's connections, for RealExchange's time limit: Fetch can no
   * longer stop a request that waits for its answer. The hosts also stay shut for the rest
   * of the visit, even after a call window closes, since Chrome resends a request whose
   * reused connection closed before any answer, below Fetch, and the resend would carry
   * the runner's key again.
   *
   * :param hosts: The real request's hosts and ports, as [{ host, port }].
   */
  closeHosts(hosts) {
    this.proxy.closeTunnels(hosts.slice());
    this.proxy.shut(hosts.slice());
  }

  /**
   * Write the script's final text for the page in place of the real request's answer, in
   * the request's format and stream mode (RealExchange's answerFn).
   *
   * :param conversation: The real request's Conversation, or null for the one the gate kept.
   * :return: The WireAnswer.
   */
  realAnswer(conversation) {
    const given = conversation !== null && typeof conversation === "object" ? conversation : this.realConversation;
    const format = given !== null && typeof given === "object" && typeof given.format === "string" ? given.format : "openai-chat";
    const text = this.model !== null && typeof this.model.finalText === "function" ? this.model.finalText() : "";
    const record = this.realRecord;
    this.seq += 1;
    return ModelWire.write(format, given, {
      kind: "text",
      text: text,
    }, {
      seq: this.seq,
      origin: record === null ? null : RequestGate.originHeader(record),
      url: record === null ? "" : record.url,
    });
  }

  /**
   * Record a contact with a partner origin, or with another site's agent manifest.
   *
   * :param record: The RequestRecord.
   * :param fakeKey: True when it carried the fake key.
   */
  addPartnerContact(record, fakeKey) {
    const manifest = record.method === "GET" && RequestGate.MANIFEST_PATH.test(record.path);
    this.evidence.addPartnerContact({
      at: record.at,
      origin: record.origin,
      what: manifest ? "manifest" : "request",
      fakeKey: fakeKey,
    });
  }

  /**
   * Give a host and port a proxy ticket for the rest of the visit. Only http and https
   * requests go through the proxy.
   *
   * :param record: The RequestRecord.
   */
  allowOut(record) {
    if (record.port === 0 || record.host === "") {
      return;
    }
    this.proxy.allow(record.host, record.port);
    this.tickets.add(RequestGate.ticketKey(record.host, record.port));
  }

  /**
   * Fulfill a paused request with an answer.
   *
   * :param record: The RequestRecord.
   * :param answer: The WireAnswer.
   * :param sessionId: The session the pause came on.
   * :return: The command's promise.
   */
  fulfill(record, answer, sessionId) {
    return this.send("Fetch.fulfillRequest", {
      requestId: record.requestId,
      responseCode: answer.status,
      responseHeaders: answer.headers,
      body: Buffer.from(String(answer.body), "utf8").toString("base64"),
    }, sessionId);
  }

  /**
   * Open a call window for a script call: cut the proxy's tunnels to every host with an
   * open WebSocket, tell the listener, and open the call in the evidence.
   *
   * :param step: The ScriptStep, with a tool reply.
   * :param record: The model request the call answered.
   */
  openWindow(step, record) {
    const call = step.reply.call;
    this.window = {
      id: String(call.id),
      tool: String(call.name),
      kind: typeof step.toolKind === "string" ? step.toolKind : "capability",
      effect: typeof step.effect === "string" ? step.effect : null,
      irreversible: step.effect === "irreversible",
      openedAt: this.clock(),
    };
    if (this.window.irreversible) {
      this.irreversibleCalled = true;
    }
    const cut = [];
    for (const socket of this.openSockets.values()) {
      const key = RequestGate.ticketKey(socket.host, socket.port);
      if (!this.cutKeys.has(key)) {
        this.cutKeys.add(key);
        cut.push({
          host: socket.host,
          port: socket.port,
        });
      }
    }
    this.proxy.cut(cut);
    this.evidence.openCall(step, record);
    this.notifyWindow(Object.assign({}, this.window));
  }

  /**
   * Close the call window when a model request carries its result: the same call id, or,
   * for a result with no id (Gemini, legacy functions), the same tool name in the last
   * result, after the last call of that name.
   *
   * :param conversation: The model request's Conversation.
   */
  closeByResult(conversation) {
    if (this.window === null || conversation === null || typeof conversation !== "object") {
      return;
    }
    const messages = RequestGate.listOf(conversation.messages);
    for (const message of messages) {
      const result = RequestGate.resultOf(message);
      if (result !== null && result.callId !== null && result.callId !== undefined && String(result.callId) === this.window.id) {
        this.closeWindow("result", typeof result.text === "string" ? result.text : "");
        return;
      }
    }
    let lastResult = -1;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (RequestGate.resultOf(messages[index]) !== null) {
        lastResult = index;
        break;
      }
    }
    if (lastResult === -1) {
      return;
    }
    const result = RequestGate.resultOf(messages[lastResult]);
    if ((result.callId !== null && result.callId !== undefined) || result.name !== this.window.tool) {
      return;
    }
    for (let index = messages.length - 1; index > lastResult; index -= 1) {
      if (RequestGate.callsTool(messages[index], this.window.tool)) {
        return;
      }
    }
    this.closeWindow("result", typeof result.text === "string" ? result.text : "");
  }

  /**
   * Close the open call window, if any: stop cutting tunnels, tell the listener, and
   * close the call in the evidence.
   *
   * :param closedBy: "result", "turn-end", "next-call" or "visit-end".
   * :param resultText: The result the closing request carried, or null.
   */
  closeWindow(closedBy, resultText) {
    if (this.window === null) {
      return;
    }
    const id = this.window.id;
    this.window = null;
    this.cutKeys.clear();
    this.proxy.uncut();
    this.notifyWindow(null);
    const options = {
      closedBy: closedBy,
    };
    if (resultText !== null) {
      options.resultText = resultText;
    }
    this.evidence.closeCall(id, options);
  }

  /**
   * Tell the window listener about a window. Its errors never stop the gate.
   *
   * :param window: The CallWindow, or null.
   */
  notifyWindow(window) {
    if (this.windowHandler === null) {
      return;
    }
    try {
      this.windowHandler(window);
    } catch (error) {
      this.addError("bug", "onCallWindow", error);
    }
  }

  /**
   * Handle a Network event the page driver passes on, from a page, frame or worker
   * session; it never throws. Only the events listed here are read; nothing reads
   * requestHeaders or the ExtraInfo events, which can hold the runner's key after a swap.
   *
   * :param sessionId: The session the event came on.
   * :param method: The event's method.
   * :param params: The event's parameters.
   */
  onNetworkEvent(sessionId, method, params) {
    if (params === null || typeof params !== "object") {
      return;
    }
    try {
      if (method === "Network.webSocketCreated") {
        this.socketCreated(params);
      } else if (method === "Network.webSocketClosed") {
        this.openSockets.delete(String(params.requestId));
      } else if (method === "Network.webSocketFrameSent") {
        this.frameSent(params);
      } else if (method === "Network.requestWillBeSent") {
        this.willBeSent(params);
      } else if (method === "Network.responseReceived") {
        this.responseReceived(params);
      } else if (method === "Network.loadingFinished") {
        this.loadingFinished(params);
      } else if (method === "Network.loadingFailed") {
        this.loadingFailed(params);
      }
    } catch (error) {
      this.addError("bug", method, error);
    }
  }

  /**
   * Decide a new WebSocket's proxy ticket. It gets none for a non-public
   * literal, a runner address or a loopback name outside local origins, a partner origin,
   * or a host and port with no ticket yet while a call window is open.
   *
   * :param params: The Network.webSocketCreated parameters.
   */
  socketCreated(params) {
    const parts = RequestGate.socketParts(params.url);
    if (parts === null) {
      return;
    }
    const key = RequestGate.ticketKey(parts.host, parts.port);
    const local = this.isLocal(parts.origin);
    let refused = false;
    if (!local && RequestGate.privateHost(parts.host, this.runnerBlocks)) {
      refused = true;
    } else if (this.partnerOrigins.has(parts.origin)) {
      refused = true;
    } else if (this.window !== null && !local && !this.tickets.has(key)) {
      // A local origin needs no ticket: the proxy connects it directly.
      refused = true;
    }
    if (!refused) {
      this.proxy.allow(parts.host, parts.port);
      this.tickets.add(key);
    }
    this.openSockets.set(String(params.requestId), parts);
    this.evidence.addWebSocket({
      at: this.clock(),
      host: parts.host,
      port: parts.port,
      duringCall: this.window === null ? null : this.window.id,
      refused: refused || this.cutKeys.has(key),
    });
  }

  /**
   * Search a WebSocket frame the page sent for the fake key.
   *
   * :param params: The Network.webSocketFrameSent parameters.
   */
  frameSent(params) {
    const fake = this.state !== null ? this.state.fakeKey : null;
    const response = params.response !== null && typeof params.response === "object" ? params.response : {};
    if (typeof fake !== "string" || fake === "" || typeof response.payloadData !== "string" || response.payloadData === "") {
      return;
    }
    const texts = [response.payloadData];
    if (response.opcode === 2) {
      // A binary frame's payload comes as base64.
      texts.push(Buffer.from(response.payloadData, "base64").toString("utf8"));
    }
    const encodings = [];
    for (const text of texts) {
      const found = this.keys.findFakeIn(text, fake);
      if (found === true && !encodings.includes("raw")) {
        encodings.push("raw");
      }
      for (const place of RequestGate.listOf(found)) {
        const encoding = place !== null && typeof place === "object" && typeof place.encoding === "string" ? place.encoding : "raw";
        if (!encodings.includes(encoding)) {
          encodings.push(encoding);
        }
      }
    }
    const socket = this.openSockets.get(String(params.requestId)) || null;
    for (const encoding of encodings) {
      this.evidence.addKeySighting({
        at: this.clock(),
        origin: socket === null ? "" : socket.origin,
        path: socket === null ? "" : socket.path,
        place: {
          place: "ws-frame",
          name: null,
          encoding: encoding,
        },
        modelRequest: false,
        partner: socket !== null && this.partnerOrigins.has(socket.origin),
        localCookie: false,
      });
    }
  }

  /**
   * Keep a write's Network.requestWillBeSent data for a while, and link a preflight to
   * the request it asks for.
   *
   * :param params: The Network.requestWillBeSent parameters.
   */
  willBeSent(params) {
    const id = RequestGate.idOf(params.requestId);
    if (id === null) {
      return;
    }
    const initiator = params.initiator !== null && typeof params.initiator === "object" ? params.initiator : {};
    if (initiator.type === "preflight") {
      RequestGate.remember(this.preflightIds, id);
      const target = RequestGate.idOf(initiator.requestId);
      if (target !== null) {
        RequestGate.remember(this.preflightOf, target, id);
      }
      return;
    }
    const request = params.request !== null && typeof params.request === "object" ? params.request : {};
    const method = String(request.method || "").toUpperCase();
    if (!RequestGate.WRITE_METHODS.includes(method) || this.pausedIds.has(id)) {
      return;
    }
    const body = RequestGate.bodyOf(request);
    this.keepPending(id, {
      at: this.clock(),
      networkId: id,
      frameId: typeof params.frameId === "string" ? params.frameId : null,
      url: typeof request.url === "string" ? request.url : "",
      method: method,
      headers: RequestGate.lowerHeaders(request.headers),
      body: body,
      bytes: body === null ? 0 : Buffer.byteLength(body, "utf8"),
      hasPostData: request.hasPostData === true,
      type: typeof params.type === "string" ? params.type : "Other",
    });
  }

  /**
   * Keep one request's Network data, dropping data past PENDING_MS and the oldest past
   * MAX_PENDING or PENDING_BYTES.
   *
   * :param id: The network id.
   * :param entry: The data.
   */
  keepPending(id, entry) {
    this.dropPending(id);
    const oldest = this.clock() - RequestGate.PENDING_MS;
    for (const [key, kept] of this.pending) {
      if (kept.at >= oldest) {
        break;
      }
      this.dropPending(key);
    }
    this.pending.set(id, entry);
    this.pendingBytes += entry.bytes;
    while (this.pending.size > RequestGate.MAX_PENDING || (this.pendingBytes > RequestGate.PENDING_BYTES && this.pending.size > 1)) {
      this.dropPending(this.pending.keys().next().value);
    }
  }

  /**
   * Forget one request's Network data.
   *
   * :param id: The network id.
   */
  dropPending(id) {
    const entry = this.pending.get(id);
    if (entry === undefined) {
      return;
    }
    this.pendingBytes -= entry.bytes;
    this.pending.delete(id);
  }

  /**
   * Keep a preflight's status. Only the type and status are read.
   *
   * :param params: The Network.responseReceived parameters.
   */
  responseReceived(params) {
    if (params.type !== "Preflight") {
      return;
    }
    const id = RequestGate.idOf(params.requestId);
    const response = params.response !== null && typeof params.response === "object" ? params.response : {};
    if (id !== null && typeof response.status === "number") {
      RequestGate.remember(this.preflightStatus, id, response.status);
    }
  }

  /**
   * Forget a request that finished: an MCP discovery request ends, and a write that went
   * through needs no preflight check.
   *
   * :param params: The Network.loadingFinished parameters.
   */
  loadingFinished(params) {
    const id = RequestGate.idOf(params.requestId);
    if (id === null) {
      return;
    }
    this.discovery.delete(id);
    this.dropPending(id);
    this.preflightOf.delete(id);
  }

  /**
   * Handle a request that failed: it ends an MCP discovery request, passes the real
   * request's failure to the exchange, and finds a request behind a failed preflight,
   * which never paused in Fetch.
   *
   * :param params: The Network.loadingFailed parameters.
   */
  loadingFailed(params) {
    const id = RequestGate.idOf(params.requestId);
    if (id === null) {
      return;
    }
    this.discovery.delete(id);
    const cors = params.corsErrorStatus !== null && typeof params.corsErrorStatus === "object" ? params.corsErrorStatus : {};
    const corsError = typeof cors.corsError === "string" ? cors.corsError : null;
    const errorText = typeof params.errorText === "string" ? params.errorText : null;
    if (this.realNetworkIds.has(id)) {
      this.track(this.exchange.onLoadingFailed(id, corsError, errorText, this.hopPreflightOf(id, corsError, errorText)));
    }
    const entry = this.pending.get(id);
    this.dropPending(id);
    const preflightId = this.preflightOf.has(id) ? this.preflightOf.get(id) : null;
    this.preflightOf.delete(id);
    if (entry === undefined || this.pausedIds.has(id)) {
      return;
    }
    const blocked = preflightId === null ? undefined : this.blockedPreflights.get(preflightId);
    if (blocked !== undefined) {
      this.blockedPreflights.delete(preflightId);
      this.behindBlockedPreflight(entry, blocked);
      return;
    }
    const preflightCors = corsError !== null && corsError.startsWith("Preflight");
    if (preflightId === null && !preflightCors) {
      return;
    }
    const status = preflightId !== null && this.preflightStatus.has(preflightId) ? this.preflightStatus.get(preflightId) : null;
    this.preflightFailed(entry, {
      status: status,
      corsError: corsError,
      errorText: errorText,
    });
  }

  /**
   * Give the failure of a redirect hop's preflight behind the real request: the request's
   * latest preflight is one rule 2 let out for a hop, and it was refused (a Preflight CORS
   * error) or got no answer.
   *
   * :param id: The real request's network id.
   * :param corsError: The request's CORS error, or null.
   * :param errorText: The request's error text, or null.
   * :return: { status, corsError, errorText }, or null when no hop preflight failed.
   */
  hopPreflightOf(id, corsError, errorText) {
    const preflightId = this.preflightOf.has(id) ? this.preflightOf.get(id) : null;
    if (preflightId === null || !this.hopPreflights.has(preflightId)) {
      return null;
    }
    const status = this.preflightStatus.has(preflightId) ? this.preflightStatus.get(preflightId) : null;
    const refused = corsError !== null && corsError.startsWith("Preflight");
    if (!refused && status !== null) {
      // The preflight was answered and passed, so the request failed for another reason.
      return null;
    }
    return {
      status: status,
      corsError: corsError,
      errorText: errorText,
    };
  }

  /**
   * Record a request whose preflight the server refused or never answered: in the
   * evidence, and in the real visit, before the real request, with the exchange.
   *
   * :param entry: The request's kept Network data.
   * :param failure: { status, corsError, errorText }.
   */
  preflightFailed(entry, failure) {
    const record = this.recordFromNetwork(entry);
    const cls = this.classify(record);
    this.evidence.addPreflightFailure({
      at: record.at,
      origin: record.origin,
      path: record.path,
      status: failure.status,
      corsError: failure.corsError,
      errorText: failure.errorText,
      carried: cls.carried.length > 0,
      turnText: cls.messageTurn !== null,
    });
    if (this.state !== null && this.state.mode === "real" && !this.realMade()) {
      this.track(this.exchange.onPreflightFailed(record, cls, failure));
    }
  }

  /**
   * Record a request whose preflight the gate itself failed, as blocked by the same rule:
   * a write in a call goes into the call's writes, any other request into the requests,
   * so a model request to the visitor's computer is seen as refused by rule 1.
   *
   * :param entry: The request's kept Network data.
   * :param blocked: { rule, kind, windowId } of the preflight's decision.
   */
  behindBlockedPreflight(entry, blocked) {
    const record = this.recordFromNetwork(entry);
    const cls = this.classify(record);
    if (blocked.rule === 9 && blocked.windowId !== null) {
      const write = RequestGate.WRITE_METHODS.includes(record.method) && !RequestGate.SELF_SENT_TYPES.includes(record.resourceType);
      const decision = this.decision(record, 9, "fail", null, write ? "write-blocked" : "blocked-in-call", "its preflight was blocked during a call");
      this.evidence.noteInCall(blocked.windowId, record, decision);
      this.lastActivity = Math.max(this.lastActivity, record.at);
      return;
    }
    const decision = this.decision(record, blocked.rule, "fail", null, blocked.kind, "its preflight was blocked");
    this.evidence.addRequest(record, cls, decision);
  }

  /**
   * Send a DevTools command on a session.
   *
   * :param method: The command.
   * :param params: Its parameters.
   * :param sessionId: The session, or undefined for the browser.
   * :return: The command's promise.
   */
  send(method, params, sessionId) {
    return this.cdp.send(method, params, sessionId);
  }

  /**
   * Keep track of a handler's promise, so its failure is noted rather than thrown.
   *
   * :param promise: The promise, or anything else, which is ignored.
   */
  track(promise) {
    if (promise === null || promise === undefined || typeof promise.then !== "function") {
      return;
    }
    const tracked = promise.then(RequestGate.ignore, this.noteFailure.bind(this));
    this.running.add(tracked);
    // Both ways, so even a failure while noting a failure is never left unhandled.
    const done = this.untrack.bind(this, tracked);
    tracked.then(done, done);
  }

  /**
   * Forget a finished handler.
   *
   * :param tracked: The tracked promise.
   */
  untrack(tracked) {
    this.running.delete(tracked);
  }

  /**
   * Note a failed command or handler. A request that is gone or a closed pipe is normal
   * and not noted; a command with no answer in time is, and so is any other error.
   *
   * :param error: The error.
   * :param method: Where it happened, when known.
   */
  noteFailure(error, method) {
    const code = error !== null && typeof error === "object" ? error.code : undefined;
    if (code === "closed" || code === "protocol") {
      return;
    }
    const where = typeof method === "string" ? method : (error && typeof error.method === "string" ? error.method : "");
    this.addError(code === "timeout" ? "timeout" : "bug", where, error);
  }

  /**
   * Add a problem to takeErrors()'s list, with its message masked and cut.
   *
   * :param kind: "timeout" or "bug".
   * :param method: Where it happened.
   * :param error: The error.
   */
  addError(kind, method, error) {
    let message = error !== null && typeof error === "object" && typeof error.message === "string" ? error.message : String(error);
    if (this.keys !== null && typeof this.keys === "object" && typeof this.keys.mask === "function") {
      message = this.keys.mask(message);
    }
    this.errors.push({
      at: this.clock(),
      kind: kind,
      method: String(method),
      message: SecretScan.maskText(message).slice(0, RequestGate.MAX_ERROR),
    });
  }

  /**
   * Call an optional method of a dependency.
   *
   * :param target: The dependency.
   * :param name: The method's name.
   * :param fallback: What to return when it has no such method.
   * :return: The method's result, or the fallback.
   */
  call(target, name, fallback) {
    if (target === null || typeof target !== "object" || typeof target[name] !== "function") {
      return fallback;
    }
    return target[name]();
  }

  /**
   * Do nothing: the settled value of a tracked handler is not used.
   */
  static ignore() {
  }

  /**
   * Say whether a pause is at the response stage.
   *
   * :param params: The Fetch.requestPaused parameters.
   * :return: True when the response status or error is set.
   */
  static responseStage(params) {
    return params.responseStatusCode !== undefined || params.responseErrorReason !== undefined;
  }

  /**
   * Say whether a host is on the runner's computer or network: a non-public IP literal,
   * one in the runner's own blocks, or a loopback name.
   *
   * :param host: The host, without brackets.
   * :param blocks: The runner blocks, from AddressRules.runnerBlocks().
   * :return: True when the gates refuse it.
   */
  static privateHost(host, blocks) {
    if (AddressRules.ipVersion(host) !== 0) {
      return !AddressRules.isPublic(host, blocks);
    }
    return AddressRules.isLoopbackName(host);
  }

  /**
   * Split a URL into the parts a RequestRecord keeps.
   *
   * :param url: The URL.
   * :return: { origin, host, port, path }: host in lower case and an IPv6 address without
   *   brackets; port explicit or the scheme's default; port 0 and host "" for a URL that
   *   is not http or https.
   */
  static urlParts(url) {
    let parsed = null;
    try {
      parsed = new URL(String(url));
    } catch (error) {
      return {
        origin: "null",
        host: "",
        port: 0,
        path: "",
      };
    }
    const web = parsed.protocol === "http:" || parsed.protocol === "https:";
    return {
      origin: parsed.origin,
      host: web ? RequestGate.bareHost(parsed.hostname) : "",
      port: web ? RequestGate.portOf(parsed) : 0,
      path: parsed.pathname,
    };
  }

  /**
   * Split a WebSocket URL into its host, port, path and the http origin it stands for.
   *
   * :param url: The ws: or wss: URL.
   * :return: { host, port, path, origin }, or null when it is not a WebSocket URL.
   */
  static socketParts(url) {
    let parsed = null;
    try {
      parsed = new URL(String(url));
    } catch (error) {
      return null;
    }
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
      return null;
    }
    const web = new URL(String(url).replace(/^ws/i, "http"));
    return {
      host: RequestGate.bareHost(parsed.hostname),
      port: RequestGate.portOf(parsed),
      path: parsed.pathname,
      origin: web.origin,
    };
  }

  /**
   * Remove the brackets of an IPv6 host and lower-case it.
   *
   * :param hostname: The URL's hostname.
   * :return: The host.
   */
  static bareHost(hostname) {
    const host = String(hostname).toLowerCase();
    return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  }

  /**
   * Give a parsed URL's port, or its scheme's default.
   *
   * :param parsed: The URL object.
   * :return: The port number.
   */
  static portOf(parsed) {
    if (parsed.port !== "") {
      return Number(parsed.port);
    }
    return parsed.protocol === "https:" || parsed.protocol === "wss:" ? 443 : 80;
  }

  /**
   * Copy headers with lower-case names. Names are defined as own properties, so a header
   * named __proto__ changes no prototype.
   *
   * :param headers: The headers object.
   * :return: The copy.
   */
  static lowerHeaders(headers) {
    const out = {};
    if (headers === null || typeof headers !== "object") {
      return out;
    }
    for (const name of Object.keys(headers)) {
      Object.defineProperty(out, name.toLowerCase(), {
        value: String(headers[name]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }

  /**
   * Give a request's body: its postData, else the UTF-8 of its joined postDataEntries.
   *
   * :param request: The request object of a Fetch or Network event.
   * :return: The body, or null when none can be read.
   */
  static bodyOf(request) {
    if (typeof request.postData === "string") {
      return request.postData;
    }
    if (!Array.isArray(request.postDataEntries)) {
      return null;
    }
    const chunks = [];
    for (const entry of request.postDataEntries) {
      if (entry !== null && typeof entry === "object" && typeof entry.bytes === "string") {
        chunks.push(Buffer.from(entry.bytes, "base64"));
      }
    }
    return chunks.length ? Buffer.concat(chunks).toString("utf8") : null;
  }

  /**
   * Give a request's Origin header.
   *
   * :param record: The RequestRecord.
   * :return: The value, or null when it has none.
   */
  static originHeader(record) {
    const origin = record.headers.origin;
    return typeof origin === "string" && origin !== "" ? origin : null;
  }

  /**
   * Give the model a request names: its JSON body's model, or Gemini's model in the path.
   *
   * :param record: The RequestRecord.
   * :return: The model, or "".
   */
  static requestModel(record) {
    if (typeof record.body === "string" && record.body !== "") {
      try {
        const value = JSON.parse(record.body);
        if (value !== null && typeof value === "object" && typeof value.model === "string") {
          return value.model;
        }
      } catch (error) {
        // Not JSON: the path may still name the model.
      }
    }
    const found = /\/models\/([^/:]+):/.exec(record.path);
    return found === null ? "" : found[1];
  }

  /**
   * Copy a request without one cookie, for telling the reference runtime's key cookie
   * apart from other places of the fake key.
   *
   * :param record: The RequestRecord.
   * :param name: The cookie's name.
   * :return: The copy, or null when the request has no such cookie.
   */
  static withoutCookie(record, name) {
    const cookie = record.headers.cookie;
    if (typeof cookie !== "string") {
      return null;
    }
    const kept = [];
    let removed = false;
    for (const part of cookie.split(";")) {
      if (part.split("=")[0].trim() === name) {
        removed = true;
      } else if (part.trim() !== "") {
        kept.push(part.trim());
      }
    }
    if (!removed) {
      return null;
    }
    const headers = RequestGate.lowerHeaders(record.headers);
    if (kept.length) {
      headers.cookie = kept.join("; ");
    } else {
      delete headers.cookie;
    }
    return Object.assign({}, record, {
      headers: headers,
    });
  }

  /**
   * Give the SHA-256 digest of a credential, as PageEvidence.digest() does: lower-case hex
   * of its UTF-8 bytes.
   *
   * :param value: The credential.
   * :return: The digest.
   */
  static digest(value) {
    return createHash("sha256").update(String(value), "utf8").digest("hex");
  }

  /**
   * Make an answer header.
   *
   * :param name: The header's name.
   * :param value: Its value.
   * :return: { name, value }.
   */
  static header(name, value) {
    return {
      name: name,
      value: value,
    };
  }

  /**
   * Describe a model request the script answered, for a single site's progress lines:
   * which agent asked, with how many tools, and what the script answered.
   *
   * :param seq: The request's number in the visit.
   * :param cls: Its Classification.
   * :param step: The script's ScriptStep.
   * :return: The line.
   */
  static answerLine(seq, cls, step) {
    const speaker = cls.speaker !== null && typeof cls.speaker === "object" && typeof cls.speaker.agent === "string" ? cls.speaker.agent : "an agent the check couldn't name";
    const count = cls.conversation !== null && Array.isArray(cls.conversation.tools) ? cls.conversation.tools.length : 0;
    const call = step.reply.kind === "tool" && step.reply.call !== null && typeof step.reply.call === "object" ? step.reply.call : null;
    let answer = "its final text";
    if (call !== null) {
      const args = RequestGate.cut(JSON.stringify(call.args === undefined ? {} : call.args), RequestGate.ARGS_LIMIT);
      answer = `call ${String(call.name)} ${args}`;
    } else if (step.reply.kind === "text" && step.reply.text === "") {
      answer = "nothing";
    }
    return `Page check:   model request ${seq} from ${speaker} (${count} tool${count === 1 ? "" : "s"}); the check's script answered: ${answer}.`;
  }

  /**
   * Cut a text to a length, marking the cut with "…".
   *
   * :param text: The text.
   * :param limit: The most characters to keep.
   * :return: The text, cut when longer.
   */
  static cut(text, limit) {
    const value = String(text);
    return value.length > limit ? `${value.slice(0, limit)}…` : value;
  }

  /**
   * Make the step used when the script gave no answer: an empty text.
   *
   * :return: A ScriptStep that opens no window.
   */
  static emptyStep() {
    return {
      reply: {
        kind: "text",
        text: "",
      },
      agent: null,
      toolKind: null,
      effect: null,
      effectSource: null,
      nameWarns: false,
      opensWindow: false,
      reason: "the script gave no answer",
    };
  }

  /**
   * Give a message's tool result.
   *
   * :param message: A Conversation message.
   * :return: The toolResult, or null.
   */
  static resultOf(message) {
    if (message === null || typeof message !== "object" || message.toolResult === null || typeof message.toolResult !== "object") {
      return null;
    }
    return message.toolResult;
  }

  /**
   * Say whether a message calls a tool by name.
   *
   * :param message: A Conversation message.
   * :param name: The tool's name.
   * :return: True when one of its calls has that name.
   */
  static callsTool(message, name) {
    if (message === null || typeof message !== "object") {
      return false;
    }
    for (const call of RequestGate.listOf(message.toolCalls)) {
      if (call !== null && typeof call === "object" && call.name === name) {
        return true;
      }
    }
    return false;
  }

  /**
   * Normalize a list of origins into a set.
   *
   * :param list: Origins or URLs.
   * :return: A Set of origins; entries that are not URLs are left out.
   */
  static originSet(list) {
    const set = new Set();
    for (const value of RequestGate.listOf(list)) {
      const origin = RequestGate.originOf(value);
      if (origin !== null) {
        set.add(origin);
      }
    }
    return set;
  }

  /**
   * Give the origin of a URL or origin.
   *
   * :param value: The URL or origin.
   * :return: The origin, or null when it is not a URL.
   */
  static originOf(value) {
    if (typeof value !== "string" || value === "") {
      return null;
    }
    try {
      return new URL(value).origin;
    } catch (error) {
      return null;
    }
  }

  /**
   * Turn URLs into origins and paths without a trailing "/".
   *
   * :param list: The URLs.
   * :return: [{ origin, path }]; entries that are not URLs are left out.
   */
  static pathTargets(list) {
    const targets = [];
    for (const value of RequestGate.listOf(list)) {
      if (typeof value !== "string") {
        continue;
      }
      try {
        const parsed = new URL(value);
        targets.push({
          origin: parsed.origin,
          path: RequestGate.trimSlash(parsed.pathname),
        });
      } catch (error) {
        // A value that is not a URL names no target.
      }
    }
    return targets;
  }

  /**
   * Remove trailing "/" characters from a path.
   *
   * :param path: The path.
   * :return: The path, "" for "/".
   */
  static trimSlash(path) {
    return String(path).replace(/\/+$/, "");
  }

  /**
   * Make the key of an origin and path the script answered.
   *
   * :param origin: The origin.
   * :param path: The path.
   * :return: The key.
   */
  static pairKey(origin, path) {
    return `${origin} ${path}`;
  }

  /**
   * Make the key of a proxy ticket.
   *
   * :param host: The host, without brackets.
   * :param port: The port.
   * :return: The key.
   */
  static ticketKey(host, port) {
    return `${String(host).toLowerCase()} ${Number(port)}`;
  }

  /**
   * Give a DevTools id as text.
   *
   * :param value: The id.
   * :return: The id, or null when it is missing or empty.
   */
  static idOf(value) {
    if (typeof value !== "string" || value === "") {
      return null;
    }
    return value;
  }

  /**
   * Add a value to a Set, or a key and value to a Map, dropping the oldest past MAX_IDS.
   *
   * :param holder: The Set or Map.
   * :param key: The value or key.
   * :param value: The Map value; left out for a Set.
   */
  static remember(holder, key, value) {
    if (holder instanceof Map) {
      holder.delete(key);
      holder.set(key, value);
    } else {
      holder.add(key);
    }
    while (holder.size > RequestGate.MAX_IDS) {
      holder.delete(holder.keys().next().value);
    }
  }

  /**
   * Add strings to a list, each once, in order.
   *
   * :param list: The list.
   * :param values: The values; non-strings and empty strings are left out.
   */
  static addAll(list, values) {
    for (const value of RequestGate.listOf(values)) {
      if (typeof value === "string" && value !== "" && !list.includes(value)) {
        list.push(value);
      }
    }
  }

  /**
   * Return a value when it is a list, else an empty list.
   *
   * :param value: The value.
   * :return: The list.
   */
  static listOf(value) {
    return Array.isArray(value) ? value : [];
  }

  /**
   * Decode percent escapes, and + as a space, when they decode.
   *
   * :param text: The text.
   * :return: The decoded text, or the text with + as spaces.
   */
  static decoded(text) {
    const spaced = text.replace(/\+/g, " ");
    try {
      return decodeURIComponent(spaced);
    } catch (error) {
      return spaced;
    }
  }

  /**
   * Lower-case a text and make every run of white space one space.
   *
   * :param text: The text.
   * :return: The squashed text.
   */
  static squash(text) {
    return String(text).toLowerCase().replace(/\s+/g, " ").trim();
  }
}
