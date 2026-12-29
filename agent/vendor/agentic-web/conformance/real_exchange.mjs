// Makes the page check's one real model request and works out whose fault its answer is.

import { ModelWire } from "./model_wire.mjs";
import { Report } from "./report.mjs";

/**
 * Sends one model request of the real visit for real and judges the answer.
 *
 * plan() picks the request: a readable request to a provider's exact model address that
 * carried the fake key gets the runner's key swapped in, with a short answer limit; a request
 * to a router that takes no key, or to a team's own server, goes out as the page sent it. The
 * answer pauses again at the response stage. The check reads only its start, gives the page
 * the script's text with the provider's CORS headers, never follows a redirect with the
 * runner's key, and judges whose fault a refusal is (judge()).
 *
 * One instance serves one site and counts its real requests across visits. LOCKS lets one
 * real request run at a time per key across a batch's Chromes; the lock is always released.
 * Every message it keeps is masked, so no key reaches a report.
 */
export class RealExchange {
  /**
   * How long the real request's answer may take, in milliseconds, counted from the send.
   */
  static ANSWER_LIMIT_MS = 60000;

  /**
   * The most bytes of the answer the check reads.
   */
  static READ_BYTES = 4096;

  /**
   * The size of each read of an event stream. A read waits until it has its full size or
   * the stream ends, so a stream is read one byte at a time.
   */
  static STREAM_READ_SIZE = 1;

  /**
   * The size of each read of any other answer.
   */
  static PLAIN_READ_SIZE = 4096;

  /**
   * The most answer tokens the real request may ask for.
   */
  static CAP_TOKENS = 256;

  /**
   * The most requests that carry the runner's key for one site.
   */
  static MAX_REAL_PER_SITE = 4;

  /**
   * The most redirects followed on the paths that carry no runner key.
   */
  static MAX_REDIRECTS = 5;

  /**
   * The waits before the second and third real visits, in milliseconds.
   */
  static RETRY_DELAYS_MS = [30000, 60000];

  /**
   * How long a real request waits for another real request on the same key, in milliseconds.
   */
  static LOCK_WAIT_MS = 75000;

  /**
   * The message of the control request.
   */
  static CONTROL_TEXT = "Reply with the word OK.";

  /**
   * The answer limit of the control request.
   */
  static CONTROL_MAX_TOKENS = 16;

  /**
   * How long the control request and the model list may take, in milliseconds.
   */
  static CONTROL_TIMEOUT_MS = 30000;

  /**
   * The most bytes of the control request's answer the check reads.
   */
  static CONTROL_READ_BYTES = 8192;

  /**
   * The most bytes of a provider's model list the check reads.
   */
  static MODEL_LIST_BYTES = 5242880;

  /**
   * Words of a refusal that says the key is out of credit.
   */
  static CREDIT_PATTERN = /insufficient_quota|insufficient[ _]credits?|out of credits?|credit balance|quota|billing|payment required|exceeded your current/i;

  /**
   * Words of a refusal that says the model is unknown.
   */
  static UNKNOWN_MODEL_PATTERN = /model_not_found|unknown model|no such model|invalid model|model.{0,40}(not found|does not exist|not available|is not supported|unknown)/i;

  /**
   * The answer-length fields a refusal of the check's limit names.
   */
  static CAP_PATTERN = /max_tokens|max_completion_tokens|max_output_tokens|maxOutputTokens/;

  /**
   * The provider's answer headers kept on the page's answer, so Chrome applies the
   * provider's CORS rules to it.
   */
  static KEEP_HEADERS = ["access-control-allow-origin", "access-control-allow-credentials", "access-control-expose-headers", "vary"];

  /**
   * The lock of each provider id: a promise chain, shared by every instance in the process.
   */
  static LOCKS = new Map();

  /**
   * The problem preflight() gives a key that is not set.
   */
  static NOT_SET = "not set";

  /**
   * The most characters of a message an outcome keeps.
   */
  static MESSAGE_LIMIT = 200;

  /**
   * The most characters of a URL an outcome keeps.
   */
  static URL_LIMIT = 2048;

  /**
   * The Anthropic API version the control request names.
   */
  static ANTHROPIC_VERSION = "2023-06-01";

  /**
   * The outcome's message when the lock was not free in time.
   */
  static LOCK_BUSY = "another real request for this key did not finish";

  /**
   * The outcome's message when the visit ended before an answer was read.
   */
  static ENDED_TEXT = "the visit ended before the answer came";

  /**
   * The text the page gets when the script's own answer cannot be used.
   */
  static PAGE_TEXT = "The Stage 1 check answered this request.";

  /**
   * What replaces the visit's fake key in kept text.
   */
  static FAKE_MASK = "<fake key>";

  /**
   * The faults of a preflight that got no answer or a down status, by path.
   */
  static PREFLIGHT_DOWN_FAULTS = {
    key: "provider-trouble",
    "provider-path": "path-other",
    "no-key": "router-down",
    "team-fake": "team-down",
  };

  /**
   * The error reasons Fetch.failRequest takes.
   */
  static ERROR_REASONS = [
    "Failed",
    "Aborted",
    "TimedOut",
    "AccessDenied",
    "ConnectionClosed",
    "ConnectionReset",
    "ConnectionRefused",
    "ConnectionAborted",
    "ConnectionFailed",
    "NameNotResolved",
    "InternetDisconnected",
    "AddressUnreachable",
    "BlockedByClient",
    "BlockedByResponse",
  ];

  /**
   * Start with no visit and no real requests.
   *
   * :param keys: The KeyVault.
   * :param options: fetch (for the control request and the model list, default the global
   *   fetch), now (ms), sleep (accepted; every wait here uses the timers, which can be
   *   cancelled), setTimer and clearTimer (default setTimeout and clearTimeout), and
   *   answerLimitMs, lockWaitMs and controlTimeoutMs, which tests shorten.
   */
  constructor(keys, options = {}) {
    const given = options && typeof options === "object" ? options : {};
    this.keys = keys;
    this.fetch = typeof given.fetch === "function" ? given.fetch : globalThis.fetch;
    this.now = typeof given.now === "function" ? given.now : Date.now;
    this.sleep = typeof given.sleep === "function" ? given.sleep : null;
    this.setTimer = typeof given.setTimer === "function" ? given.setTimer : setTimeout;
    this.clearTimer = typeof given.clearTimer === "function" ? given.clearTimer : clearTimeout;
    this.answerLimitMs = RealExchange.limitOf(given.answerLimitMs, RealExchange.ANSWER_LIMIT_MS);
    this.lockWaitMs = RealExchange.limitOf(given.lockWaitMs, RealExchange.LOCK_WAIT_MS);
    this.controlTimeoutMs = RealExchange.limitOf(given.controlTimeoutMs, RealExchange.CONTROL_TIMEOUT_MS);
    // Requests that carried the runner's key, and real requests without it, for this site.
    this.attemptCount = 0;
    this.otherCount = 0;
    this.visit = null;
  }

  /**
   * Read a time limit option.
   *
   * :param value: The option.
   * :param fallback: The constant to use when it is not a non-negative number.
   * :return: The limit in milliseconds.
   */
  static limitOf(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  /**
   * Start a real visit.
   *
   * :param plan: {path: "key" or "no-key", provider}: the working path.
   * :param facts: The site's SiteFacts (or FactsSummary), for the byok_router's origin.
   * :param fakeKey: The visit's fake key, or null on the no-key path.
   */
  beginVisit(plan, facts, fakeKey = null) {
    const router = facts && facts.router ? facts.router : {};
    this.visit = {
      path: plan && plan.path === "no-key" ? "no-key" : "key",
      provider: plan && typeof plan.provider === "string" ? plan.provider : null,
      fakeKey: typeof fakeKey === "string" && fakeKey !== "" ? fakeKey : null,
      byokRouterOrigin: RealExchange.originOf(router.byokRouterAbsolute),
      decided: false,
      outcome: null,
      exchange: null,
      ending: null,
      error: null,
    };
  }

  /**
   * Say whether this visit's real request is decided: it left, its preflight failed, or
   * plan() skipped it. Rule 2 of the gate stops applying then.
   *
   * :return: True once it is.
   */
  realMade() {
    return this.visit !== null && this.visit.decided;
  }

  /**
   * Say whether the real request is following a redirect: a 3xx was followed, its hop has
   * not paused yet, and there is no outcome. A CORS preflight for the new address then goes
   * out as the page sent it, so the router's own CORS answer counts there too.
   *
   * :return: True while it is.
   */
  followingRedirect() {
    const exchange = this.visit === null ? null : this.visit.exchange;
    return exchange !== null && exchange.following === true && !exchange.finished;
  }

  /**
   * Decide whether a request is this visit's real request, and how it goes out. A
   * skip is recorded as the visit's outcome, and the real request is then done.
   *
   * :param record: The RequestRecord.
   * :param classification: The gate's Classification of it.
   * :return: A RealPlan {path, provider, swap, damaged, cap, format}; {skip, detail,
   *   provider} when the runner's key can't be used; or null when it is not the real
   *   request (already made, over the site limit, or not a model request).
   */
  plan(record, classification) {
    const decision = this.planFor(record, classification);
    if (decision !== null && typeof decision.skip === "string") {
      const visit = this.visit;
      const outcome = this.baseOutcome(visit, record, RealExchange.formatOf(classification), RealExchange.conversationOf(record, classification), "key", decision.provider);
      outcome.skipped = decision.skip;
      outcome.skipDetail = decision.detail;
      outcome.fault = RealExchange.judge(outcome, RealExchange.contextOf(visit));
      visit.outcome = outcome;
      visit.decided = true;
    }
    return decision;
  }

  /**
   * Work out plan()'s answer without recording anything.
   *
   * :param record: The RequestRecord.
   * :param classification: Its Classification.
   * :return: As plan().
   */
  planFor(record, classification) {
    const visit = this.visit;
    if (visit === null || visit.decided || !record || !classification || !RealExchange.isModelRequest(classification)) {
      return null;
    }
    const format = RealExchange.formatOf(classification);
    const entry = this.keys.providerForOrigin(typeof record.origin === "string" ? record.origin : record.url);
    if (visit.path === "no-key") {
      return RealExchange.plainPlan("no-key", entry, format);
    }
    const fake = visit.fakeKey;
    if (entry === null) {
      const carries = fake !== null && this.keys.findFake(record, fake).length > 0;
      return RealExchange.plainPlan(carries ? "team-fake" : "no-key", null, format);
    }
    const place = fake === null ? null : this.keys.keyPlace(record, fake, entry);
    if (place === null) {
      // A provider request without the fake key in its key place: the script answers it.
      return null;
    }
    if (!this.keys.isModelAddress(entry, record.url)) {
      return RealExchange.plainPlan("provider-path", entry, format);
    }
    if (format === null || this.attemptCount >= RealExchange.MAX_REAL_PER_SITE) {
      return null;
    }
    if (!this.keys.has(entry.id)) {
      return {
        skip: "no-key-set",
        detail: `${entry.variable} is not set.`,
        provider: entry.id,
      };
    }
    const cost = ModelWire.costProblem(format, RealExchange.conversationOf(record, classification), record.body);
    if (cost !== null) {
      return {
        skip: cost.skipped,
        detail: this.shown(cost.detail, RealExchange.MESSAGE_LIMIT, fake),
        provider: entry.id,
      };
    }
    const cap = ModelWire.capAnswer(format, typeof record.body === "string" ? record.body : "", entry.capField, RealExchange.CAP_TOKENS);
    return {
      path: "key",
      provider: entry.id,
      swap: {
        place: place.place,
        name: place.name,
      },
      // The swap changes every key place that holds the fake key, so damage in any counts.
      damaged: this.keys.keyDamaged(record, fake, entry),
      cap: {
        body: cap.body,
        added: cap.added,
        lowered: cap.lowered,
      },
      format: format,
    };
  }

  /**
   * Build a plan that sends the request as the page sent it.
   *
   * :param path: "no-key", "team-fake" or "provider-path".
   * :param entry: The provider of the request's origin, or null.
   * :param format: The request's format, or null when it is unreadable.
   * :return: The RealPlan.
   */
  static plainPlan(path, entry, format) {
    return {
      path: path,
      provider: entry === null ? null : entry.id,
      swap: null,
      damaged: false,
      cap: null,
      format: format,
    };
  }

  /**
   * Build the Fetch.continueRequest parameters of the real request. On the key path
   * the real key replaces the fake key in its place, Content-Length is dropped so Chrome
   * works it out again, and the body carries the answer limit.
   *
   * :param record: The RequestRecord.
   * :param plan: The RealPlan.
   * :return: The parameters.
   * :raises Error: When the key place no longer holds the fake key, so nothing is sent.
   */
  continueParams(record, plan) {
    if (!plan || plan.path !== "key") {
      return {
        requestId: record.requestId,
        interceptResponse: true,
      };
    }
    const visit = this.visit;
    const swapped = this.keys.swap(record, visit === null ? null : visit.fakeKey, plan.provider, this.keys.realKey(plan.provider));
    if (swapped === null) {
      throw new Error("The real request has no fake key at a model address to replace.");
    }
    const source = swapped.headers ? swapped.headers : record.headers || {};
    const headers = [];
    for (const [name, value] of Object.entries(source)) {
      if (name.toLowerCase() !== "content-length") {
        headers.push({
          name: name,
          value: String(value),
        });
      }
    }
    const body = plan.cap && typeof plan.cap.body === "string" ? plan.cap.body : record.body || "";
    const params = {
      requestId: record.requestId,
      interceptResponse: true,
      headers: headers,
      postData: Buffer.from(body, "utf8").toString("base64"),
    };
    if (typeof swapped.url === "string") {
      params.url = swapped.url;
    }
    return params;
  }

  /**
   * Send the real request and return once it is sent; the answer's time limit starts at the
   * send. On the key path it first waits at most lockWaitMs for the provider's lock (a
   * request that can't get it is answered here as provider trouble), and the lock is
   * released once the exchange ends: on the answer, the time limit, onLoadingFailed,
   * endVisit or onPipeClosed.
   *
   * :param cdp: The CdpPipe.
   * :param record: The RequestRecord, paused at the request stage.
   * :param plan: The RealPlan plan() gave.
   * :param endInFlight: A function that closes the proxy's tunnels of the request, which
   *   ends a request that has left and has no answer yet. It may get [{host, port}] of every
   *   hop.
   */
  async start(cdp, record, plan, endInFlight) {
    const visit = this.visit;
    if (visit === null || !record || !plan || typeof plan.path !== "string") {
      return;
    }
    visit.decided = true;
    const exchange = this.newExchange(visit, cdp, record, plan, endInFlight);
    visit.exchange = exchange;
    if (plan.path === "key") {
      const waitStart = this.now();
      exchange.stage = "lock";
      const lock = await this.acquire(plan.provider, exchange);
      exchange.lockWaitMs = Math.max(0, this.now() - waitStart);
      if (exchange.finished || exchange.ending) {
        // The visit ended during the wait; endVisit() answers for the request.
        lock.release();
        return;
      }
      if (!lock.held) {
        lock.release();
        exchange.errorMessage = RealExchange.LOCK_BUSY;
        await this.answerLocally(cdp, exchange);
        return;
      }
      // The finally that frees the key for the next real request, however this one ends.
      exchange.done.finally(lock.release);
      this.attemptCount += 1;
    } else {
      this.otherCount += 1;
    }
    let params = null;
    try {
      params = this.continueParams(record, plan);
    } catch (error) {
      this.uncount(plan);
      exchange.errorMessage = error.message;
      await RealExchange.quietly(cdp, "Fetch.failRequest", {
        requestId: record.requestId,
        errorReason: "BlockedByClient",
      });
      await this.complete(exchange);
      return;
    }
    exchange.made = true;
    exchange.stage = "sent";
    exchange.startedAt = this.now();
    exchange.timer = this.arm(this.expire.bind(this, exchange), this.answerLimitMs);
    try {
      await cdp.send("Fetch.continueRequest", params);
    } catch (error) {
      // Chrome refused to send it, so nothing left.
      this.uncount(plan);
      exchange.made = false;
      exchange.errorMessage = error && error.message ? error.message : String(error);
      await this.complete(exchange);
    }
  }

  /**
   * Take back the count of a real request that never left.
   *
   * :param plan: The RealPlan.
   */
  uncount(plan) {
    if (plan.path === "key") {
      this.attemptCount = Math.max(0, this.attemptCount - 1);
    } else {
      this.otherCount = Math.max(0, this.otherCount - 1);
    }
  }

  /**
   * Make the state of one real request.
   *
   * :param visit: The visit.
   * :param cdp: The CdpPipe.
   * :param record: The RequestRecord.
   * :param plan: The RealPlan.
   * :param endInFlight: The function that closes the request's tunnels.
   * :return: The state.
   */
  newExchange(visit, cdp, record, plan, endInFlight) {
    const holder = {
      resolve: null,
    };
    const done = new Promise(RealExchange.keepResolve.bind(null, holder));
    return {
      visit: visit,
      cdp: cdp,
      record: record,
      plan: plan,
      conversation: plan.format === null || plan.format === undefined ? null : ModelWire.read(record, plan.format),
      endInFlight: endInFlight,
      requestId: record.requestId,
      ids: [record.requestId],
      networkId: typeof record.networkId === "string" ? record.networkId : null,
      hostPorts: [
        {
          host: record.host,
          port: record.port,
        },
      ],
      stage: "start",
      made: false,
      finished: false,
      ending: false,
      lost: false,
      startedAt: this.now(),
      timer: null,
      cancelLock: null,
      lockWaitMs: 0,
      status: null,
      headers: [],
      bodyStart: null,
      redirect: false,
      redirects: 0,
      // True from a followed 3xx until its hop pauses: the window of the hop's preflight.
      following: false,
      preflight: null,
      timedOut: false,
      cors: null,
      errorMessage: null,
      done: done,
      resolveDone: holder.resolve,
    };
  }

  /**
   * Keep a promise's resolve function in a holder.
   *
   * :param holder: The object that gets resolve.
   * :param resolve: The promise's resolve function.
   */
  static keepResolve(holder, resolve) {
    holder.resolve = resolve;
  }

  /**
   * Wait for a provider's lock, at most lockWaitMs.
   *
   * :param id: The provider id.
   * :param exchange: The exchange, so endVisit can stop the wait.
   * :return: {held, release}: whether the lock is held, and the function that frees this
   *   request's place in the chain (call it either way).
   */
  async acquire(id, exchange) {
    const previous = RealExchange.LOCKS.has(id) ? RealExchange.LOCKS.get(id) : null;
    const holder = {
      resolve: null,
    };
    const mine = new Promise(RealExchange.keepResolve.bind(null, holder));
    const tail = previous === null ? mine : previous.then(RealExchange.passOn.bind(null, mine));
    RealExchange.LOCKS.set(id, tail);
    // The entry is removed only once every request in the chain has finished.
    tail.then(RealExchange.forget.bind(null, id, tail));
    const release = holder.resolve;
    if (previous === null) {
      return {
        held: true,
        release: release,
      };
    }
    const held = await new Promise(this.raceLock.bind(this, previous, exchange));
    return {
      held: held,
      release: release,
    };
  }

  /**
   * Wait for one promise after another.
   *
   * :param mine: The promise to wait for next.
   * :return: The promise.
   */
  static passOn(mine) {
    return mine;
  }

  /**
   * Remove a provider's lock entry when it is still the given chain.
   *
   * :param id: The provider id.
   * :param tail: The chain that finished.
   */
  static forget(id, tail) {
    if (RealExchange.LOCKS.get(id) === tail) {
      RealExchange.LOCKS.delete(id);
    }
  }

  /**
   * Settle true when the earlier request frees the lock, or false at lockWaitMs or when the
   * visit ends.
   *
   * :param previous: The chain of the earlier requests.
   * :param exchange: The waiting exchange.
   * :param resolve: The wait's resolve function.
   */
  raceLock(previous, exchange, resolve) {
    const state = {
      done: false,
      timer: null,
    };
    const settle = RealExchange.settleOnce.bind(null, state, resolve, this.clearTimer);
    state.timer = this.arm(settle.bind(null, false), this.lockWaitMs);
    exchange.cancelLock = settle.bind(null, false);
    previous.then(settle.bind(null, true));
  }

  /**
   * Settle a wait once and stop its timer.
   *
   * :param state: {done, timer}.
   * :param resolve: The wait's resolve function.
   * :param clearTimer: The function that stops a timer.
   * :param value: The value to settle with.
   */
  static settleOnce(state, resolve, clearTimer, value) {
    if (state.done) {
      return;
    }
    state.done = true;
    if (state.timer !== null) {
      clearTimer(state.timer);
    }
    resolve(value);
  }

  /**
   * Start a timer with the given or default timer function.
   *
   * :param callback: The function to call.
   * :param ms: The delay in milliseconds.
   * :return: The timer.
   */
  arm(callback, ms) {
    const setTimer = this.setTimer;
    return setTimer(callback, Math.min(Math.max(ms, 0), 2147483647));
  }

  /**
   * Stop an exchange's answer timer.
   *
   * :param exchange: The exchange.
   */
  stopTimer(exchange) {
    if (exchange.timer !== null) {
      const clearTimer = this.clearTimer;
      clearTimer(exchange.timer);
      exchange.timer = null;
    }
  }

  /**
   * End a real request whose answer did not come within the limit: close its tunnels, so
   * the page's request fails and nothing waits for it. A request whose answer is being
   * read ends by its read's own limit.
   *
   * :param exchange: The exchange.
   */
  expire(exchange) {
    exchange.timer = null;
    if (exchange.finished) {
      return;
    }
    exchange.timedOut = true;
    if (exchange.stage === "sent") {
      this.endTunnels(exchange);
      this.complete(exchange);
    }
  }

  /**
   * Close the proxy's tunnels of a request that left.
   *
   * :param exchange: The exchange.
   */
  endTunnels(exchange) {
    if (typeof exchange.endInFlight !== "function") {
      return;
    }
    try {
      exchange.endInFlight(exchange.hostPorts.slice());
    } catch (error) {
      // The request still ends when the visit's Chrome stops.
    }
  }

  /**
   * Handle the real request's answer, paused at the response stage. Only the event's
   * requestId, status, headers and error reason are read: its request headers and URL hold
   * the runner's key after a swap.
   *
   * :param cdp: The CdpPipe.
   * :param event: The Fetch.requestPaused parameters.
   * :param answerFn: A function (conversation) that gives the script's final-text
   *   WireAnswer for the page.
   */
  async onResponse(cdp, event, answerFn) {
    const requestId = event && typeof event.requestId === "string" ? event.requestId : null;
    const exchange = this.exchangeFor(cdp, requestId);
    if (exchange === null || exchange.finished || exchange.stage !== "sent") {
      // Not a request this visit is waiting on, or one already judged: it goes no further.
      if (requestId !== null) {
        await RealExchange.quietly(cdp, "Fetch.failRequest", {
          requestId: requestId,
          errorReason: "BlockedByClient",
        });
      }
      return;
    }
    exchange.stage = "response";
    const headers = Array.isArray(event.responseHeaders) ? event.responseHeaders : [];
    const status = Number.isInteger(event.responseStatusCode) ? event.responseStatusCode : null;
    if (status === null) {
      const reason = typeof event.responseErrorReason === "string" ? event.responseErrorReason : "no detail";
      exchange.errorMessage = `network error (${reason})`;
      await RealExchange.quietly(cdp, "Fetch.failRequest", {
        requestId: requestId,
        errorReason: RealExchange.ERROR_REASONS.includes(reason) ? reason : "Failed",
      });
      await this.complete(exchange);
      return;
    }
    exchange.status = status;
    exchange.headers = headers;
    if (status >= 300 && status < 400 && ModelWire.headerValue(headers, "location") !== null) {
      await this.onRedirectAnswer(cdp, exchange, requestId);
      return;
    }
    if (exchange.plan.format === null && exchange.plan.path !== "key") {
      // An unreadable request with no runner key: the page gets its router's own answer.
      await RealExchange.quietly(cdp, "Fetch.continueResponse", {
        requestId: requestId,
      });
      await this.complete(exchange);
      return;
    }
    exchange.bodyStart = await this.readStart(cdp, exchange, ModelWire.headerValue(headers, "content-type") || "");
    await this.answerPage(cdp, exchange, headers, answerFn);
    await this.complete(exchange);
  }

  /**
   * Handle a redirect answer: blocked with the runner's key, followed without it.
   *
   * :param cdp: The CdpPipe.
   * :param exchange: The exchange.
   * :param requestId: The paused answer's Fetch requestId.
   */
  async onRedirectAnswer(cdp, exchange, requestId) {
    if (exchange.plan.path === "key") {
      // The runner's key never follows a redirect.
      exchange.redirect = true;
      await RealExchange.quietly(cdp, "Fetch.failRequest", {
        requestId: requestId,
        errorReason: "BlockedByClient",
      });
      await this.complete(exchange);
      return;
    }
    // A visitor's browser follows it, and so does the check: the hop comes back through
    // onRedirectHop().
    exchange.stage = "sent";
    // Until the hop pauses, a CORS preflight for the new address goes out as the page sent it.
    exchange.following = true;
    try {
      await cdp.send("Fetch.continueResponse", {
        requestId: requestId,
      });
    } catch (error) {
      exchange.status = null;
      exchange.errorMessage = error && error.message ? error.message : String(error);
      await this.complete(exchange);
    }
  }

  /**
   * Find the exchange a paused answer belongs to.
   *
   * :param cdp: The CdpPipe the event came on.
   * :param requestId: The Fetch requestId.
   * :return: The exchange, or null.
   */
  exchangeFor(cdp, requestId) {
    const exchange = this.visit === null ? null : this.visit.exchange;
    if (exchange === null || requestId === null || exchange.cdp !== cdp || exchange.requestId !== requestId) {
      return null;
    }
    return exchange;
  }

  /**
   * Read the start of the answer: an event stream one byte at a time, until a complete
   * event shows a reply or an error; any other answer 4 KB at a time. Each read gets the
   * time left of the answer's limit as its own limit, and its timeout is the provider's
   * trouble, never the page's.
   *
   * :param cdp: The CdpPipe.
   * :param exchange: The exchange.
   * :param contentType: The answer's Content-Type.
   * :return: The bytes read, at most READ_BYTES.
   */
  async readStart(cdp, exchange, contentType) {
    exchange.stage = "reading";
    const stream = String(contentType).toLowerCase().includes("text/event-stream");
    const size = stream ? RealExchange.STREAM_READ_SIZE : RealExchange.PLAIN_READ_SIZE;
    const chunks = [];
    let total = 0;
    let handle = null;
    try {
      const opened = await cdp.send("Fetch.takeResponseBodyAsStream", {
        requestId: exchange.requestId,
      }, undefined, this.timeLeft(exchange));
      handle = opened && typeof opened.stream === "string" ? opened.stream : null;
      while (handle !== null && total < RealExchange.READ_BYTES && !exchange.ending) {
        const left = this.timeLeft(exchange);
        if (left <= 0) {
          exchange.timedOut = true;
          break;
        }
        const piece = await cdp.send("IO.read", {
          handle: handle,
          size: size,
        }, undefined, left);
        const bytes = RealExchange.bytesOf(piece);
        if (bytes.length > 0) {
          chunks.push(bytes);
          total += bytes.length;
        }
        if (!piece || piece.eof === true || RealExchange.readEnough(stream, contentType, chunks, bytes)) {
          break;
        }
      }
    } catch (error) {
      if (error && error.code === "timeout") {
        exchange.timedOut = true;
      } else if (!exchange.ending) {
        exchange.lost = true;
        exchange.errorMessage = `the answer could not be read (${error && error.message ? error.message : String(error)})`;
      }
    }
    if (handle !== null) {
      await RealExchange.quietly(cdp, "IO.close", {
        handle: handle,
      });
    }
    return Buffer.concat(chunks).subarray(0, RealExchange.READ_BYTES);
  }

  /**
   * Give the time left of an exchange's answer limit.
   *
   * :param exchange: The exchange.
   * :return: Milliseconds, which may be 0 or less.
   */
  timeLeft(exchange) {
    return this.answerLimitMs - (this.now() - exchange.startedAt);
  }

  /**
   * Turn an IO.read result into bytes.
   *
   * :param piece: The result.
   * :return: A Buffer.
   */
  static bytesOf(piece) {
    if (!piece || typeof piece.data !== "string") {
      return Buffer.alloc(0);
    }
    return piece.base64Encoded === true ? Buffer.from(piece.data, "base64") : Buffer.from(piece.data, "utf8");
  }

  /**
   * Say whether the bytes read so far are enough to judge the answer.
   *
   * :param stream: True for an event stream.
   * :param contentType: The answer's Content-Type.
   * :param chunks: The bytes read so far.
   * :param last: The bytes of the last read.
   * :return: True to stop reading.
   */
  static readEnough(stream, contentType, chunks, last) {
    if (stream) {
      // An event can only end at a line break, so other bytes need no check.
      const byte = last.length > 0 ? last[last.length - 1] : -1;
      if (byte !== 10 && byte !== 13) {
        return false;
      }
    }
    return ModelWire.answerReady(contentType, Buffer.concat(chunks));
  }

  /**
   * Give the page the script's final text in the request's format, with the provider's CORS
   * headers, so Chrome applies the provider's CORS rules. The page never sees the provider's
   * answer.
   *
   * :param cdp: The CdpPipe.
   * :param exchange: The exchange.
   * :param providerHeaders: The provider's answer headers, as [{name, value}].
   * :param answerFn: The function that gives the script's WireAnswer.
   */
  async answerPage(cdp, exchange, providerHeaders, answerFn) {
    const answer = RealExchange.pageAnswer(exchange, answerFn);
    const responseHeaders = [];
    for (const header of providerHeaders) {
      if (header && RealExchange.KEEP_HEADERS.includes(String(header.name).toLowerCase())) {
        responseHeaders.push({
          name: String(header.name),
          value: String(header.value),
        });
      }
    }
    responseHeaders.push({
      name: "Content-Type",
      value: ModelWire.headerValue(answer.headers, "content-type") || "application/json",
    });
    responseHeaders.push({
      name: "Cache-Control",
      value: "no-store",
    });
    await RealExchange.quietly(cdp, "Fetch.fulfillRequest", {
      requestId: exchange.requestId,
      responseCode: 200,
      responseHeaders: responseHeaders,
      body: Buffer.from(answer.body, "utf8").toString("base64"),
    });
  }

  /**
   * Get the script's answer for the page, or a plain text answer when it can't be used.
   *
   * :param exchange: The exchange.
   * :param answerFn: The function that gives the script's WireAnswer.
   * :return: A WireAnswer.
   */
  static pageAnswer(exchange, answerFn) {
    if (typeof answerFn === "function") {
      try {
        const answer = answerFn(exchange.conversation);
        if (answer && typeof answer.body === "string") {
          return answer;
        }
      } catch (error) {
        // The plain answer below still lets the page finish its turn.
      }
    }
    return RealExchange.textAnswer(exchange.record, exchange.plan.format, exchange.conversation, RealExchange.PAGE_TEXT);
  }

  /**
   * Write a plain text answer in a request's format.
   *
   * :param record: The RequestRecord.
   * :param format: The request's format, or null.
   * :param conversation: The request's Conversation, or null.
   * :param text: The text.
   * :return: A WireAnswer.
   */
  static textAnswer(record, format, conversation, text) {
    const kind = ModelWire.FORMATS.includes(format) ? format : "openai-chat";
    const talk = conversation && typeof conversation === "object" ? conversation : ModelWire.read(record, kind);
    return ModelWire.write(kind, talk, {
      kind: "text",
      text: text,
    }, {
      seq: 1,
      origin: ModelWire.headerValue(record.headers, "origin"),
      url: record.url,
    });
  }

  /**
   * Answer a real request the check could not send, so the page can finish its turn.
   *
   * :param cdp: The CdpPipe.
   * :param exchange: The exchange, paused at the request stage.
   */
  async answerLocally(cdp, exchange) {
    const answer = RealExchange.textAnswer(exchange.record, exchange.plan.format, exchange.conversation, RealExchange.PAGE_TEXT);
    await RealExchange.quietly(cdp, "Fetch.fulfillRequest", {
      requestId: exchange.requestId,
      responseCode: answer.status,
      responseHeaders: answer.headers,
      body: Buffer.from(answer.body, "utf8").toString("base64"),
    });
    await this.complete(exchange);
  }

  /**
   * Finish an exchange once: build its outcome, diagnose a refusal on the key path, judge
   * it, and then end the exchange, which releases the lock.
   *
   * :param exchange: The exchange.
   * :return: A promise that resolves when the outcome is set.
   */
  async complete(exchange) {
    if (exchange.finished) {
      return exchange.done;
    }
    exchange.finished = true;
    exchange.stage = "judging";
    this.stopTimer(exchange);
    try {
      let outcome = this.outcomeOf(exchange);
      if (RealExchange.diagnosisNeeded(outcome).control) {
        outcome = await this.diagnose(outcome);
      }
      // A CORS refusal can arrive while the control request runs.
      outcome.cors = exchange.cors;
      outcome.fault = RealExchange.judge(outcome, RealExchange.contextOf(exchange.visit));
      exchange.visit.outcome = outcome;
    } catch (error) {
      // A bug here must not hold the lock; endVisit() reports it.
      exchange.visit.error = error;
    } finally {
      exchange.stage = "done";
      exchange.resolveDone();
    }
    return exchange.done;
  }

  /**
   * Build an exchange's outcome from what was seen, before it is judged.
   *
   * :param exchange: The exchange.
   * :return: The RealOutcome, with every message masked.
   */
  outcomeOf(exchange) {
    const plan = exchange.plan;
    const visit = exchange.visit;
    const outcome = this.baseOutcome(visit, exchange.record, plan.format, exchange.conversation, plan.path, plan.provider);
    outcome.made = exchange.made;
    outcome.timedOut = exchange.timedOut;
    outcome.redirect = exchange.redirect;
    outcome.redirects = exchange.redirects;
    outcome.lockWaitMs = exchange.lockWaitMs;
    outcome.capAdded = plan.cap && typeof plan.cap.added === "string" ? plan.cap.added : null;
    outcome.capLowered = plan.cap && Array.isArray(plan.cap.lowered) ? plan.cap.lowered.slice() : [];
    outcome.keyDamaged = plan.damaged === true;
    outcome.cors = exchange.cors;
    if (exchange.preflight !== null) {
      // A redirect hop's preflight failed, so the preflight rows judge it.
      outcome.preflight = Object.assign({}, exchange.preflight);
    }
    if (plan.path === "provider-path") {
      const entry = this.keys.provider(plan.provider);
      outcome.expectedPath = entry === null ? null : entry.chatPath;
    }
    let status = exchange.lost ? null : exchange.status;
    let message = exchange.errorMessage;
    if (status !== null && exchange.bodyStart !== null) {
      const read = ModelWire.readAnswer(plan.format, status, exchange.headers, exchange.bodyStart);
      const reply = read.reply === true && !exchange.timedOut;
      if (exchange.ending && !reply) {
        // The visit ended before a reply could be read: that is no answer, not a refusal.
        status = null;
        message = message || RealExchange.ENDED_TEXT;
      } else {
        outcome.reply = reply;
        // The start of the reply and the model that sent it, so a single site's run can show
        // that a real model answered. A stream is read only to its first reply chunk, which
        // often holds no text yet.
        outcome.replyText = reply && typeof read.text === "string" && read.text !== "" ? this.shown(read.text, RealExchange.MESSAGE_LIMIT, visit.fakeKey) : null;
        outcome.replyModel = reply && typeof read.model === "string" && read.model !== "" ? this.shown(read.model, RealExchange.MESSAGE_LIMIT, visit.fakeKey) : null;
        outcome.errorCode = this.shown(read.errorCode, RealExchange.MESSAGE_LIMIT, visit.fakeKey);
        if (typeof read.errorMessage === "string" && read.errorMessage !== "") {
          message = read.errorMessage;
        }
        outcome.errorStatus = read.streamError === null ? null : Number.isInteger(read.streamError.status) ? read.streamError.status : 400;
        outcome.answerFormat = ModelWire.answerFormat(ModelWire.headerValue(exchange.headers, "content-type") || "", exchange.bodyStart);
      }
    }
    outcome.status = status;
    outcome.errorMessage = this.shown(message, RealExchange.MESSAGE_LIMIT, visit.fakeKey);
    return outcome;
  }

  /**
   * Build an outcome for one request with every field at its start value.
   *
   * :param visit: The visit.
   * :param record: The RequestRecord.
   * :param format: The request's format, or null.
   * :param conversation: Its Conversation, or null.
   * :param path: The path.
   * :param provider: The provider id, or null.
   * :return: The RealOutcome.
   */
  baseOutcome(visit, record, format, conversation, path, provider) {
    const fake = visit === null ? null : visit.fakeKey;
    const outcome = RealExchange.emptyOutcome(this.attemptCount, this.otherCount);
    outcome.path = path;
    outcome.provider = provider;
    outcome.host = typeof record.host === "string" ? record.host : RealExchange.hostOf(record.url);
    outcome.url = this.shown(record.url, RealExchange.URL_LIMIT, fake);
    outcome.model = conversation && typeof conversation.model === "string" && conversation.model !== "" ? this.shown(conversation.model, RealExchange.MESSAGE_LIMIT, fake) : null;
    outcome.format = format;
    return outcome;
  }

  /**
   * Build an outcome with every field at its start value.
   *
   * :param attempts: The site's runner-key requests so far.
   * :param otherAttempts: The site's other real requests so far.
   * :return: The RealOutcome.
   */
  static emptyOutcome(attempts, otherAttempts) {
    return {
      made: false,
      attempts: attempts,
      otherAttempts: otherAttempts,
      path: null,
      provider: null,
      host: null,
      url: null,
      model: null,
      format: null,
      status: null,
      errorCode: null,
      errorMessage: null,
      errorStatus: null,
      reply: false,
      answerFormat: null,
      cors: null,
      preflight: null,
      redirect: false,
      redirects: 0,
      timedOut: false,
      lockWaitMs: 0,
      capAdded: null,
      capLowered: [],
      skipped: null,
      skipDetail: null,
      controlCheck: null,
      modelListOk: null,
      modelListed: null,
      keyDamaged: false,
      expectedPath: null,
      replyText: null,
      replyModel: null,
      fault: "no-request",
    };
  }

  /**
   * Handle a redirect hop of the real request, paused at the request stage. Without
   * the runner's key it is followed, up to MAX_REDIRECTS; with it, or past the limit, it is
   * failed.
   *
   * :param cdp: The CdpPipe.
   * :param record: The hop's RequestRecord, whose redirectedFrom names the real request.
   * :return: True when the hop belonged to the real request and was handled.
   */
  async onRedirectHop(cdp, record) {
    const exchange = this.visit === null ? null : this.visit.exchange;
    if (exchange === null || !record || exchange.cdp !== cdp || !this.isRedirectHop(record)) {
      return false;
    }
    // The hop itself paused, so any preflight it needed has passed.
    exchange.following = false;
    if (exchange.finished || exchange.plan.path === "key" || exchange.redirects >= RealExchange.MAX_REDIRECTS) {
      // The runner's key never follows a redirect, and no path follows more than the limit.
      // The reason is set first: the failure below makes Chrome report the request failed,
      // which must not read as "no answer".
      const open = !exchange.finished;
      if (open && exchange.plan.path === "key") {
        exchange.redirect = true;
      } else if (open) {
        exchange.errorMessage = "too many redirects";
      }
      if (open) {
        exchange.stage = "response";
      }
      await RealExchange.quietly(cdp, "Fetch.failRequest", {
        requestId: record.requestId,
        errorReason: "BlockedByClient",
      });
      if (open) {
        await this.complete(exchange);
      }
      return true;
    }
    exchange.redirects += 1;
    exchange.requestId = record.requestId;
    exchange.ids.push(record.requestId);
    exchange.hostPorts.push({
      host: record.host,
      port: record.port,
    });
    exchange.status = null;
    exchange.headers = [];
    try {
      await cdp.send("Fetch.continueRequest", {
        requestId: record.requestId,
        interceptResponse: true,
      });
    } catch (error) {
      exchange.errorMessage = error && error.message ? error.message : String(error);
      await this.complete(exchange);
    }
    return true;
  }

  /**
   * Say whether a paused request is a redirect hop of this visit's real request.
   *
   * :param record: The RequestRecord.
   * :return: True when its redirectedFrom names the real request or one of its hops.
   */
  isRedirectHop(record) {
    const exchange = this.visit === null ? null : this.visit.exchange;
    return exchange !== null && !!record && typeof record.redirectedFrom === "string" && exchange.ids.includes(record.redirectedFrom);
  }

  /**
   * Note that the real request failed in Chrome (Network.loadingFailed). With no answer yet
   * that is no answer; after a 2xx answer, a CORS error means the browser refused it.
   *
   * :param networkId: The request's network id.
   * :param corsError: corsErrorStatus.corsError, or null.
   * :param errorText: The failure's errorText.
   * :param hopPreflight: {status, corsError, errorText} when the request failed behind a
   *   preflight of a redirect hop, else null or left out. It is judged as the first
   *   preflight is: refused is CORS, unanswered or a down status is down.
   */
  onLoadingFailed(networkId, corsError, errorText, hopPreflight = null) {
    const exchange = this.visit === null ? null : this.visit.exchange;
    if (exchange === null || exchange.networkId === null || exchange.networkId !== networkId) {
      return;
    }
    const cors = typeof corsError === "string" && corsError !== "" ? corsError : null;
    if (!exchange.finished && exchange.stage === "sent") {
      exchange.errorMessage = String(errorText || cors || "the request failed");
      exchange.cors = cors;
      if (exchange.following && RealExchange.isObject(hopPreflight)) {
        exchange.preflight = {
          status: Number.isInteger(hopPreflight.status) ? hopPreflight.status : null,
          corsError: this.shown(hopPreflight.corsError, RealExchange.MESSAGE_LIMIT, exchange.visit.fakeKey),
          errorText: this.shown(hopPreflight.errorText, RealExchange.MESSAGE_LIMIT, exchange.visit.fakeKey),
        };
      }
      this.complete(exchange);
      return;
    }
    if (cors !== null && RealExchange.isSuccess(exchange.status)) {
      exchange.cors = cors;
      const outcome = exchange.visit.outcome;
      if (exchange.stage === "done" && outcome !== null) {
        outcome.cors = cors;
        outcome.fault = RealExchange.judge(outcome, RealExchange.contextOf(exchange.visit));
      }
    }
  }

  /**
   * Note that the real request's preflight was refused or got no answer, so the request
   * never paused in Fetch. When plan() would have taken it, judge()'s preflight rows judge
   * it, and the real request is done for this visit.
   *
   * :param record: A record built from the request's Network.requestWillBeSent.
   * :param classification: Its Classification.
   * :param failure: {status, corsError, errorText}.
   */
  onPreflightFailed(record, classification, failure) {
    const visit = this.visit;
    if (visit === null || visit.decided) {
      return;
    }
    const decision = this.planFor(record, classification);
    if (decision === null) {
      return;
    }
    const given = failure && typeof failure === "object" ? failure : {};
    const path = typeof decision.path === "string" ? decision.path : "key";
    const outcome = this.baseOutcome(visit, record, RealExchange.formatOf(classification), RealExchange.conversationOf(record, classification), path, decision.provider || null);
    outcome.preflight = {
      status: Number.isInteger(given.status) ? given.status : null,
      corsError: this.shown(given.corsError, RealExchange.MESSAGE_LIMIT, visit.fakeKey),
      errorText: this.shown(given.errorText, RealExchange.MESSAGE_LIMIT, visit.fakeKey),
    };
    outcome.fault = RealExchange.judge(outcome, RealExchange.contextOf(visit));
    visit.outcome = outcome;
    visit.decided = true;
  }

  /**
   * End the visit; it can be called more than once. A request still in flight is ended by
   * closing its tunnels, one still paused is failed, the lock is released, and a visit with
   * no real request gets the no-request outcome.
   *
   * :param cdp: The CdpPipe.
   * :return: A promise of the visit's final RealOutcome, or null with no visit.
   * :raises Error: Through the promise, when finishing the exchange hit a bug.
   */
  endVisit(cdp) {
    const visit = this.visit;
    if (visit === null) {
      return Promise.resolve(null);
    }
    if (visit.ending === null) {
      visit.ending = this.endNow(cdp, visit, RealExchange.ENDED_TEXT);
    }
    return visit.ending;
  }

  /**
   * End the visit after Chrome's DevTools pipe closed, as endVisit() does but without
   * DevTools commands. It runs from a close handler, so its promise never rejects; a bug
   * still shows through endVisit().
   *
   * :return: A promise of the visit's final RealOutcome, or null with no visit.
   */
  onPipeClosed() {
    const visit = this.visit;
    if (visit === null) {
      return Promise.resolve(null);
    }
    if (visit.ending === null) {
      visit.ending = this.endNow(null, visit, "Chrome closed before the answer came");
    }
    return visit.ending.catch(RealExchange.noOutcome);
  }

  /**
   * Give no outcome, for a promise whose error is reported elsewhere.
   *
   * :return: null.
   */
  static noOutcome() {
    return null;
  }

  /**
   * End a visit's real request, whatever stage it is in.
   *
   * :param cdp: The CdpPipe, or null when it closed.
   * :param visit: The visit.
   * :param why: The message for a request that left and got no answer.
   * :return: The visit's final RealOutcome.
   * :raises Error: When finishing the exchange hit a bug.
   */
  async endNow(cdp, visit, why) {
    const exchange = visit.exchange;
    if (exchange === null) {
      if (visit.outcome === null) {
        const outcome = RealExchange.emptyOutcome(this.attemptCount, this.otherCount);
        outcome.skipped = "no-model-request";
        outcome.fault = RealExchange.judge(outcome, RealExchange.contextOf(visit));
        visit.outcome = outcome;
      }
      visit.decided = true;
      return structuredClone(visit.outcome);
    }
    if (!exchange.finished) {
      if (exchange.stage === "lock" || exchange.stage === "start") {
        exchange.ending = true;
        if (typeof exchange.cancelLock === "function") {
          exchange.cancelLock();
        }
        await RealExchange.quietly(cdp, "Fetch.failRequest", {
          requestId: exchange.requestId,
          errorReason: "BlockedByClient",
        });
        exchange.errorMessage = RealExchange.LOCK_BUSY;
        await this.complete(exchange);
      } else if (exchange.stage === "sent") {
        this.endTunnels(exchange);
        exchange.errorMessage = why;
        if (exchange.following) {
          // A followed 3xx is not the answer: the redirect's new address never answered.
          exchange.status = null;
        }
        await this.complete(exchange);
      } else if (exchange.stage === "response" || exchange.stage === "reading") {
        // The answer is paused at the response stage: failing it ends the read at once.
        exchange.ending = true;
        await RealExchange.quietly(cdp, "Fetch.failRequest", {
          requestId: exchange.requestId,
          errorReason: "BlockedByClient",
        });
      }
    }
    await exchange.done;
    if (visit.error !== null) {
      throw visit.error;
    }
    return visit.outcome === null ? null : structuredClone(visit.outcome);
  }

  /**
   * Give the last visit's outcome. It is null until the real request is judged; a CORS
   * refusal that arrives later still updates it.
   *
   * :return: A copy of the RealOutcome, or null.
   */
  outcome() {
    if (this.visit === null || this.visit.outcome === null) {
      return null;
    }
    return structuredClone(this.visit.outcome);
  }

  /**
   * Give the site's count of requests that carried the runner's key.
   *
   * :return: The count.
   */
  get attempts() {
    return this.attemptCount;
  }

  /**
   * Set the site's count of requests that carried the runner's key, such as from a saved
   * evidence file for the batch's last try.
   *
   * :param value: The count, a non-negative integer.
   */
  set attempts(value) {
    if (Number.isInteger(value) && value >= 0) {
      this.attemptCount = value;
    }
  }

  /**
   * Give the site's count of real requests without the runner's key.
   *
   * :return: The count.
   */
  get otherAttempts() {
    return this.otherCount;
  }

  /**
   * Set the site's count of real requests without the runner's key.
   *
   * :param value: The count, a non-negative integer.
   */
  set otherAttempts(value) {
    if (Number.isInteger(value) && value >= 0) {
      this.otherCount = value;
    }
  }

  /**
   * Check a refusal on the key path (rows 8, 10 and 12 of keyRow()) with a fresh control
   * request, and for an unknown-model refusal also the provider's model list. Nothing is
   * reused from an earlier check, so a key that runs out of credit during a batch is seen.
   *
   * :param outcome: The RealOutcome.
   * :return: A copy with controlCheck, modelListOk and modelListed filled when needed.
   */
  async diagnose(outcome) {
    const result = structuredClone(outcome);
    const need = RealExchange.diagnosisNeeded(outcome);
    if (!need.control) {
      return result;
    }
    const control = await this.control(outcome.provider);
    result.controlCheck = {
      ok: control.ok,
      status: control.status,
      code: control.code,
      credit: control.credit,
    };
    if (need.modelList) {
      const list = await this.modelList(outcome.provider);
      result.modelListOk = list.ok;
      result.modelListed = list.ok ? RealExchange.listed(outcome.model, list.models) : null;
    }
    return result;
  }

  /**
   * Say which checks diagnose() makes for an outcome.
   *
   * :param outcome: The RealOutcome.
   * :return: {control, modelList}.
   */
  static diagnosisNeeded(outcome) {
    const given = outcome && typeof outcome === "object" ? outcome : {};
    if (given.path !== "key" || typeof given.skipped === "string" || RealExchange.isObject(given.preflight)) {
      return {
        control: false,
        modelList: false,
      };
    }
    const row = RealExchange.keyRow(given);
    return {
      control: row === 8 || row === 10 || row === 12,
      modelList: row === 12 && RealExchange.UNKNOWN_MODEL_PATTERN.test(RealExchange.errorText(given)),
    };
  }

  /**
   * Send the control request from Node with the runner's key: a short chat request to
   * the provider's test model, or, without one, a request for its model list.
   *
   * :param id: The provider id.
   * :return: {ok, status, code, message, credit}: ok for a 2xx with a reply (or a 2xx list),
   *   credit for a 402 or an out-of-credit refusal; the message masked.
   */
  async control(id) {
    const entry = this.keys.provider(id);
    if (entry === null) {
      return RealExchange.controlResult(false, null, null, "unknown provider", false);
    }
    const real = this.keys.realKey(entry.id);
    if (real === null) {
      return RealExchange.controlResult(false, null, null, `${entry.variable} is not set`, false);
    }
    const headers = RealExchange.authHeaders(entry, real);
    let answer = null;
    if (typeof entry.testModel === "string" && entry.testModel !== "") {
      headers["content-type"] = "application/json";
      answer = await this.call(entry.origin + entry.chatPath, "POST", headers, JSON.stringify(RealExchange.controlBody(entry)), RealExchange.CONTROL_READ_BYTES);
    } else {
      answer = await this.call(entry.origin + entry.modelsPath, "GET", headers, null, RealExchange.CONTROL_READ_BYTES);
    }
    if (answer.error !== null) {
      return RealExchange.controlResult(false, null, null, this.shown(answer.error, RealExchange.MESSAGE_LIMIT, null), false);
    }
    const listOnly = typeof entry.testModel !== "string" || entry.testModel === "";
    const read = ModelWire.readAnswer(listOnly ? null : entry.controlFormat, answer.status, answer.headers, answer.bytes);
    const success = RealExchange.isSuccess(answer.status);
    const ok = listOnly ? success : success && read.reply === true;
    const credit = !ok && (answer.status === 402 || RealExchange.CREDIT_PATTERN.test(`${read.errorCode || ""} ${read.errorMessage || ""}`));
    return RealExchange.controlResult(ok, answer.status, this.shown(read.errorCode, RealExchange.MESSAGE_LIMIT, null), this.shown(read.errorMessage, RealExchange.MESSAGE_LIMIT, null), credit);
  }

  /**
   * Build control()'s result.
   *
   * :param ok: Whether the key works.
   * :param status: The status, or null.
   * :param code: The error code, or null.
   * :param message: The masked message, or null.
   * :param credit: Whether the key is out of credit.
   * :return: {ok, status, code, message, credit}.
   */
  static controlResult(ok, status, code, message, credit) {
    return {
      ok: ok,
      status: status,
      code: code,
      message: message,
      credit: credit,
    };
  }

  /**
   * Build the control request's body.
   *
   * :param entry: The ProviderEntry.
   * :return: The body object.
   */
  static controlBody(entry) {
    const messages = [
      {
        role: "user",
        content: RealExchange.CONTROL_TEXT,
      },
    ];
    if (entry.controlFormat === "anthropic") {
      return {
        model: entry.testModel,
        max_tokens: RealExchange.CONTROL_MAX_TOKENS,
        messages: messages,
      };
    }
    const body = {
      model: entry.testModel,
      messages: messages,
    };
    body[entry.capField] = RealExchange.CONTROL_MAX_TOKENS;
    body.stream = false;
    return body;
  }

  /**
   * Build the headers that carry the runner's key from Node.
   *
   * :param entry: The ProviderEntry.
   * :param real: The runner's key.
   * :return: The headers object.
   */
  static authHeaders(entry, real) {
    if (entry.controlFormat === "anthropic") {
      return {
        "x-api-key": real,
        "anthropic-version": RealExchange.ANTHROPIC_VERSION,
      };
    }
    return {
      authorization: `Bearer ${real}`,
    };
  }

  /**
   * Read a provider's model list with the runner's key.
   *
   * :param id: The provider id.
   * :return: {ok, models}: ok only for a 2xx whose body is a list, and the ids as listed.
   *   When it is not ok the list is unknown, never empty.
   */
  async modelList(id) {
    const entry = this.keys.provider(id);
    const real = entry === null ? null : this.keys.realKey(entry.id);
    if (entry === null || real === null) {
      return RealExchange.listResult(false, []);
    }
    const answer = await this.call(entry.origin + entry.modelsPath, "GET", RealExchange.authHeaders(entry, real), null, RealExchange.MODEL_LIST_BYTES);
    if (answer.error !== null || !RealExchange.isSuccess(answer.status)) {
      return RealExchange.listResult(false, []);
    }
    let parsed = null;
    try {
      parsed = JSON.parse(answer.bytes.toString("utf8"));
    } catch (error) {
      return RealExchange.listResult(false, []);
    }
    const models = RealExchange.modelIds(parsed);
    return models === null ? RealExchange.listResult(false, []) : RealExchange.listResult(true, models);
  }

  /**
   * Build modelList()'s result.
   *
   * :param ok: Whether the list was read.
   * :param models: The model ids.
   * :return: {ok, models}.
   */
  static listResult(ok, models) {
    return {
      ok: ok,
      models: models,
    };
  }

  /**
   * Read the model ids of a parsed list: data[].id, models[].name or models[].id.
   *
   * :param value: The parsed body.
   * :return: The ids as listed, or null when the body is not a list.
   */
  static modelIds(value) {
    if (!RealExchange.isObject(value)) {
      return null;
    }
    const ids = [];
    if (Array.isArray(value.data)) {
      for (const item of value.data) {
        if (RealExchange.isObject(item) && typeof item.id === "string") {
          ids.push(item.id);
        }
      }
      return ids;
    }
    if (Array.isArray(value.models)) {
      for (const item of value.models) {
        if (RealExchange.isObject(item) && typeof item.name === "string") {
          ids.push(item.name);
        } else if (RealExchange.isObject(item) && typeof item.id === "string") {
          ids.push(item.id);
        }
      }
      return ids;
    }
    return null;
  }

  /**
   * Say whether a model list holds a model, as runtime/model.js:40-48 compares them: an
   * entry as listed, or without a leading "models/".
   *
   * :param model: The model the page asked for.
   * :param models: The ids as listed.
   * :return: True when the list holds it.
   */
  static listed(model, models) {
    const wanted = RealExchange.normalizeModel(model);
    for (const name of Array.isArray(models) ? models : []) {
      const text = String(name);
      if (text === wanted || text.replace(/^models\//, "") === wanted) {
        return true;
      }
    }
    return false;
  }

  /**
   * Trim a model name and drop matching quotes around it, as the runtime does.
   *
   * :param value: The model name.
   * :return: The normalized name.
   */
  static normalizeModel(value) {
    let model = String(value === null || value === undefined ? "" : value).trim();
    while (model.length >= 2) {
      const first = model[0];
      const last = model[model.length - 1];
      if (!((first === "\"" && last === "\"") || (first === "'" && last === "'"))) {
        break;
      }
      model = model.slice(1, -1).trim();
    }
    return model;
  }

  /**
   * Make one request from Node, with no redirects, a time limit and a cap on what is read.
   *
   * :param url: The URL.
   * :param method: "GET" or "POST".
   * :param headers: The headers object.
   * :param body: The body text, or null.
   * :param limit: The most bytes to read.
   * :return: {status, headers, bytes, error}: error is null, or why there was no answer.
   */
  async call(url, method, headers, body, limit) {
    const controller = new AbortController();
    const timer = this.arm(controller.abort.bind(controller), this.controlTimeoutMs);
    const fetchImpl = this.fetch;
    try {
      const init = {
        method: method,
        headers: headers,
        redirect: "error",
        signal: controller.signal,
      };
      if (body !== null) {
        init.body = body;
      }
      const response = await fetchImpl(url, init);
      const bytes = await RealExchange.readLimited(response, limit);
      return {
        status: response.status,
        headers: RealExchange.headerObject(response.headers),
        bytes: bytes,
        error: null,
      };
    } catch (error) {
      const text = controller.signal.aborted ? `no answer within ${this.controlTimeoutMs / 1000} s` : error && error.message ? error.message : String(error);
      return {
        status: null,
        headers: {},
        bytes: Buffer.alloc(0),
        error: text,
      };
    } finally {
      const clearTimer = this.clearTimer;
      clearTimer(timer);
    }
  }

  /**
   * Read at most some bytes of a fetch answer's body.
   *
   * :param response: The fetch Response.
   * :param limit: The most bytes.
   * :return: A Buffer.
   */
  static async readLimited(response, limit) {
    if (!response.body || typeof response.body.getReader !== "function") {
      return Buffer.from(await response.arrayBuffer()).subarray(0, limit);
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < limit) {
      const part = await reader.read();
      if (part.done) {
        break;
      }
      const bytes = Buffer.from(part.value);
      chunks.push(bytes);
      total += bytes.length;
    }
    if (total >= limit) {
      try {
        await reader.cancel();
      } catch (error) {
        // The bytes already read are enough.
      }
    }
    return Buffer.concat(chunks).subarray(0, limit);
  }

  /**
   * Copy fetch Headers into a plain object.
   *
   * :param headers: The Headers.
   * :return: An object of lower-case name to value.
   */
  static headerObject(headers) {
    const object = {};
    if (headers && typeof headers[Symbol.iterator] === "function") {
      for (const [name, value] of headers) {
        object[name] = value;
      }
    }
    return object;
  }

  /**
   * Check the runner's keys before the page check: each required key must be set,
   * accepted by the KeyVault and pass control(). Other keys that are set are checked too,
   * unless onlyRequired is true, and a problem with one of them is only a warning.
   *
   * :param keys: The KeyVault.
   * :param required: The provider ids the rows need, as an array or a Set.
   * :param fetchImpl: The fetch for the control requests.
   * :param onlyRequired: True to check only the required keys, as one site does.
   * :return: [{provider, variable, required, ok, busy, problem}] for every required
   *   provider and every other set one, in table order; problem is null or a masked reason
   *   such as "not set" or "refused (401: Invalid API key)". busy is true when the test
   *   failed for provider trouble, such as a 429, so it says nothing about the key.
   */
  static async preflight(keys, required, fetchImpl, onlyRequired = false) {
    const exchange = new RealExchange(keys, {
      fetch: typeof fetchImpl === "function" ? fetchImpl : globalThis.fetch,
    });
    const needed = new Set();
    for (const id of required || []) {
      needed.add(id);
    }
    const rows = [];
    for (const status of keys.status()) {
      const isRequired = needed.has(status.provider);
      if (!isRequired && (onlyRequired || (!status.set && status.problem === null))) {
        continue;
      }
      const row = {
        provider: status.provider,
        variable: status.variable,
        required: isRequired,
        ok: false,
        busy: false,
        problem: null,
      };
      if (status.problem !== null) {
        row.problem = status.problem;
      } else if (!status.set) {
        row.problem = RealExchange.NOT_SET;
      } else {
        const control = await exchange.control(status.provider);
        if (control.ok) {
          row.ok = true;
        } else {
          row.problem = RealExchange.controlProblem(control);
          row.busy = RealExchange.controlBusy(control);
        }
      }
      rows.push(row);
    }
    for (const id of needed) {
      if (keys.provider(id) === null) {
        rows.push({
          provider: id,
          variable: null,
          required: true,
          ok: false,
          busy: false,
          problem: "unknown provider",
        });
      }
    }
    return rows;
  }

  /**
   * Say whether a failed control request failed for provider trouble, not for the key: no
   * answer, a 408, a 429 that isn't about credit, or a 5xx. Such a key may work a moment
   * later, so the key check goes on with it.
   *
   * :param control: control()'s result, with ok false.
   * :return: True for provider trouble.
   */
  static controlBusy(control) {
    if (control.credit) {
      return false;
    }
    const status = control.status;
    return status === null || status === 408 || status === 429 || (typeof status === "number" && status >= 500);
  }

  /**
   * Describe why a control request failed, for the batch's key check.
   *
   * :param control: control()'s result.
   * :return: Words such as "refused (401: Invalid API key)" or "busy (429: Rate limited)".
   */
  static controlProblem(control) {
    const detail = control.message ? `: ${control.message}` : "";
    if (control.credit) {
      return `out of credit (${control.status === null ? "no status" : control.status}${detail})`;
    }
    if (control.status !== null && RealExchange.controlBusy(control)) {
      return `busy (${control.status}${detail})`;
    }
    if (control.status !== null) {
      return `refused (${control.status}${detail})`;
    }
    return `no answer (${control.message ? control.message : "no detail"})`;
  }

  /**
   * Work out whose fault an outcome is, as the static judge() does.
   *
   * :param outcome: The RealOutcome, after diagnose() for a refusal on the key path.
   * :param context: {byokRouterOrigin}: the manifest's byok_router origin, or null.
   * :return: The Fault.
   */
  judge(outcome, context) {
    return RealExchange.judge(outcome, context);
  }

  /**
   * Work out whose fault the real request's outcome is. It is pure and gives a fault
   * for every input: the rows are tried in order, and each path ends with a default row.
   *
   * :param outcome: The RealOutcome, after diagnose() for a refusal on the key path.
   * :param context: {byokRouterOrigin}: the manifest's byok_router origin, or null.
   * :return: The Fault.
   */
  static judge(outcome, context) {
    const given = RealExchange.isObject(outcome) ? outcome : {};
    const path = typeof given.path === "string" ? given.path : null;
    const skipped = typeof given.skipped === "string" ? given.skipped : null;
    if (skipped !== null && skipped.startsWith("cost-")) {
      return "skipped";
    }
    if (path === null || skipped === "no-model-request") {
      return "no-request";
    }
    if (path === "key" && skipped === "no-key-set") {
      return "no-key-set";
    }
    if (RealExchange.isObject(given.preflight)) {
      if (!RealExchange.preflightDown(given.preflight)) {
        return "cors";
      }
      return Object.hasOwn(RealExchange.PREFLIGHT_DOWN_FAULTS, path) ? RealExchange.PREFLIGHT_DOWN_FAULTS[path] : "no-request";
    }
    if (path === "key") {
      return RealExchange.keyFault(given);
    }
    if (path === "provider-path") {
      return RealExchange.answered(given) && (given.status === 404 || given.status === 405) ? "wrong-path" : "path-other";
    }
    if (path === "no-key") {
      return RealExchange.routerFault(given);
    }
    if (path === "team-fake") {
      return RealExchange.teamFault(given, context);
    }
    return "no-request";
  }

  /**
   * Find the row of an outcome on the key path, before the control request decides
   * between a row's faults.
   *
   * :param outcome: The RealOutcome.
   * :return: The row number, 6 to 15: 6 a redirect, 7 no answer, a 408 or a 5xx, 8 out of
   *   credit, 9 another 429, 10 a 401 or 403, 11 a refused answer limit, 12 another refusal,
   *   13 a reply the browser refused for CORS, 14 a reply, 15 any other answer.
   */
  static keyRow(outcome) {
    const status = RealExchange.answered(outcome) ? outcome.status : null;
    if (outcome.redirect === true || (status !== null && status >= 300 && status < 400)) {
      return 6;
    }
    if (status === null) {
      return 7;
    }
    const success = RealExchange.isSuccess(status);
    const inner = success && Number.isInteger(outcome.errorStatus) ? outcome.errorStatus : null;
    // A 2xx is judged by the status of an error inside it, when it has one.
    const effective = success ? inner : status;
    const text = RealExchange.errorText(outcome);
    if (effective !== null && (effective === 408 || (effective >= 500 && effective <= 599))) {
      return 7;
    }
    if (effective === 402 || ((effective === 429 || effective === 400) && RealExchange.CREDIT_PATTERN.test(text))) {
      return 8;
    }
    if (effective === 429) {
      return 9;
    }
    if (effective === 401 || effective === 403) {
      return 10;
    }
    if (effective === 400 && RealExchange.CAP_PATTERN.test(text) && RealExchange.namesField(text, outcome.capAdded)) {
      return 11;
    }
    if (success) {
      if (inner !== null || outcome.reply !== true) {
        return 12;
      }
      return typeof outcome.cors === "string" && outcome.cors !== "" ? 13 : 14;
    }
    return status >= 400 && status <= 499 ? 12 : 15;
  }

  /**
   * Give the fault of an outcome on the key path, from its row (keyRow()).
   *
   * :param outcome: The RealOutcome.
   * :return: The Fault.
   */
  static keyFault(outcome) {
    const row = RealExchange.keyRow(outcome);
    const control = RealExchange.isObject(outcome.controlCheck) ? outcome.controlCheck : null;
    const revoked = control !== null && (control.status === 401 || control.status === 403);
    if (row === 6) {
      return "redirect";
    }
    if (row === 8) {
      if (control !== null && control.credit === true) {
        return "credit";
      }
      return RealExchange.effectiveStatus(outcome) === 400 ? "model-access" : "provider-trouble";
    }
    if (row === 10) {
      if (revoked) {
        return "key-revoked";
      }
      return outcome.keyDamaged === true ? "key-damaged" : "key-refused";
    }
    if (row === 11) {
      return "cap-refused";
    }
    if (row === 12) {
      if (RealExchange.UNKNOWN_MODEL_PATTERN.test(RealExchange.errorText(outcome))) {
        if (outcome.modelListOk !== true) {
          return "model-list-unread";
        }
        return outcome.modelListed === true ? "model-access" : "unknown-model";
      }
      if (control !== null && control.ok === true) {
        return "provider-refused";
      }
      return revoked ? "key-revoked" : "key-refused";
    }
    if (row === 13) {
      return "cors";
    }
    if (row === 14) {
      return "pass";
    }
    return "provider-trouble";
  }

  /**
   * Give the fault of an outcome on the no-key path.
   *
   * :param outcome: The RealOutcome.
   * :return: The Fault.
   */
  static routerFault(outcome) {
    const answered = RealExchange.answered(outcome);
    const success = answered && RealExchange.isSuccess(outcome.status);
    const inner = success && Number.isInteger(outcome.errorStatus) ? outcome.errorStatus : null;
    // A model reply, or an answer in no format the check reads, is the router working.
    const usable = outcome.reply === true || outcome.answerFormat === null || outcome.answerFormat === undefined;
    if (success && inner === null && usable) {
      return typeof outcome.cors === "string" && outcome.cors !== "" ? "cors" : "router-pass";
    }
    if (!answered || RealExchange.isDown(outcome.status) || RealExchange.isDown(inner)) {
      return "router-down";
    }
    return "router-refused";
  }

  /**
   * Give the fault of an outcome on the team-fake path.
   *
   * :param outcome: The RealOutcome.
   * :param context: {byokRouterOrigin}.
   * :return: The Fault.
   */
  static teamFault(outcome, context) {
    const answered = RealExchange.answered(outcome);
    const success = answered && RealExchange.isSuccess(outcome.status);
    const inner = success && Number.isInteger(outcome.errorStatus) ? outcome.errorStatus : null;
    if (success && inner === null && outcome.reply === true) {
      const byok = context && typeof context.byokRouterOrigin === "string" ? context.byokRouterOrigin : null;
      return byok !== null && RealExchange.originOf(outcome.url) === byok ? "team-reply-byok" : "team-reply-other";
    }
    if (!answered || RealExchange.isDown(outcome.status) || RealExchange.isDown(inner)) {
      return "team-down";
    }
    return "team-refused";
  }

  /**
   * Say whether an outcome got an answer: a status, and no time-out.
   *
   * :param outcome: The RealOutcome.
   * :return: True when it did.
   */
  static answered(outcome) {
    return outcome.timedOut !== true && Number.isInteger(outcome.status);
  }

  /**
   * Give the status that decides an answer: an error's inside a 2xx, else the HTTP status.
   *
   * :param outcome: The RealOutcome.
   * :return: The status, or null.
   */
  static effectiveStatus(outcome) {
    if (!RealExchange.answered(outcome)) {
      return null;
    }
    if (RealExchange.isSuccess(outcome.status)) {
      return Number.isInteger(outcome.errorStatus) ? outcome.errorStatus : null;
    }
    return outcome.status;
  }

  /**
   * Say whether a status means the server is down for now: 402, 408, 429 or 5xx.
   *
   * :param status: The status, or null.
   * :return: True when it is.
   */
  static isDown(status) {
    return Number.isInteger(status) && (status === 402 || status === 408 || status === 429 || (status >= 500 && status <= 599));
  }

  /**
   * Say whether a status is a 2xx.
   *
   * :param status: The status, or null.
   * :return: True when it is.
   */
  static isSuccess(status) {
    return Number.isInteger(status) && status >= 200 && status < 300;
  }

  /**
   * Say whether a failed preflight means the router is down: no answer, or a down status.
   * Any other failure is a refusal.
   *
   * :param preflight: {status, corsError, errorText}.
   * :return: True when it is down.
   */
  static preflightDown(preflight) {
    if (Number.isInteger(preflight.status)) {
      return RealExchange.isDown(preflight.status);
    }
    // No status: a CORS error about the preflight means it was answered and refused.
    return !String(preflight.corsError || "").startsWith("Preflight");
  }

  /**
   * Join an outcome's error code and message, for the patterns.
   *
   * :param outcome: The RealOutcome.
   * :return: The text.
   */
  static errorText(outcome) {
    return `${outcome.errorCode || ""} ${outcome.errorMessage || ""}`;
  }

  /**
   * Say whether a refusal's text names a field, ignoring case, "_", "." and "-".
   *
   * :param text: The refusal's text.
   * :param field: The field name, or null.
   * :return: True when it names the field.
   */
  static namesField(text, field) {
    if (typeof field !== "string" || field === "") {
      return false;
    }
    const plain = text.toLowerCase().replace(/[_.-]/g, "");
    return plain.includes(field.toLowerCase().replace(/[_.-]/g, ""));
  }

  /**
   * Say whether a value is a plain object.
   *
   * :param value: The value.
   * :return: True for an object that is not null or a list.
   */
  static isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Say whether a request is a model request plan() can take: readable, or unreadable but
   * carrying a published agent.
   *
   * :param classification: The Classification.
   * :return: True when it is.
   */
  static isModelRequest(classification) {
    return RealExchange.isObject(classification.model) || classification.unreadableModel === true;
  }

  /**
   * Give a classification's model format.
   *
   * :param classification: The Classification.
   * :return: The format, or null.
   */
  static formatOf(classification) {
    return classification && RealExchange.isObject(classification.model) && typeof classification.model.format === "string" ? classification.model.format : null;
  }

  /**
   * Give a request's Conversation, from its classification or read again.
   *
   * :param record: The RequestRecord.
   * :param classification: The Classification.
   * :return: The Conversation, or null for an unreadable request.
   */
  static conversationOf(record, classification) {
    if (classification && RealExchange.isObject(classification.conversation)) {
      return classification.conversation;
    }
    const format = RealExchange.formatOf(classification);
    return format === null ? null : ModelWire.read(record, format);
  }

  /**
   * Give the judge's context for a visit.
   *
   * :param visit: The visit.
   * :return: {byokRouterOrigin}.
   */
  static contextOf(visit) {
    return {
      byokRouterOrigin: visit === null ? null : visit.byokRouterOrigin,
    };
  }

  /**
   * Mask a text for an outcome or a message: the visit's fake key, the runner's keys and
   * other keys, with control characters written as escapes, cut to a limit.
   *
   * :param text: The text, or null.
   * :param limit: The most characters to keep.
   * :param fake: The visit's fake key, or null.
   * :return: The masked text, or null for null.
   */
  shown(text, limit, fake) {
    if (text === null || text === undefined) {
      return null;
    }
    let value = String(text);
    if (typeof fake === "string" && fake !== "") {
      value = value.split(fake).join(RealExchange.FAKE_MASK);
    }
    value = Report.shown(this.keys.mask(value));
    return value.length > limit ? value.slice(0, limit) : value;
  }

  /**
   * Give the origin of a URL.
   *
   * :param value: The URL.
   * :return: The origin, or null.
   */
  static originOf(value) {
    if (typeof value !== "string" || value === "") {
      return null;
    }
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Give the host of a URL.
   *
   * :param value: The URL.
   * :return: The host without its port, or null.
   */
  static hostOf(value) {
    try {
      return new URL(String(value)).hostname;
    } catch (error) {
      return null;
    }
  }

  /**
   * Send a DevTools command whose failure changes nothing, such as failing a request that
   * may already be gone.
   *
   * :param cdp: The CdpPipe, or null when it closed.
   * :param method: The method.
   * :param params: The parameters.
   * :return: The result, or null when it failed.
   */
  static async quietly(cdp, method, params) {
    if (!cdp) {
      return null;
    }
    try {
      return await cdp.send(method, params);
    } catch (error) {
      return null;
    }
  }
}
