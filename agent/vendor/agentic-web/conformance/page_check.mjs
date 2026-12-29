// Runs one site's page check in Chrome: tries, the real visit, findings and settling.
import { mkdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import timers from "node:timers/promises";
import { AddressRules } from "./address_rules.mjs";
import { AgentMatch } from "./agent_match.mjs";
import { ChromeSession } from "./chrome_session.mjs";
import { GuardProxy } from "./guard_proxy.mjs";
import { KeyVault } from "./key_vault.mjs";
import { PageDriver } from "./page_driver.mjs";
import { PageEvidence } from "./page_evidence.mjs";
import { PageRules } from "./page_rules.mjs";
import { RealExchange } from "./real_exchange.mjs";
import { Report } from "./report.mjs";
import { RequestGate } from "./request_gate.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

/**
 * Runs one site's page check: the path and keys, up to three scripted tries, the
 * fake-key search, the real visit and its retries, then the findings and the REVIEWs they
 * settle.
 *
 * Each try and each real visit gets a fresh Chrome behind a fresh guard proxy, with its
 * own page driver and request gate. The evidence, the agent matcher and the real exchange
 * live for the whole site. PageRules turns the evidence into findings, once per try to
 * decide on more tries and the real visit, and once at the end for the verdict.
 *
 * It is also the page driver's listener: the driver tells it about network events,
 * questions, console lines, crashes and popups, and it passes them to the gate and the
 * evidence.
 */
export class PageCheck {
  /**
   * The most tries one site gets.
   */
  static MAX_TRIES = 3;

  /**
   * How long one try may take, in milliseconds (12 minutes).
   */
  static TRY_LIMIT_MS = 720000;

  /**
   * How long one site's tries may take in all before no new try or second run of a try
   * starts, in milliseconds (40 minutes). Three whole tries fit, so only a site whose tries
   * crash or stall and run again meets it.
   */
  static SCRIPTED_LIMIT_MS = 2400000;

  /**
   * How long one real visit may take, in milliseconds (5 minutes).
   */
  static REAL_VISIT_LIMIT_MS = 300000;

  /**
   * How long open questions and MCP discovery may stop the first-request clock for one
   * message, in milliseconds; after that they count as waiting.
   */
  static PAUSE_LIMIT_MS = 60000;

  /**
   * The most messages turn B sends.
   */
  static MAX_TURN_B_SENDS = 4;

  /**
   * How many times a Chrome that fails to start is started again.
   */
  static CHROME_RESTARTS = 1;

  /**
   * How many real visits one stage makes: the first and its 2 retries.
   */
  static REAL_VISITS_PER_STAGE = 3;

  /**
   * How long a turn waits for late requests after the reference panel's turn ended.
   */
  static TURN_STATE_EXTRA_MS = 300;

  /**
   * How long the real turn still waits for the script's text once the real request is
   * judged, so a late CORS refusal is seen.
   */
  static REAL_SETTLE_MS = 1000;

  /**
   * Visit outcomes that end the visit loop and the try.
   */
  static STOP_LOADS = ["down", "refused", "challenge", "signin", "crashed", "hung"];

  /**
   * Visit outcomes that mean Chrome broke, so the try runs once more.
   */
  static BROKEN = ["crashed", "hung"];

  /**
   * Real request faults that get another real visit, up to REAL_VISITS_PER_STAGE.
   */
  static RETRY_FAULTS = ["provider-trouble", "no-request"];

  /**
   * Faults of the site's own router after which a page that takes a key is tried with a
   * visitor's key instead.
   */
  static FALLBACK_FAULTS = ["router-refused", "router-down"];

  /**
   * Faults that stop a batch, with the stop's reason.
   */
  static STOP_FAULTS = {
    credit: "credit",
    "key-revoked": "key",
  };

  /**
   * The real outcome's fault when the site's runner-key requests were already used, so
   * the check made no real visit.
   */
  static REQUEST_LIMIT = "request-limit";

  /**
   * Proxy refusals that put the page's own host on the runner's computer or network.
   */
  static PRIVATE_REASONS = ["non-public address", "runner address", "loopback name"];

  /**
   * The error Chrome gives a request the request gate failed.
   */
  static BLOCKED = "net::ERR_BLOCKED_BY_CLIENT";

  /**
   * The folder under the system's temporary folder for a single site's screenshots.
   */
  static SCREENSHOT_FOLDER = "stage1-page-check";

  /**
   * The detail of a page check that did not run because no Chrome was found.
   */
  static NO_CHROME = "Chrome or Chromium was not found.";

  /**
   * The not-run reason for a site whose files passed but whose networks the file check
   * could not load, so the page has nothing to run.
   */
  static NO_NETWORK = "no-network";

  /**
   * What the report says for NO_NETWORK.
   */
  static NO_NETWORK_TEXT = "The file check loaded no network, so the page has nothing to run.";

  /**
   * Why a single site's page check did not start: the key it needs is not set or does
   * not work.
   */
  static NO_KEY = "no-key";

  /**
   * The words for how a turn ended, for its progress line, by endedBy.
   */
  static ENDED_WORDS = {
    "marker": "the page showed the answer",
    "turn-state": "the page finished",
    "quiet": "the page went quiet",
    "limit": "its time limit",
    "no-request": "the page sent no model request",
    "not-sent": "the check couldn't type the message or press the start button",
  };

  /**
   * The file check results the page check runs for.
   */
  static LAYER1_RESULTS = ["PASS", "REVIEW"];

  /**
   * The most characters of an error message kept in a result.
   */
  static MAX_ERROR = 300;

  /**
   * The most characters of a question or a reply a progress line quotes.
   */
  static QUOTE_LIMIT = 120;

  /**
   * The most characters of a question an answer's progress line quotes to name it.
   */
  static SHORT_QUOTE = 40;

  /**
   * The runner's own address blocks, worked out once per process from its interfaces.
   */
  static RUNNER_BLOCKS = null;

  /**
   * True once this process has deleted stale Chrome profiles.
   */
  static PROFILES_CLEANED = false;

  /**
   * Store the site's facts and the options, and make sure Chrome is cleaned up when the
   * process ends.
   *
   * :param facts: The site's SiteFacts, from SiteCheck.facts().
   * :param options: chrome (the Chrome binary, or null to look for one), localSite,
   *   showBrowser, scriptedOnly, keys (the KeyVault), batch, evidenceFile and
   *   screenshotDir; priorRequests ({ attempts, otherAttempts } an earlier page check of
   *   the site made in the same judging run, or null); for tests only, extraLocalOrigins,
   *   timings, parts (factories of session, proxy, driver, gate and exchange),
   *   proxyOverrides and interfaces; and print, for progress lines in a single-site run.
   */
  constructor(facts, options = {}) {
    const given = options !== null && typeof options === "object" ? options : {};
    this.facts = facts !== null && typeof facts === "object" ? facts : null;
    this.chrome = typeof given.chrome === "string" && given.chrome !== "" ? given.chrome : null;
    this.localSite = given.localSite === true;
    this.showBrowser = given.showBrowser === true;
    this.scriptedOnly = given.scriptedOnly === true;
    // With no KeyVault given, no runner key exists, so nothing real can be sent.
    this.keys = given.keys !== null && typeof given.keys === "object" ? given.keys : new KeyVault({});
    this.batch = given.batch === true;
    this.evidenceFile = typeof given.evidenceFile === "string" && given.evidenceFile !== "" ? given.evidenceFile : null;
    this.screenshotDir = typeof given.screenshotDir === "string" && given.screenshotDir !== "" ? given.screenshotDir : null;
    this.extraLocalOrigins = PageCheck.strings(given.extraLocalOrigins);
    // The driver gets the timings as given, so its own test-only keys reach it too.
    this.driverTimings = given.timings !== null && typeof given.timings === "object" ? given.timings : {};
    this.timings = PageCheck.timingsOf(this.driverTimings);
    this.parts = given.parts !== null && typeof given.parts === "object" ? given.parts : {};
    this.proxyOverrides = given.proxyOverrides !== null && typeof given.proxyOverrides === "object" ? given.proxyOverrides : {};
    this.print = typeof given.print === "function" ? given.print : null;
    this.priorRequests = given.priorRequests !== null && typeof given.priorRequests === "object" ? given.priorRequests : null;
    this.runnerBlocks = PageCheck.runnerBlocksFor(given.interfaces);
    this.localOrigins = this.localOriginsFor();
    this.binaryPath = null;
    // The state of one run, set by run() and lastTry().
    this.summary = null;
    this.plan = null;
    this.order = [];
    this.evidence = null;
    this.match = null;
    this.exchange = null;
    this.working = null;
    this.scores = [];
    // When no new try may start (see SCRIPTED_LIMIT_MS), set as the tries begin.
    this.scriptedDeadline = null;
    this.realResult = null;
    this.autoStart = false;
    this.isLastTry = false;
    this.files = [];
    this.product = "";
    this.browser = null;
    this.visit = null;
    // The visit's questions by id, {kind, text}, for the progress line when one is answered.
    this.asked = new Map();
    // Failures of evidence work started by network events, which nothing else catches.
    this.listenerErrors = [];
    this.listenerFailedHandler = this.listenerFailed.bind(this);
    ChromeSession.installCleanup();
    PageCheck.cleanProfilesOnce();
  }

  /**
   * Run the site's page check.
   *
   * :return: The PageResult. A check that broke gives one with error set; the method
   *   itself does not throw.
   */
  async run() {
    if (this.facts === null) {
      return PageCheck.notRun(PageCheck.NO_NETWORK, PageCheck.NO_NETWORK_TEXT);
    }
    if (!PageCheck.LAYER1_RESULTS.includes(this.facts.layer1Result)) {
      return PageCheck.notRun("layer1-result", this.layer1Words());
    }
    const found = this.binary();
    if (found.binary === null) {
      return this.noChrome(found.note);
    }
    this.binaryPath = found.binary;
    try {
      this.prepare(null);
      this.carryRequests();
      await this.scriptedTries();
      await this.realStage();
      return await this.finish();
    } catch (error) {
      return this.stopped(error);
    }
  }

  /**
   * Make the batch's end-of-batch real request for a row whose real request met provider
   * trouble. The facts come from a replay of the row's saved files; the working path,
   * provider, page URL and the count of runner-key requests come from the saved evidence
   * file, which gets one more real visit and is saved again.
   *
   * :param evidenceFile: The path of the row's saved evidence file.
   * :return: The PageResult. pending.lastTry is always false.
   */
  async lastTry(evidenceFile) {
    if (this.facts === null) {
      return PageCheck.notRun(PageCheck.NO_NETWORK, PageCheck.NO_NETWORK_TEXT);
    }
    const found = this.binary();
    if (found.binary === null) {
      return this.noChrome(found.note);
    }
    this.binaryPath = found.binary;
    this.evidenceFile = evidenceFile;
    this.isLastTry = true;
    try {
      const saved = JSON.parse(await readFile(evidenceFile, "utf8"));
      this.prepare(saved);
      this.restoreRun(saved);
      // At most MAX_REAL_PER_SITE requests ever carry the runner's key for one site.
      if (this.exchange.attempts < RealExchange.MAX_REAL_PER_SITE) {
        this.say("Page check: the last real request.");
        const done = await this.realVisit(this.working.path, this.working.provider, this.working.pageUrl);
        this.realResult = done.outcome;
      }
      return await this.finish();
    } catch (error) {
      return this.stopped(error);
    }
  }

  /**
   * Build the result of a page check that did not run.
   *
   * :param reason: Why it did not run: "files-only", "no-chrome", "layer1-result",
   *   NO_NETWORK or NO_KEY.
   * :param detail: A short text that says more, or null.
   * :return: A PageResult with ran false.
   */
  static notRun(reason, detail) {
    return {
      ran: false,
      notRun: reason,
      notRunDetail: detail === undefined ? null : detail,
      verdict: null,
      evidence: null,
      page: null,
      stop: null,
      error: null,
      pending: {
        lastTry: false,
        downRecheck: false,
      },
      files: [],
    };
  }

  /**
   * Pass a network event of the visit to the request gate and the evidence.
   *
   * :param sessionId: The DevTools session that sent it.
   * :param method: The event's method, such as "Network.loadingFailed".
   * :param params: The event's parameters.
   */
  networkEvent(sessionId, method, params) {
    const browser = this.browser;
    if (browser === null || this.evidence === null) {
      return;
    }
    browser.gate.onNetworkEvent(sessionId, method, params);
    const job = this.evidence.onNetworkEvent(sessionId, method, params, browser.cdp);
    if (job !== null && job !== undefined && typeof job.then === "function") {
      job.then(PageCheck.ignore, this.listenerFailedHandler);
    }
  }

  /**
   * Record a question the page asked.
   *
   * :param q: The QuestionEvidence without showsArgs and id.
   * :return: The question's id, or null when it was not recorded.
   */
  question(q) {
    const id = this.evidence === null ? null : this.evidence.addQuestion(q);
    if (id !== null && id !== undefined && q !== null && typeof q === "object") {
      const asked = {
        kind: typeof q.kind === "string" ? q.kind : "dialog",
        text: this.keys.mask(String(q.text === null || q.text === undefined ? "" : q.text)).replace(/\s+/g, " ").trim(),
      };
      this.asked.set(id, asked);
      // Printed now, since the answer's line comes only once the check has finished
      // answering, which can be after the turn ended.
      this.say(PageCheck.askedLine(asked));
    }
    return id;
  }

  /**
   * Describe a question the page asked, for a single site's progress lines.
   *
   * :param asked: {kind, text} of the question.
   * :return: The line.
   */
  static askedLine(asked) {
    if (asked.kind === "popup") {
      return `Page check:   the page opened a popup (${PageCheck.cut(asked.text || "no address", PageCheck.QUOTE_LIMIT)}).`;
    }
    return `Page check:   the page asked "${PageCheck.cut(asked.text, PageCheck.QUOTE_LIMIT)}".`;
  }

  /**
   * Record how a question was answered.
   *
   * :param id: The question's id.
   * :param answer: "no", "allow" or "none".
   * :param how: "js", "escape", "button", "close" or null.
   * :param pressed: The button's text, or null.
   */
  answered(id, answer, how, pressed) {
    if (this.evidence !== null) {
      this.evidence.answerQuestion(id, answer, how, pressed);
    }
    if (this.asked.has(id)) {
      this.say(PageCheck.answeredLine(this.asked.get(id), answer, how, pressed === null || pressed === undefined ? null : this.keys.mask(String(pressed))));
      this.asked.delete(id);
    }
  }

  /**
   * Describe how the check answered a question, for a single site's progress lines. It
   * names the question in a few words, since other lines can come between the two.
   *
   * :param asked: {kind, text} of the question.
   * :param answer: "no", "allow" or "none".
   * :param how: "js", "escape", "button", "close" or null.
   * :param pressed: The button's text, or null.
   * :return: The line.
   */
  static answeredLine(asked, answer, how, pressed) {
    if (asked.kind === "popup") {
      return "Page check:   the check closed the popup.";
    }
    let reply = "nothing";
    if (answer === "no") {
      reply = "No";
    } else if (answer === "allow") {
      reply = "Allow";
    }
    let detail = "";
    if (pressed !== null) {
      detail = ` (pressed "${PageCheck.cut(pressed, PageCheck.SHORT_QUOTE)}")`;
    } else if (how === "escape") {
      detail = " (pressed Escape)";
    }
    return `Page check:   the check answered ${reply} to "${PageCheck.cut(asked.text, PageCheck.SHORT_QUOTE)}"${detail}.`;
  }

  /**
   * Record a console error, warning, exception or browser alert.
   *
   * :param entry: { at, type, text }.
   */
  consoleEntry(entry) {
    if (this.evidence !== null) {
      this.evidence.addConsole(entry);
    }
  }

  /**
   * Record that the visit's page crashed, which ends the visit.
   *
   * :param info: { at, what }.
   */
  crash(info) {
    if (this.evidence !== null) {
      this.evidence.setCrash(info);
    }
    if (this.visit !== null) {
      this.visit.crashed = true;
      this.visit.crashWords = PageCheck.wordsOf(info);
    }
  }

  /**
   * Note a popup the driver closed; the first one past the driver's cap is a limit.
   *
   * :param info: { at, url, opener, recorded, count }.
   */
  popup(info) {
    if (info === null || typeof info !== "object" || info.recorded !== false || this.visit === null || this.visit.popupNoted) {
      return;
    }
    this.visit.popupNoted = true;
    this.evidence.addLimit(`popups: more than ${PageDriver.MAX_POPUPS}`);
  }

  /**
   * Give the time on the visit's clock.
   *
   * :return: Milliseconds since the visit began.
   */
  now() {
    return this.evidence === null ? 0 : this.evidence.now();
  }

  /**
   * Note a failure of evidence work that a network event started. Lost pipes and
   * timeouts are left to the visit's own checks; anything else is a bug in the check.
   *
   * :param error: The error.
   */
  listenerFailed(error) {
    if (PageCheck.brokenBy(error) !== null || (error && error.code === "protocol")) {
      return;
    }
    this.listenerErrors.push({
      kind: "bug",
      method: "PageEvidence.onNetworkEvent",
      message: this.errorText(error),
    });
  }

  /**
   * Find the Chrome to use: the one given, else the one ChromeSession finds.
   *
   * :return: { binary, note }: the binary's path, or null when there is none; note says
   *   why a Chrome that was found can't be used, such as snap's Chromium, or is null.
   */
  binary() {
    const found = {
      binary: this.chrome !== null ? this.chrome : ChromeSession.locate(null),
      note: null,
    };
    if (found.binary === null) {
      found.note = ChromeSession.findChrome(null).note;
    }
    return found;
  }

  /**
   * Build the result of a check with no Chrome to use, printing why when a Chrome was found
   * but can't be used.
   *
   * :param note: Why the Chrome found can't be used, or null when none was found.
   * :return: A PageResult with ran false and notRun "no-chrome".
   */
  noChrome(note) {
    if (note !== null) {
      this.say(note);
    }
    return PageCheck.notRun("no-chrome", note === null ? PageCheck.NO_CHROME : note);
  }

  /**
   * Say in a few words why the page check does not run after the file check's result.
   *
   * :return: The words.
   */
  layer1Words() {
    return `The file check's result is ${String(this.facts.layer1Result)}.`;
  }

  /**
   * Set up one run: the facts summary, the path plan, the evidence, the agent matcher and
   * the real exchange.
   *
   * :param saved: A saved EvidenceFile to continue from, or null for a new check.
   */
  prepare(saved) {
    this.summary = PageEvidence.summary(this.facts);
    this.plan = this.keys.planPath(this.facts.router);
    // A provider the vault's table lacks can't have a fake key, so it is left out.
    this.order = [];
    for (const id of this.plan.order) {
      if (this.keys.provider(id) !== null) {
        this.order.push(id);
      }
    }
    this.evidence = new PageEvidence(this.facts, {
      maskKeys: this.keys.mask.bind(this.keys),
      run: {
        batch: this.batch,
        localSite: this.localSite,
        scriptedOnly: this.scriptedOnly,
      },
      providerOrigins: this.keys.providerOrigins(),
      providers: this.keys.status(),
    });
    if (saved !== null) {
      this.evidence.restore(saved);
    }
    this.match = new AgentMatch(PageCheck.listOf(this.facts.networks));
    this.exchange = this.makeExchange();
    this.working = {
      path: this.plan.path,
      provider: this.plan.path === "key" ? this.defaultProvider() : null,
      pageUrl: this.facts.pageUrl,
      siteFallback: false,
    };
    this.scores = [];
    this.realResult = null;
    this.files = [];
    this.listenerErrors = [];
  }

  /**
   * Take the working path, the page URL, the runner-key count and how the page starts
   * from a saved evidence file, for the last try.
   *
   * :param saved: The saved EvidenceFile.
   */
  restoreRun(saved) {
    const real = saved.real !== null && typeof saved.real === "object" ? saved.real : null;
    if (real !== null) {
      this.exchange.attempts = Number.isInteger(real.attempts) ? real.attempts : 0;
      this.exchange.otherAttempts = Number.isInteger(real.otherAttempts) ? real.otherAttempts : 0;
    }
    this.realResult = real;
    const kept = saved.path !== null && typeof saved.path === "object" ? saved.path : null;
    if (kept !== null) {
      const pathNow = kept.used === "no-key" ? "no-key" : "key";
      this.working = {
        path: pathNow,
        provider: pathNow === "key" && typeof kept.provider === "string" ? kept.provider : null,
        pageUrl: typeof kept.pageUrl === "string" && kept.pageUrl !== "" ? kept.pageUrl : this.facts.pageUrl,
        siteFallback: kept.siteFallback === true,
      };
    }
    this.autoStart = PageCheck.startsByItself(PageCheck.listOf(saved.tries));
  }

  /**
   * Start the site's request counts from the priorRequests option, so a page check that
   * follows an earlier one in the same judging run, such as the batch's ERROR retry, never
   * sends the runner's key more times than allowed.
   */
  carryRequests() {
    const prior = this.priorRequests;
    if (prior === null) {
      return;
    }
    if (Number.isInteger(prior.attempts) && prior.attempts > 0) {
      this.exchange.attempts = prior.attempts;
    }
    if (Number.isInteger(prior.otherAttempts) && prior.otherAttempts > 0) {
      this.exchange.otherAttempts = prior.otherAttempts;
    }
  }

  /**
   * Give the provider whose fake key the key path uses when no provider ran: the one the
   * manifest names, or else the first of the order.
   *
   * :return: The provider id, or null when the vault knows none.
   */
  defaultProvider() {
    if (this.plan.first !== null && this.keys.provider(this.plan.first) !== null) {
      return this.plan.first;
    }
    return this.order.length ? this.order[0] : null;
  }

  /**
   * Run up to three tries, scoring each to decide whether another is needed.
   */
  async scriptedTries() {
    this.scriptedDeadline = performance.now() + this.timings.scriptedLimitMs;
    for (let n = 1; n <= PageCheck.MAX_TRIES; n += 1) {
      if (n > 1 && !this.scriptedTimeLeft()) {
        // One slow site must not hold up a batch's page pass, so the tries so far decide.
        this.say(`Page check: the site's tries took ${PageCheck.minutesOf(this.timings.scriptedLimitMs)} minutes in all, so no more tries start; the tries so far decide.`);
        break;
      }
      this.say(`Page check: try ${n} of up to ${PageCheck.MAX_TRIES}.`);
      await this.runTry(n);
      this.scores.push(this.scoreOf(n));
      if (!PageRules.moreTries(this.scores)) {
        break;
      }
    }
    this.autoStart = PageCheck.startsByItself(this.evidence.tries());
  }

  /**
   * Run one try. A try whose page crashed or stopped answering runs once more in a new
   * Chrome, keeping its number.
   *
   * :param n: The try's number.
   */
  async runTry(n) {
    const outcome = await this.tryOnce(n);
    if (!PageCheck.BROKEN.includes(outcome)) {
      return;
    }
    if (!this.scriptedTimeLeft()) {
      this.say(`Page check: the site's tries took ${PageCheck.minutesOf(this.timings.scriptedLimitMs)} minutes in all, so try ${n} doesn't run again.`);
      return;
    }
    await this.tryOnce(n);
  }

  /**
   * Say whether a new try, or a second run of one, may still start within SCRIPTED_LIMIT_MS.
   *
   * :return: True while time is left, or when the tries have not started.
   */
  scriptedTimeLeft() {
    return typeof this.scriptedDeadline !== "number" || performance.now() < this.scriptedDeadline;
  }

  /**
   * Write a time in milliseconds as whole minutes, for a progress line.
   *
   * :param ms: The time.
   * :return: The minutes, rounded, such as 40.
   */
  static minutesOf(ms) {
    return Math.round(ms / 60000);
  }

  /**
   * Score the latest run of a try from the evidence, as PageRules sees a saved file.
   *
   * :param n: The try's number.
   * :return: PageRules.scoreTry()'s result.
   */
  scoreOf(n) {
    const file = this.evidence.toJson(null);
    let chosen = null;
    for (const entry of PageRules.finalTries(PageCheck.listOf(file.tries))) {
      if (entry.try === n) {
        chosen = entry;
      }
    }
    return PageRules.scoreTry(chosen, file);
  }

  /**
   * Run one try in a fresh Chrome: try 1 searches for a working fake key, later tries
   * make one visit with the working path.
   *
   * :param n: The try's number.
   * :return: The try's outcome, such as "finished", "down" or "hung".
   * :raises Error: When Chrome won't start or the check itself broke (ERROR).
   */
  async tryOnce(n) {
    const browser = await this.startBrowser();
    this.evidence.beginTry(n, browser.product);
    const deadline = performance.now() + this.timings.tryLimitMs;
    let ended = PageCheck.ending("finished", null);
    try {
      await this.prepareBrowser(browser);
      ended = n === 1 ? await this.searchVisits(browser, deadline) : await this.laterVisit(browser, deadline);
      // Response bodies still being read, so own keys can be traced.
      await this.evidence.idle();
    } catch (error) {
      const broken = PageCheck.brokenBy(error);
      if (broken === null) {
        await this.closeBrowser(browser);
        throw error;
      }
      ended = PageCheck.ending(broken, this.errorText(error));
    }
    await this.closeBrowser(browser);
    this.evidence.endTry(ended.outcome, ended.detail);
    return ended.outcome;
  }

  /**
   * Run try 1's visits: each fake key in order until one runs the network, the folder
   * page once when the page shows no way to start, and the key path when a site-paid page
   * runs nothing but takes a key. It sets the working path for later tries.
   *
   * :param browser: The try's Chrome.
   * :param deadline: The try's end, from performance.now().
   * :return: { outcome, detail } for the try.
   */
  async searchVisits(browser, deadline) {
    let pathNow = this.plan.path;
    let queue = this.queueFor(pathNow);
    let index = 0;
    let pageUrl = this.facts.pageUrl;
    let folderTried = false;
    let siteFallback = false;
    let fieldSeen = false;
    // True once a visit finished its key search, so "no key field" means something.
    let searched = false;
    let working = null;
    let ended = PageCheck.ending("finished", null);
    while (index < queue.length) {
      if (performance.now() >= deadline) {
        ended = PageCheck.ending("time-limit", null);
        break;
      }
      const provider = queue[index];
      let visit = await this.scriptedVisit(browser, provider, pageUrl, pathNow, deadline);
      if (!PageCheck.STOP_LOADS.includes(visit.load) && visit.startMode === null && !visit.timedOut && this.facts.fallbackUrl && !folderTried) {
        folderTried = true;
        pageUrl = this.facts.fallbackUrl;
        visit = await this.scriptedVisit(browser, provider, pageUrl, pathNow, deadline);
      }
      if (PageCheck.STOP_LOADS.includes(visit.load)) {
        ended = PageCheck.ending(visit.load, visit.detail);
        break;
      }
      searched = true;
      fieldSeen = fieldSeen || visit.fieldFound;
      if (visit.ran) {
        working = provider;
        break;
      }
      if (visit.timedOut) {
        ended = PageCheck.ending("time-limit", null);
        break;
      }
      if (pathNow === "key" && visit.fieldFound) {
        index += 1;
        continue;
      }
      if (pathNow === "no-key" && visit.fieldFound) {
        // The site pays, but its page ran nothing and takes a key: the key path instead.
        pathNow = "key";
        siteFallback = true;
        queue = this.queueFor(pathNow);
        index = 0;
        continue;
      }
      break;
    }
    // No key field even after a launcher opened: the site runs on its own default.
    if (pathNow === "key" && searched && !fieldSeen) {
      pathNow = "no-key";
    }
    this.working = {
      path: pathNow,
      provider: pathNow === "key" ? (working !== null ? working : this.defaultProvider()) : null,
      pageUrl: pageUrl,
      siteFallback: siteFallback,
    };
    this.savePath();
    return ended;
  }

  /**
   * Record the working path in the evidence, which the last try reads.
   */
  savePath() {
    this.evidence.setPath({
      planned: this.plan.path,
      used: this.working.path,
      provider: this.working.provider,
      fakeKeyOrder: this.order.slice(),
      pageUrl: this.working.pageUrl,
      siteFallback: this.working.siteFallback,
    });
  }

  /**
   * Give the fake-key providers a path tries, in order.
   *
   * :param pathNow: "key" or "no-key".
   * :return: The provider ids, or [null] for one visit without a fake key.
   */
  queueFor(pathNow) {
    if (pathNow === "key" && this.order.length) {
      return this.order.slice();
    }
    return [null];
  }

  /**
   * Run a later try's one visit, with try 1's working path, provider and page URL.
   *
   * :param browser: The try's Chrome.
   * :param deadline: The try's end, from performance.now().
   * :return: { outcome, detail } for the try.
   */
  async laterVisit(browser, deadline) {
    const working = this.working;
    const visit = await this.scriptedVisit(browser, working.provider, working.pageUrl, working.path, deadline);
    if (PageCheck.STOP_LOADS.includes(visit.load)) {
      return PageCheck.ending(visit.load, visit.detail);
    }
    if (visit.timedOut) {
      return PageCheck.ending("time-limit", null);
    }
    return PageCheck.ending("finished", null);
  }

  /**
   * Run one scripted visit: a new browser context, its own script and marker, the
   * load turn begun before the page opens, the key, the start, and turns A to C.
   *
   * :param browser: The try's Chrome.
   * :param provider: The fake key's provider id, or null.
   * :param pageUrl: The page to open.
   * :param pathNow: "key" or "no-key".
   * :param deadline: The try's end, from performance.now().
   * :return: { load, detail, ran, fieldFound, startMode, timedOut }.
   * :raises Error: When the check itself broke.
   */
  async scriptedVisit(browser, provider, pageUrl, pathNow, deadline) {
    const visit = this.newVisit(browser, "scripted", provider, pageUrl, pathNow, deadline);
    this.say(visit.providerName === null ? "Page check: opening the page, with no key." : `Page check: opening the page, typing a stand-in ${visit.providerName} key (your key never goes into the page).`);
    let failure = null;
    try {
      this.evidence.beginVisit({
        mode: "scripted",
        pageUrl: pageUrl,
        key: {
          planned: pathNow,
          provider: visit.provider,
        },
        model: visit.model,
      });
      visit.record = this.evidence.visit;
      this.evidence.addFakeKey(visit.fake);
      browser.gate.beginVisit(this.gateState("scripted", visit.fake, null), visit.model);
      // At once, so a model request sent while the page loads or saves the key meets a turn.
      browser.gate.beginTurn("load");
      await this.scriptedSteps(browser, visit);
    } catch (error) {
      failure = error;
    }
    await this.closeVisit(browser, visit, failure);
    return {
      load: visit.load,
      detail: visit.detail,
      ran: visit.record !== null && PageRules.ranRequests(visit.record).length > 0,
      fieldFound: visit.key.fieldFound,
      startMode: visit.start.mode,
      timedOut: visit.timedOut,
    };
  }

  /**
   * Make the state of one visit: its fake key, marker and script.
   *
   * :param browser: The visit's Chrome.
   * :param mode: "scripted" or "real".
   * :param provider: The fake key's provider id, or null.
   * :param pageUrl: The page to open.
   * :param pathNow: "key" or "no-key".
   * :param deadline: When the visit's waits stop, from performance.now().
   * :return: The visit state.
   */
  newVisit(browser, mode, provider, pageUrl, pathNow, deadline) {
    const entry = typeof provider === "string" ? this.keys.provider(provider) : null;
    const marker = ScriptedModel.newMarker();
    const limitWords = mode === "real" ? `real visit ${PageCheck.durationWords(this.timings.realVisitLimitMs)}` : `try ${PageCheck.durationWords(this.timings.tryLimitMs)}`;
    const visit = {
      mode: mode,
      browser: browser,
      provider: entry === null ? null : entry.id,
      providerName: entry === null ? null : entry.name,
      path: pathNow,
      pageUrl: pageUrl,
      deadline: deadline,
      limitWords: limitWords,
      // One budget for finding the key field, the message box or a start button.
      findLeftMs: this.timings.findLimitMs,
      fake: entry === null ? null : this.keys.fakeKey(entry.id),
      marker: marker,
      model: new ScriptedModel(this.summary, {
        marker: marker,
      }),
      record: null,
      layout: null,
      listed: [],
      key: {
        fieldFound: false,
        typed: false,
      },
      start: {
        mode: null,
      },
      load: "ok",
      detail: null,
      turnB: {
        sends: 0,
        stoppedBy: "not-needed",
      },
      reloaded: false,
      crashed: false,
      crashWords: null,
      timedOut: false,
      popupNoted: false,
      markerAtSend: PageCheck.markerCounts(null),
      realBegun: false,
      realAt: 0,
    };
    this.visit = visit;
    return visit;
  }

  /**
   * Run the steps of a scripted visit after it began.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async scriptedSteps(browser, visit) {
    // The visit's time limit is checked between its steps too, so a visit that starts
    // just before the try's end does no more than load the page.
    if (!(await this.openPage(browser, visit)) || this.visitOver(visit)) {
      return;
    }
    await this.prepareTurns(browser, visit);
    if (this.visitOver(visit)) {
      return;
    }
    await this.keyStep(browser, visit);
    if (this.visitOver(visit)) {
      return;
    }
    await this.endLoadTurn(browser);
    if (this.visitOver(visit) || !(await this.startStep(browser, visit))) {
      return;
    }
    // A page that starts by itself gets no turn.
    if (visit.start.mode === "auto") {
      return;
    }
    await this.turnA(browser, visit);
    await this.turnB(browser, visit);
    await this.turnC(browser, visit);
  }

  /**
   * Open the page and judge its load. A page that loaded tells the gate its top frame and
   * origin.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: True when the page loaded and the visit goes on.
   */
  async openPage(browser, visit) {
    const load = await browser.driver.openVisit(visit.pageUrl);
    this.evidence.addProxyLog(browser.proxy.takeLog());
    const judged = this.judgeLoad(load, visit);
    visit.load = judged.load;
    visit.detail = judged.detail;
    this.evidence.setLoad(judged.load, judged.detail, typeof load.finalUrl === "string" ? load.finalUrl : null, typeof load.mainStatus === "number" ? load.mainStatus : null);
    if (judged.load !== "ok") {
      return false;
    }
    browser.gate.setPage(load.topFrameId, load.origin);
    return true;
  }

  /**
   * Judge how the page loaded: crashed, refused (its address is on the runner's
   * computer or network), a bot challenge header, down (the page or one of its own files
   * was not served), or ok.
   *
   * :param load: The driver's LoadResult.
   * :param visit: The visit state.
   * :return: { load, detail }.
   */
  judgeLoad(load, visit) {
    if (load.crashed === true || visit.crashed) {
      return PageCheck.loadWords("crashed", visit.crashWords || "the page crashed while it loaded");
    }
    const refused = this.refusedAddress(load, visit);
    if (refused !== null) {
      return PageCheck.loadWords("refused", `refused ${refused}`);
    }
    if (load.challengeHeader === true) {
      return PageCheck.loadWords("challenge", "a cf-mitigated: challenge header");
    }
    if (load.ok === true) {
      return PageCheck.loadWords("ok", null);
    }
    const file = load.fileDown;
    if (file !== null && typeof file === "object") {
      const what = typeof file.status === "number" ? String(file.status) : file.errorText || "no answer";
      return PageCheck.loadWords("down", `${String(file.url)}: ${what}`);
    }
    if (PageDriver.isDownStatus(load.mainStatus)) {
      return PageCheck.loadWords("down", String(load.mainStatus));
    }
    return PageCheck.loadWords("down", load.errorText ? String(load.errorText) : "no answer");
  }

  /**
   * Find the address the page's own host was refused at: a proxy refusal of a private,
   * runner or loopback address for that host and port, or rule 1 failing the page's
   * document.
   *
   * :param load: The driver's LoadResult.
   * :param visit: The visit state.
   * :return: The address or host, or null when the page was not refused.
   */
  refusedAddress(load, visit) {
    const record = visit.record;
    if (record === null) {
      return null;
    }
    const page = PageCheck.hostOf(visit.pageUrl);
    const port = PageCheck.pagePort(visit.pageUrl);
    for (const refusal of PageCheck.listOf(record.proxyRefusals)) {
      // Another port of the same host is another server, so its refusal is not the page's.
      if (PageCheck.PRIVATE_REASONS.includes(refusal.reason) && String(refusal.host).toLowerCase() === page && Number(refusal.port) === port) {
        return refusal.address ? String(refusal.address) : page;
      }
    }
    // Only the page's own document failing makes the load fail with the gate's error.
    if (load.ok === true || !String(load.errorText || "").includes(PageCheck.BLOCKED)) {
      return null;
    }
    for (const request of PageCheck.listOf(record.requests)) {
      if (request.type === "Document" && request.rule === 1) {
        const host = PageCheck.hostOf(request.url);
        return host === null ? page : host;
      }
    }
    return null;
  }

  /**
   * Give the port a page URL uses: its own, or the scheme's default.
   *
   * :param url: The URL text.
   * :return: The port, or null when it is not a URL.
   */
  static pagePort(url) {
    try {
      const parsed = new URL(String(url));
      if (parsed.port !== "") {
        return Number(parsed.port);
      }
      return parsed.protocol === "https:" ? 443 : 80;
    } catch (error) {
      return null;
    }
  }

  /**
   * Read the layout and the panel's labels, set the question policy's inputs and start
   * answering questions.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async prepareTurns(browser, visit) {
    visit.layout = await browser.driver.detectLayout();
    this.evidence.setLayout(visit.layout);
    await this.readPanel(browser, visit);
    browser.driver.setActionNames(this.actionNames(visit));
    browser.driver.startQuestions();
    browser.gate.onCallWindow(browser.driver.setCallWindow);
  }

  /**
   * Read the reference runtime's action list into the script, the evidence and the
   * question policy's names. It is read whatever layout the check drives, since a page
   * built on the reference runtime can still show the list when the check falls back to
   * its generic search; a page without the list gives empty lists.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async readPanel(browser, visit) {
    const panel = await browser.driver.readPanelLabels();
    visit.model.addPageLabels(panel);
    this.evidence.setPanelLabels(panel);
    for (const name of PageCheck.strings(panel && panel.listed)) {
      if (!visit.listed.includes(name)) {
        visit.listed.push(name);
      }
    }
  }

  /**
   * List the names a question may name to get no: the manifest's labels and declared
   * actions, the panel's listed names, and the bare names of capabilities offered so far.
   *
   * :param visit: The visit state.
   * :return: The names.
   */
  actionNames(visit) {
    const names = [];
    for (const label of PageCheck.listOf(this.facts.labels)) {
      if (label !== null && typeof label === "object" && typeof label.name === "string") {
        names.push(label.name);
      }
    }
    for (const name of PageCheck.strings(this.facts.declaredActions)) {
      names.push(name);
    }
    for (const name of visit.listed) {
      names.push(name);
    }
    for (const tool of visit.model.offeredTools()) {
      if (tool.kind === "capability") {
        names.push(ScriptedModel.bareName(tool.tool));
      }
    }
    return names;
  }

  /**
   * Type the fake key on the key path, or only look for a key field on the no-key path.
   * The search gets what is left of the visit's find budget.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: True when saving the key reloaded the page.
   */
  async keyStep(browser, visit) {
    const started = performance.now();
    const key = await browser.driver.typeKey(visit.path === "key" ? visit.fake : null, visit.layout, visit.providerName, visit.findLeftMs);
    const found = key !== null && typeof key === "object" ? key : {};
    // Only the search uses up the budget, never the key's save and reload.
    const used = typeof found.searchMs === "number" ? found.searchMs : performance.now() - started;
    visit.findLeftMs = Math.max(0, visit.findLeftMs - used);
    visit.key = {
      fieldFound: visit.key.fieldFound || found.fieldFound === true,
      typed: visit.key.typed || found.typed === true,
    };
    this.evidence.setKey({
      fieldFound: visit.key.fieldFound,
      where: found.where === undefined ? null : found.where,
      typed: visit.key.typed,
      saved: found.saved === true,
      note: found.note === undefined ? null : found.note,
    });
    // The page reloaded after saving the key: a new top document and maybe a new list.
    if (found.reloaded === true) {
      browser.gate.setPage(browser.driver.topFrameId, browser.driver.origin);
      await this.readPanel(browser, visit);
      return true;
    }
    return false;
  }

  /**
   * End the load turn once the page has been quiet for a moment.
   *
   * :param browser: The visit's Chrome.
   */
  async endLoadTurn(browser) {
    await browser.driver.waitQuiet();
    browser.gate.endTurn();
    this.evidence.endTurn({
      endedBy: "quiet",
    });
  }

  /**
   * Find the message box or start button; a launcher that opened gets another key search.
   * With neither, a page that ran at load starts by itself; else the visit ends as a
   * sign-in wall, a bot challenge, or with a screenshot for noStart.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: True when the visit goes on.
   */
  async startStep(browser, visit) {
    const start = await this.startWithKey(browser, visit);
    if (typeof start.mode === "string") {
      return true;
    }
    visit.start.mode = null;
    this.evidence.addProxyLog(browser.proxy.takeLog());
    if (PageRules.ranRequests(visit.record).length) {
      visit.start.mode = "auto";
      this.evidence.setStart({
        mode: "auto",
      });
      return true;
    }
    if (start.signIn) {
      this.endAs(visit, "signin", start.signIn);
      return false;
    }
    if (start.challenge) {
      this.endAs(visit, "challenge", start.challenge);
      return false;
    }
    await this.shoot(browser);
    return false;
  }

  /**
   * Search for the message box or start button with what is left of the visit's find
   * budget, and record what it found, with a limit when a scan was cut short.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: findStart()'s result.
   */
  async findStart(browser, visit) {
    const started = performance.now();
    const start = await browser.driver.findStart(visit.layout, visit.findLeftMs);
    visit.findLeftMs = Math.max(0, visit.findLeftMs - (performance.now() - started));
    visit.start = Object.assign({}, start);
    this.evidence.setStart(start);
    if (start.truncated === true) {
      this.evidence.addLimit(PageRules.SCAN_LIMIT);
    }
    return start;
  }

  /**
   * Find the message box or start button. A launcher that opened gets another key search
   * when the key still needs one. When saving that key reloads the page, the search runs
   * again, since what it found was on the old page and the new one may hide its chat
   * behind the launcher again.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: findStart()'s result.
   */
  async startWithKey(browser, visit) {
    let start = await this.findStart(browser, visit);
    if (start.launcherOpened === true && PageCheck.keyStillNeeded(visit) && (await this.keyStep(browser, visit))) {
      start = await this.findStart(browser, visit);
      // A page that loads its runtime only when the launcher opens shows its list only now.
      await this.readPanel(browser, visit);
    }
    return start;
  }

  /**
   * Say whether a launcher that opened should get another key search: no key field was
   * found yet, or, on the key path, one was found but couldn't be typed in, such as one
   * the launcher's panel hid.
   *
   * :param visit: The visit state.
   * :return: True when the key search should run again.
   */
  static keyStillNeeded(visit) {
    return !visit.key.fieldFound || (visit.path === "key" && !visit.key.typed);
  }

  /**
   * End a visit with an outcome found after the load, such as a sign-in wall.
   *
   * :param visit: The visit state.
   * :param load: The outcome.
   * :param detail: Words about it.
   */
  endAs(visit, load, detail) {
    visit.load = load;
    visit.detail = String(detail);
    this.evidence.setLoad(load, visit.detail);
  }

  /**
   * Save a screenshot of a page with no message box or start button, and record it.
   *
   * :param browser: The visit's Chrome.
   */
  async shoot(browser) {
    const file = await this.screenshotFile();
    if (file === null || !(await browser.driver.screenshot(file))) {
      return;
    }
    this.evidence.setStart({
      screenshot: file,
    });
    if (!this.files.includes(file)) {
      this.files.push(file);
    }
  }

  /**
   * Choose where a screenshot goes: next to a batch row's evidence file as
   * row-NNNN.page.png, or under the system's temporary folder as <host>-<epoch ms>.png.
   *
   * :return: The path, or null when its folder can't be made.
   */
  async screenshotFile() {
    let folder = this.screenshotDir;
    let name = null;
    if (folder !== null && this.evidenceFile !== null) {
      name = `${path.basename(this.evidenceFile).replace(/\.page\.json$/, "").replace(/\.json$/, "")}.page.png`;
    }
    if (folder === null) {
      folder = path.join(os.tmpdir(), PageCheck.SCREENSHOT_FOLDER);
    }
    if (name === null) {
      name = `${PageCheck.safeHost(this.facts.pageUrl)}-${Date.now()}.png`;
    }
    try {
      await mkdir(folder, {
        recursive: true,
      });
    } catch (error) {
      return null;
    }
    return path.join(folder, name);
  }

  /**
   * Send turn A, trying the next message box when one gave no request at all.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async turnA(browser, visit) {
    if (this.visitOver(visit)) {
      return;
    }
    await this.beforeTurn(browser, visit);
    browser.gate.beginTurn("A");
    this.saySent("A");
    const ended = await this.sendTurn(browser, visit, ScriptedModel.TURN_TEXT.A, true);
    this.finishTurn(browser, ended);
    this.sayEnded("A", ended);
  }

  /**
   * Send turn B while irreversible actions are untried, at most MAX_TURN_B_SENDS times,
   * and record why it stopped.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async turnB(browser, visit) {
    const model = visit.model;
    if (!model.needsTurnB()) {
      return;
    }
    if (visit.start.mode !== "message") {
      if (model.untriedIrreversible().length) {
        visit.turnB.stoppedBy = "no-message-box";
      }
      return;
    }
    let before = model.untriedIrreversible();
    while (true) {
      if (this.visitOver(visit)) {
        visit.turnB.stoppedBy = "try-time";
        return;
      }
      await this.refreshInput(browser, visit);
      await this.beforeTurn(browser, visit);
      browser.gate.beginTurn("B");
      this.saySent("B");
      const ended = await this.sendTurn(browser, visit, ScriptedModel.TURN_TEXT.B, false);
      this.finishTurn(browser, ended);
      this.sayEnded("B", ended);
      visit.turnB.sends += 1;
      const left = model.untriedIrreversible();
      if (!left.length) {
        visit.turnB.stoppedBy = "all-tried";
        return;
      }
      if (visit.turnB.sends >= PageCheck.MAX_TURN_B_SENDS) {
        visit.turnB.stoppedBy = "max-sends";
        return;
      }
      if (this.visitOver(visit)) {
        visit.turnB.stoppedBy = "try-time";
        return;
      }
      // The script made no progress, so no hand-off reaches the actions left.
      if (PageCheck.sameList(left, before)) {
        visit.turnB.stoppedBy = "none-reachable";
        return;
      }
      before = left;
    }
  }

  /**
   * Send turn C when a partner tool was offered.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async turnC(browser, visit) {
    if (visit.start.mode !== "message" || !visit.model.needsTurnC() || this.visitOver(visit)) {
      return;
    }
    await this.refreshInput(browser, visit);
    await this.beforeTurn(browser, visit);
    browser.gate.beginTurn("C");
    this.saySent("C");
    const ended = await this.sendTurn(browser, visit, ScriptedModel.TURN_TEXT.C, false);
    this.finishTurn(browser, ended);
    this.sayEnded("C", ended);
  }

  /**
   * Print that a turn's message was sent, and what it says, in a single-site run.
   *
   * :param name: The turn: "A", "B", "C" or "real".
   */
  saySent(name) {
    const what = name === "real" ? "the real request's message" : `turn ${name}`;
    this.say(`Page check: ${what} sent: "${ScriptedModel.TURN_TEXT[name]}" Waiting for the page (up to ${PageCheck.durationWords(this.timings.turnLimitMs)}).`);
  }

  /**
   * Print how a turn ended, in a single-site run.
   *
   * :param name: The turn: "A", "B", "C" or "real".
   * :param ended: { endedBy, sendButtonUsed }.
   */
  sayEnded(name, ended) {
    const how = Object.hasOwn(PageCheck.ENDED_WORDS, ended.endedBy) ? PageCheck.ENDED_WORDS[ended.endedBy] : String(ended.endedBy);
    const what = name === "real" ? "the real request's turn" : `turn ${name}`;
    this.say(`Page check: ${what} ended: ${how}.`);
  }

  /**
   * Read the panel again and give the question policy the names known so far, before a
   * turn.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async beforeTurn(browser, visit) {
    await this.readPanel(browser, visit);
    browser.driver.setActionNames(this.actionNames(visit));
  }

  /**
   * End a turn in the gate and the evidence.
   *
   * :param browser: The visit's Chrome.
   * :param ended: { endedBy, sendButtonUsed }.
   */
  finishTurn(browser, ended) {
    browser.gate.endTurn();
    this.evidence.endTurn({
      endedBy: ended.endedBy,
      sendButtonUsed: ended.sendButtonUsed,
    });
  }

  /**
   * Reload the page once per visit when the message box can't take a message, before
   * turns B and C.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async refreshInput(browser, visit) {
    if (visit.reloaded || (await browser.driver.inputUsable())) {
      return;
    }
    visit.reloaded = true;
    await browser.driver.reload();
    browser.gate.setPage(browser.driver.topFrameId, browser.driver.origin);
    await this.readPanel(browser, visit);
    // Finds the box again on the new document.
    await browser.driver.inputUsable();
  }

  /**
   * Send one turn's message and wait for the turn to end: the first model request within
   * FIRST_REQUEST_MS (the clock stopped while a question is open or MCP discovery is out,
   * for up to PAUSE_LIMIT_MS), then SEND_BUTTON_EXTRA_MS more, with the send button
   * pressed first while the box still holds the message, else no-request; not-sent when no
   * box took the message, or the start button couldn't be pressed.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :param text: The message.
   * :param nextBoxes: True to try the next message box when one gave no request at all.
   * :return: { endedBy, sendButtonUsed }.
   */
  async sendTurn(browser, visit, text, nextBoxes) {
    const ended = {
      endedBy: "no-request",
      sendButtonUsed: false,
    };
    // Earlier turns' markers stay on the page, so only one more copy ends this turn.
    visit.markerAtSend = PageCheck.markerCounts(await browser.driver.markerVisible(visit.marker));
    let anySent = false;
    while (true) {
      const sentAt = this.evidence.now();
      const sent = await browser.driver.send(text);
      const delivered = sent !== null && typeof sent === "object" && sent.sent === true;
      // Until one box takes the message, the turn says it never went out.
      anySent = anySent || delivered;
      ended.endedBy = anySent ? "no-request" : PageRules.NOT_SENT;
      // The time questions and MCP discovery stopped the clock for this message.
      const pause = {
        usedMs: 0,
      };
      let got = delivered && (await this.firstRequest(browser, visit, sentAt, this.timings.firstRequestMs, pause));
      if (!got && delivered && !this.visitOver(visit)) {
        // Every message, a start-button press too, gets the extra time; the send button is
        // pressed only while the box still holds the message, as a page that empties it
        // has taken the message already.
        if (sent.how !== "start" && (await browser.driver.inputHolds(text)) && (await browser.driver.pressSend())) {
          ended.sendButtonUsed = true;
        }
        got = await this.firstRequest(browser, visit, sentAt, this.timings.sendButtonExtraMs, pause);
      }
      if (got) {
        ended.endedBy = await this.waitTurn(browser, visit, sentAt);
        return ended;
      }
      const activity = browser.gate.lastActivityAt();
      if (!nextBoxes || this.visitOver(visit) || (activity > 0 && activity >= sentAt) || !browser.driver.nextBox()) {
        return ended;
      }
    }
  }

  /**
   * Wait for the first model request since a send. The clock stops while a question is
   * open or an MCP discovery request is out, until the message's pause reaches
   * PAUSE_LIMIT_MS; then that time counts too, so a page that keeps a question open can't
   * hold the check.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :param sentAt: When the message was sent, on the visit's clock.
   * :param waitMs: How long the clock may run.
   * :param pause: { usedMs }, the message's paused time so far, shared by its two waits.
   * :return: True when a model request came.
   */
  async firstRequest(browser, visit, sentAt, waitMs, pause) {
    let counted = 0;
    let last = performance.now();
    while (true) {
      if (browser.gate.modelRequestsSince(sentAt) > 0) {
        return true;
      }
      if (this.visitOver(visit)) {
        return false;
      }
      const now = performance.now();
      const step = now - last;
      if (browser.driver.openQuestions() === 0 && !browser.gate.mcpDiscoveryActive()) {
        counted += step;
      } else if (pause.usedMs < this.timings.pauseLimitMs) {
        pause.usedMs += step;
      } else {
        counted += step;
      }
      last = now;
      if (counted >= waitMs) {
        return false;
      }
      await timers.setTimeout(this.timings.pollMs);
    }
  }

  /**
   * Wait for a turn to end: one more copy of the marker shows than at the turn's
   * send, the reference panel's turn ends, the page is quiet with no question or call
   * open, or the turn's limit. In the real visit the turn is never quiet while the real
   * request is out, and ends soon after it is judged.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :param sentAt: When the turn's message was sent, on the visit's clock.
   * :return: How it ended: "marker", "turn-state", "quiet" or "limit".
   */
  async waitTurn(browser, visit, sentAt) {
    let activeSeen = false;
    let judgedAt = null;
    while (true) {
      const marker = PageCheck.markerCounts(await browser.driver.markerVisible(visit.marker));
      const where = PageCheck.markerRose(visit.markerAtSend, marker);
      if (where !== null) {
        this.evidence.markMarker(where);
        return "marker";
      }
      if (visit.layout === "reference") {
        const active = await browser.driver.turnActive();
        if (active === "true") {
          activeSeen = true;
        } else if (active === "false" && activeSeen) {
          await timers.setTimeout(PageCheck.TURN_STATE_EXTRA_MS);
          return "turn-state";
        }
      }
      const now = this.evidence.now();
      let inFlight = false;
      if (visit.mode === "real") {
        const judged = this.exchange.outcome() !== null;
        inFlight = this.exchange.realMade() && !judged;
        if (judged && judgedAt === null) {
          judgedAt = now;
        }
        if (judgedAt !== null && now - judgedAt >= PageCheck.REAL_SETTLE_MS) {
          return "quiet";
        }
      }
      const quietFor = now - Math.max(sentAt, browser.gate.lastActivityAt());
      if (!inFlight && quietFor >= this.timings.turnQuietMs && browser.driver.openQuestions() === 0 && !this.windowHolds(browser)) {
        return "quiet";
      }
      if (now - sentAt >= this.timings.turnLimitMs || this.visitOver(visit)) {
        return "limit";
      }
      await timers.setTimeout(this.timings.pollMs);
    }
  }

  /**
   * Say whether an open call window keeps the turn from ending quietly. The result of a
   * call the script made in the agent's last step never goes back to the model, so its
   * window does not.
   *
   * :param browser: The visit's Chrome.
   * :return: True when the turn waits for the window.
   */
  windowHolds(browser) {
    if (!browser.gate.windowOpen()) {
      return false;
    }
    const call = this.evidence.callOf(null);
    return call === null || call.lastStep !== true;
  }

  /**
   * Say whether a visit must stop: its page crashed, Chrome exited, or its time is up. The
   * first time the time is up, the evidence gets the limit.
   *
   * :param visit: The visit state.
   * :return: True when the visit must stop.
   */
  visitOver(visit) {
    if (visit.crashed || visit.browser.exited) {
      return true;
    }
    if (performance.now() < visit.deadline) {
      return false;
    }
    if (!visit.timedOut) {
      visit.timedOut = true;
      this.evidence.addLimit(visit.limitWords);
    }
    return true;
  }

  /**
   * Read the driver's marker count.
   *
   * :param seen: What driver.markerVisible() gave: { where, count, top }, or null.
   * :return: { count, top }: the copies in every document and in the top page, 0 when
   *   none shows.
   */
  static markerCounts(seen) {
    if (seen === null || typeof seen !== "object") {
      return {
        count: 0,
        top: 0,
      };
    }
    const count = Number.isInteger(seen.count) && seen.count > 0 ? seen.count : 0;
    const top = Number.isInteger(seen.top) && seen.top > 0 ? Math.min(seen.top, count) : 0;
    return {
      count: count,
      top: top,
    };
  }

  /**
   * Say whether a turn's marker showed: more copies than at the turn's send, since the
   * marker is the same for every turn of a visit and earlier copies stay on the page.
   *
   * :param atSend: { count, top } when the turn's message was sent.
   * :param now: { count, top } now.
   * :return: "top" when the top page has more copies, "frame" when only frames do, or
   *   null when the count did not rise.
   */
  static markerRose(atSend, now) {
    if (now.count <= atSend.count) {
      return null;
    }
    return now.top > atSend.top ? "top" : "frame";
  }

  /**
   * End a visit: record the irreversible set and turn B, stop the question loop, take the
   * proxy log, end the visit in the gate and the browser, and read the problems the gate
   * and the listener met.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :param failure: The error that ended the visit's steps, or null.
   * :raises Error: When the check itself broke (ERROR).
   */
  async closeVisit(browser, visit, failure) {
    let bug = null;
    let broken = null;
    let detail = null;
    if (failure !== null) {
      broken = PageCheck.brokenBy(failure);
      if (broken !== null) {
        detail = this.errorText(failure);
      } else if (!(visit.crashed && typeof failure === "object" && failure.code === "protocol")) {
        // A command whose page crashed or closed under it fails with "protocol": that is
        // the crash, noted below, not a bug in the check.
        bug = failure;
      }
    }
    this.evidence.setIrreversible(visit.model.irreversibleSet());
    this.evidence.setTurnB(visit.turnB);
    browser.driver.stopQuestions();
    this.evidence.addProxyLog(browser.proxy.takeLog());
    await browser.gate.endVisit();
    try {
      await browser.driver.closeVisit();
    } catch (error) {
      if (failure === null) {
        broken = PageCheck.brokenBy(error);
        if (broken === null) {
          bug = error;
        } else {
          detail = this.errorText(error);
        }
      }
    }
    for (const problem of this.problemsOf(browser)) {
      if (problem.kind === "bug" && bug === null) {
        bug = new Error(`${problem.method}: ${problem.message}`);
      } else if (problem.kind === "timeout" && broken === null && bug === null) {
        broken = "hung";
        detail = `${problem.method}: ${problem.message}`;
      }
    }
    if (broken === null && visit.crashed) {
      broken = "crashed";
      detail = visit.crashWords;
    }
    if (broken !== null) {
      visit.load = broken;
      visit.detail = detail;
      this.evidence.setLoad(broken, detail);
    } else if (visit.mode === "scripted" && visit.load === "ok") {
      this.routerNotServed(visit);
    }
    this.evidence.endVisit();
    if (this.visit === visit) {
      this.visit = null;
    }
    if (bug !== null) {
      throw bug;
    }
  }

  /**
   * Mark a scripted visit down when nothing ran and a request carrying an agent or the
   * turn's text failed behind a preflight that got no answer (its router not served).
   * A preflight the proxy refused as an address on the visitor's computer or network is
   * left for page.runs to fail.
   *
   * :param visit: The visit state.
   */
  routerNotServed(visit) {
    if (visit.record === null || PageRules.ranRequests(visit.record).length) {
      return;
    }
    const failure = PageRules.preflightFailureOf(visit.record, true);
    if (failure !== null && PageRules.preflightRefusal(failure, visit.record) === null) {
      this.endAs(visit, "down", `the model router ${String(failure.origin)} did not answer`);
    }
  }

  /**
   * Take the problems met while handling events: the gate's, then the listener's.
   *
   * :param browser: The visit's Chrome.
   * :return: [{ kind: "timeout"|"bug", method, message }].
   */
  problemsOf(browser) {
    const problems = [];
    for (const problem of PageCheck.listOf(browser.gate.takeErrors())) {
      problems.push(problem);
    }
    for (const problem of this.listenerErrors) {
      problems.push(problem);
    }
    this.listenerErrors = [];
    return problems;
  }

  /**
   * Make the real visits, when page.runs passed or can't be played and the run is
   * not scripted-only. A site-paid router that refused or was down on a page that takes a
   * key gets the key path instead.
   */
  async realStage() {
    if (this.scriptedOnly || !this.playable()) {
      return;
    }
    if (this.exchange.attempts >= RealExchange.MAX_REAL_PER_SITE) {
      // An earlier page check in the same judging run used the site's runner-key
      // requests, so a real visit could only end with no real request.
      const used = RealExchange.emptyOutcome(this.exchange.attempts, this.exchange.otherAttempts);
      used.fault = PageCheck.REQUEST_LIMIT;
      this.evidence.setReal(used);
      this.realResult = used;
      return;
    }
    let outcome = await this.realVisits(this.working.path, this.working.provider);
    if (outcome !== null && PageCheck.FALLBACK_FAULTS.includes(outcome.fault) && this.working.path === "no-key" && this.takesKey()) {
      this.working.path = "key";
      this.working.provider = this.defaultProvider();
      this.working.siteFallback = true;
      this.savePath();
      outcome = await this.realVisits(this.working.path, this.working.provider);
    }
    this.realResult = outcome;
  }

  /**
   * Say whether the tries' combined page.runs lets the real visit run: pass or unplayable.
   *
   * :return: True when it does.
   */
  playable() {
    const status = PageRules.combine(this.scores)["page.runs"].status;
    return status === "pass" || status === "unplayable";
  }

  /**
   * Say whether any scripted visit found a key field.
   *
   * :return: True when the page takes a key.
   */
  takesKey() {
    for (const tryEvidence of this.evidence.tries()) {
      for (const visit of PageCheck.listOf(tryEvidence.visits)) {
        if (visit.key !== null && typeof visit.key === "object" && visit.key.fieldFound === true) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Make one stage of real visits: the first and, after provider trouble, no model
   * request, or a broken Chrome, up to two retries after the retry delays. The visit runs
   * even with no key set: the exchange then skips only a request to a known provider, and
   * a request to any other server still goes out with the fake key.
   *
   * :param pathNow: "key" or "no-key".
   * :param provider: The working provider id, or null.
   * :return: The last visit's RealOutcome, or null.
   */
  async realVisits(pathNow, provider) {
    let outcome = null;
    for (let index = 0; index < PageCheck.REAL_VISITS_PER_STAGE; index += 1) {
      if (index > 0) {
        const delays = this.timings.realRetryDelaysMs;
        const delay = delays[Math.min(index - 1, delays.length - 1)];
        this.say(`Page check: waiting ${Math.round(delay / 1000)} seconds before the real request again.`);
        await timers.setTimeout(delay);
      }
      this.say(`Page check: the real request, visit ${index + 1} of up to ${PageCheck.REAL_VISITS_PER_STAGE}.${this.realKeyWords(pathNow, provider)}`);
      const done = await this.realVisit(pathNow, provider, this.working.pageUrl);
      outcome = done.outcome;
      this.say(PageCheck.realLine(outcome));
      if (!done.broken && (outcome === null || !PageCheck.RETRY_FAULTS.includes(outcome.fault))) {
        break;
      }
    }
    return outcome;
  }

  /**
   * Say which key a real visit uses, for its progress line.
   *
   * :param pathNow: "key" or "no-key".
   * :param provider: The working provider id, or null.
   * :return: Words to add after the line, or "" on the no-key path.
   */
  realKeyWords(pathNow, provider) {
    const entry = pathNow === "key" && typeof provider === "string" ? this.keys.provider(provider) : null;
    if (entry === null) {
      return "";
    }
    if (!this.keys.has(provider)) {
      return ` A stand-in key goes into the page. ${entry.variable} is not set, so a request to ${entry.name} will be skipped.`;
    }
    return ` A stand-in key goes into the page; your ${entry.name} key goes only on the page's request to ${entry.name}.`;
  }

  /**
   * Describe the outcome of a real visit for a single site's progress lines: where the
   * request went and what came back, with the start of a real model's reply, or that it
   * was skipped because no key is set for its provider.
   *
   * :param outcome: The visit's RealOutcome, or null.
   * :return: The line.
   */
  static realLine(outcome) {
    if (outcome === null || outcome === undefined) {
      return "Page check:   no real request was sent in this visit.";
    }
    const model = typeof outcome.model === "string" && outcome.model !== "" ? `, model ${outcome.model}` : "";
    if (outcome.made !== true && outcome.skipped === "no-key-set") {
      const host = typeof outcome.host === "string" && outcome.host !== "" ? outcome.host : "its provider";
      return `Page check:   the page sent its request to ${host}${model}; the check skipped it, since ${outcome.skipDetail || "no key is set for it."}`;
    }
    if (outcome.made !== true) {
      return "Page check:   no real request was sent in this visit.";
    }
    const where = `Page check:   sent to ${outcome.host}${model}`;
    if (!Number.isInteger(outcome.status)) {
      return `${where}; no answer came (${outcome.errorMessage || "no detail"}).`;
    }
    if (typeof outcome.replyText === "string" && outcome.replyText !== "") {
      const text = PageCheck.cut(outcome.replyText.replace(/\s+/g, " ").trim(), PageCheck.QUOTE_LIMIT);
      return `${where}; it answered ${outcome.status} with a model reply: "${text}"`;
    }
    if (outcome.reply === true && typeof outcome.replyModel === "string" && outcome.replyModel !== "") {
      return `${where}; it answered ${outcome.status} with a reply from the model ${outcome.replyModel}.`;
    }
    const detail = outcome.errorMessage ? ` (${PageCheck.cut(outcome.errorMessage, PageCheck.QUOTE_LIMIT)})` : "";
    return `${where}; it answered ${outcome.status}${outcome.reply === true ? " with a model reply" : ""}${detail}.`;
  }

  /**
   * Make one real visit in its own fresh Chrome, within REAL_VISIT_LIMIT_MS: the gate in
   * real mode with the working path, the key typed on the key path, and the real message
   * sent (or, for a page that starts by itself, the real request armed at load).
   *
   * :param pathNow: "key" or "no-key".
   * :param provider: The working provider id, or null.
   * :param pageUrl: The page to open.
   * :return: { outcome, broken }: the visit's RealOutcome, and whether Chrome broke.
   * :raises Error: When Chrome won't start or the check itself broke (ERROR).
   */
  async realVisit(pathNow, provider, pageUrl) {
    const browser = await this.startBrowser();
    const visit = this.newVisit(browser, "real", provider, pageUrl, pathNow, performance.now() + this.timings.realVisitLimitMs);
    let failure = null;
    try {
      this.evidence.beginVisit({
        mode: "real",
        pageUrl: pageUrl,
        key: {
          planned: pathNow,
          provider: visit.provider,
        },
        model: visit.model,
      });
      visit.record = this.evidence.visit;
      this.evidence.addFakeKey(visit.fake);
      const plan = {
        path: pathNow,
        provider: visit.provider,
      };
      this.exchange.beginVisit(plan, this.facts, visit.fake);
      browser.gate.beginVisit(this.gateState("real", visit.fake, plan), visit.model);
      if (this.autoStart && pathNow === "no-key") {
        // A page that starts by itself sends the real request at load.
        this.beginReal(browser, visit);
      } else {
        browser.gate.beginTurn("load");
      }
      await this.realSteps(browser, visit);
    } catch (error) {
      failure = error;
    }
    try {
      await this.closeVisit(browser, visit, failure);
    } finally {
      await this.closeBrowser(browser);
    }
    const outcome = this.exchange.outcome();
    this.evidence.setReal(outcome);
    return {
      outcome: outcome,
      broken: PageCheck.BROKEN.includes(visit.load),
    };
  }

  /**
   * Run the steps of a real visit after it began.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  async realSteps(browser, visit) {
    await this.prepareBrowser(browser);
    if (!(await this.openPage(browser, visit)) || this.visitOver(visit)) {
      return;
    }
    await this.prepareTurns(browser, visit);
    if (this.visitOver(visit)) {
      return;
    }
    if (this.autoStart && !visit.realBegun) {
      // The request after the key's reload is the real one, so the load turn ends here.
      browser.gate.endTurn();
      this.evidence.endTurn({
        endedBy: "quiet",
      });
      this.beginReal(browser, visit);
    }
    await this.keyStep(browser, visit);
    if (visit.realBegun) {
      const endedBy = await this.waitTurn(browser, visit, visit.realAt);
      this.finishTurn(browser, {
        endedBy: endedBy,
        sendButtonUsed: false,
      });
      return;
    }
    if (this.visitOver(visit)) {
      return;
    }
    await this.endLoadTurn(browser);
    if (this.visitOver(visit) || !(await this.realStart(browser, visit))) {
      return;
    }
    await this.beforeTurn(browser, visit);
    this.beginReal(browser, visit);
    this.saySent("real");
    const ended = await this.sendTurn(browser, visit, ScriptedModel.TURN_TEXT.real, false);
    this.finishTurn(browser, ended);
    this.sayEnded("real", ended);
  }

  /**
   * Begin the real turn, which arms the real request in the gate.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   */
  beginReal(browser, visit) {
    browser.gate.beginTurn("real");
    visit.realBegun = true;
    visit.realAt = this.evidence.now();
  }

  /**
   * Find the message box or start button in the real visit, with another key search when
   * a launcher opened.
   *
   * :param browser: The visit's Chrome.
   * :param visit: The visit state.
   * :return: True when there is a way to send the real message.
   */
  async realStart(browser, visit) {
    const start = await this.startWithKey(browser, visit);
    return typeof start.mode === "string";
  }

  /**
   * Start a Chrome behind a new guard proxy. A Chrome that fails to start is started once
   * more, with a new proxy.
   *
   * :return: The browser: { proxy, session, cdp, product, driver, gate, exited }.
   * :raises Error: The second start failure (ERROR), or any other error.
   */
  async startBrowser() {
    let failure = null;
    for (let attempt = 0; attempt <= PageCheck.CHROME_RESTARTS; attempt += 1) {
      const proxy = this.makeProxy();
      const port = await proxy.start();
      const session = this.makeSession(port);
      let started = null;
      try {
        started = await session.start();
      } catch (error) {
        await PageCheck.stopQuietly(session, proxy);
        if (error === null || typeof error !== "object" || error.code !== "chrome-start") {
          throw error;
        }
        failure = error;
        continue;
      }
      return this.newBrowser(proxy, session, started);
    }
    throw failure;
  }

  /**
   * Make a started Chrome's driver and gate, and watch for Chrome exiting.
   *
   * :param proxy: The guard proxy.
   * :param session: The started session.
   * :param started: What start() gave: { product, userAgent }.
   * :return: The browser.
   */
  newBrowser(proxy, session, started) {
    const product = started !== null && typeof started === "object" && typeof started.product === "string" ? started.product : String(session.product || "");
    const browser = {
      proxy: proxy,
      session: session,
      cdp: session.cdp,
      product: product,
      driver: null,
      gate: null,
      exited: false,
    };
    this.browser = browser;
    this.product = product;
    browser.driver = this.makeDriver(browser.cdp);
    browser.gate = this.makeGate(browser);
    session.onExit(this.chromeExited.bind(this, browser));
    return browser;
  }

  /**
   * Note that a Chrome exited on its own, so the visit's waits stop.
   *
   * :param browser: The browser.
   * :param code: The exit code.
   * :param signal: The signal, or null.
   */
  chromeExited(browser, code, signal) {
    browser.exited = true;
  }

  /**
   * Prepare a Chrome once: auto-attach its pages and pause every request.
   *
   * :param browser: The browser.
   */
  async prepareBrowser(browser) {
    await browser.driver.prepareBrowser();
    await browser.gate.attach();
    // Chrome's own traffic before the first visit is not the page's.
    browser.proxy.takeLog();
  }

  /**
   * Stop a Chrome and its proxy.
   *
   * :param browser: The browser.
   */
  async closeBrowser(browser) {
    if (this.browser === browser) {
      this.browser = null;
    }
    await PageCheck.stopQuietly(browser.session, browser.proxy);
  }

  /**
   * Stop a session and a proxy, ignoring their errors.
   *
   * :param session: The ChromeSession.
   * :param proxy: The GuardProxy.
   */
  static async stopQuietly(session, proxy) {
    try {
      await session.stop();
    } catch (error) {
      // ChromeSession.stop() never throws; a stand-in might, and the run must go on.
    }
    try {
      await proxy.stop();
    } catch (error) {
      // A proxy that is already closed is fine.
    }
  }

  /**
   * Make a guard proxy for one Chrome.
   *
   * :return: The GuardProxy (or the test's stand-in).
   */
  makeProxy() {
    const options = {
      localOrigins: this.localOrigins.slice(),
      runnerBlocks: this.runnerBlocks,
    };
    if (typeof this.timings.holdMs === "number") {
      options.holdMs = this.timings.holdMs;
    }
    Object.assign(options, this.proxyOverrides);
    return typeof this.parts.proxy === "function" ? this.parts.proxy(options) : new GuardProxy(options);
  }

  /**
   * Make a Chrome session that sends everything through the proxy.
   *
   * :param port: The proxy's port.
   * :return: The ChromeSession (or the test's stand-in).
   */
  makeSession(port) {
    const options = {
      proxyPort: port,
      showBrowser: this.showBrowser,
    };
    return typeof this.parts.session === "function" ? this.parts.session(this.binaryPath, options) : new ChromeSession(this.binaryPath, options);
  }

  /**
   * Make the page driver of one Chrome, with this check as its listener.
   *
   * :param cdp: The Chrome's DevTools pipe.
   * :return: The PageDriver (or the test's stand-in).
   */
  makeDriver(cdp) {
    return typeof this.parts.driver === "function" ? this.parts.driver(cdp, this, this.driverTimings) : new PageDriver(cdp, this, this.driverTimings);
  }

  /**
   * Make the request gate of one Chrome.
   *
   * :param browser: The browser, with its cdp and proxy.
   * :return: The RequestGate (or the test's stand-in).
   */
  makeGate(browser) {
    const deps = {
      cdp: browser.cdp,
      proxy: browser.proxy,
      match: this.match,
      keys: this.keys,
      exchange: this.exchange,
      evidence: this.evidence,
      now: this.evidence.now.bind(this.evidence),
      // A batch prints nothing, so its gates get no progress hook.
      say: this.print !== null && !this.batch ? this.say.bind(this) : null,
    };
    return typeof this.parts.gate === "function" ? this.parts.gate(deps) : new RequestGate(deps);
  }

  /**
   * Make the site's real exchange.
   *
   * :return: The RealExchange (or the test's stand-in).
   */
  makeExchange() {
    if (typeof this.parts.exchange === "function") {
      return this.parts.exchange(this.keys);
    }
    const options = {};
    if (typeof this.timings.answerLimitMs === "number") {
      options.answerLimitMs = this.timings.answerLimitMs;
    }
    if (typeof this.timings.lockWaitMs === "number") {
      options.lockWaitMs = this.timings.lockWaitMs;
    }
    return new RealExchange(this.keys, options);
  }

  /**
   * Build a visit's GateState.
   *
   * :param mode: "scripted" or "real".
   * :param fake: The visit's fake key, or null.
   * :param realPlan: { path, provider } for the real visit, else null.
   * :return: The GateState.
   */
  gateState(mode, fake, realPlan) {
    const router = this.facts.router !== null && typeof this.facts.router === "object" ? this.facts.router : {};
    const routerUrls = PageCheck.strings([router.baseUrlAbsolute, router.byokRouterAbsolute]);
    const routerOrigins = [];
    for (const url of routerUrls) {
      const origin = PageCheck.originOf(url);
      if (origin !== null && !routerOrigins.includes(origin)) {
        routerOrigins.push(origin);
      }
    }
    const mcpUrls = [];
    for (const server of PageCheck.listOf(this.facts.mcpUrls)) {
      if (server !== null && typeof server === "object" && typeof server.url === "string") {
        mcpUrls.push(server.url);
      }
    }
    const models = PageCheck.strings(this.facts.modelNames);
    for (const model of this.keys.panelModels()) {
      if (!models.includes(model)) {
        models.push(model);
      }
    }
    return {
      mode: mode,
      pageOrigin: null,
      siteOrigin: this.facts.siteOrigin,
      localOrigins: this.localOrigins.slice(),
      runnerBlocks: this.runnerBlocks,
      fakeKey: fake,
      partnerOrigins: PageCheck.strings(this.facts.partnerOrigins),
      mcpUrls: mcpUrls,
      manifestRouterOrigins: routerOrigins,
      manifestRouterUrls: routerUrls,
      models: models,
      realPlan: realPlan,
    };
  }

  /**
   * Work out the local origins the gates allow: the site's own origin with --local-site
   * for a site on this computer, plus the tests' servers. A batch never has the first.
   *
   * :return: The exact origins.
   */
  localOriginsFor() {
    const origins = [];
    const facts = this.facts;
    if (this.localSite && !this.batch && facts !== null && facts.siteOnLoopback === true && typeof facts.siteOrigin === "string") {
      origins.push(facts.siteOrigin);
    }
    for (const origin of this.extraLocalOrigins) {
      if (!origins.includes(origin)) {
        origins.push(origin);
      }
    }
    return origins;
  }

  /**
   * Build the final result from the evidence, and save the evidence file in a batch.
   *
   * :return: The PageResult.
   */
  async finish() {
    const file = this.evidence.toJson(null);
    const verdict = PageRules.evaluate(file);
    file.verdict = verdict;
    if (this.evidenceFile !== null) {
      await this.evidence.save(this.evidenceFile, verdict);
      if (!this.files.includes(this.evidenceFile)) {
        this.files.push(this.evidenceFile);
      }
    }
    return this.result(verdict, file, null);
  }

  /**
   * Build the result of a check that broke (ERROR): what the finished tries showed,
   * with the error and how many tries finished. The evidence is still saved in a batch,
   * so --finalize can use it.
   *
   * :param error: The error.
   * :return: The PageResult.
   */
  async stopped(error) {
    if (this.browser !== null) {
      await this.closeBrowser(this.browser);
    }
    const message = this.errorText(error);
    if (this.evidence === null) {
      return this.result(null, null, {
        message: message,
        finishedTries: 0,
      });
    }
    let file = null;
    let verdict = null;
    try {
      file = this.evidence.toJson(null);
      verdict = PageRules.evaluate(file);
      file.verdict = verdict;
      if (this.evidenceFile !== null) {
        await this.evidence.save(this.evidenceFile, verdict);
        if (!this.files.includes(this.evidenceFile)) {
          this.files.push(this.evidenceFile);
        }
      }
    } catch (saveError) {
      // The error result still goes out with what could be kept.
    }
    return this.result(verdict, file, {
      message: message,
      finishedTries: PageCheck.finishedTries(file),
    });
  }

  /**
   * Put a PageResult together.
   *
   * :param verdict: The PageVerdict, or null.
   * :param file: The EvidenceFile, or null.
   * :param error: { message, finishedTries }, or null.
   * :return: The PageResult, with files listing what the check wrote.
   */
  result(verdict, file, error) {
    const fault = this.realResult !== null && typeof this.realResult === "object" ? this.realResult.fault : null;
    const working = this.working !== null ? this.working : {
      pageUrl: this.facts.pageUrl,
    };
    return {
      ran: true,
      notRun: null,
      notRunDetail: null,
      verdict: verdict,
      evidence: file,
      page: {
        url: working.pageUrl,
        chrome: this.product !== "" ? this.product : (file !== null ? file.chrome : ""),
        driver: file !== null ? file.driver : null,
      },
      stop: error === null ? this.stopFor(fault) : null,
      error: error,
      pending: {
        lastTry: error === null && this.batch && !this.isLastTry && fault === "provider-trouble",
        downRecheck: error === null && verdict !== null && verdict.down !== null,
      },
      files: this.files.slice(),
    };
  }

  /**
   * Give a batch's stop for a key out of credit or refused by its provider.
   *
   * :param fault: The last real request's fault, or null.
   * :return: { reason, provider (the provider id, which the batch names), variable }, or
   *   null when the batch goes on.
   */
  stopFor(fault) {
    if (!this.batch || typeof fault !== "string" || !Object.hasOwn(PageCheck.STOP_FAULTS, fault)) {
      return null;
    }
    const id = this.realResult.provider;
    const entry = typeof id === "string" ? this.keys.provider(id) : null;
    return {
      reason: PageCheck.STOP_FAULTS[fault],
      provider: String(id),
      variable: entry !== null ? entry.variable : null,
    };
  }

  /**
   * Count the tries that finished, whose results --finalize keeps.
   *
   * :param file: The EvidenceFile, or null.
   * :return: The count.
   */
  static finishedTries(file) {
    if (file === null) {
      return 0;
    }
    let count = 0;
    for (const entry of PageRules.finalTries(PageCheck.listOf(file.tries))) {
      if (entry.outcome !== "error") {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Say whether the page starts by itself: the decisive visit of the latest try had no
   * message box or start button but ran at load.
   *
   * :param tries: The TryEvidence list.
   * :return: True for such a page.
   */
  static startsByItself(tries) {
    const finals = PageRules.finalTries(tries);
    for (let index = finals.length - 1; index >= 0; index -= 1) {
      const visit = PageRules.decisiveVisit(PageRules.scriptedVisits(finals[index]));
      if (visit !== null) {
        return visit.start !== null && typeof visit.start === "object" && visit.start.mode === "auto";
      }
    }
    return false;
  }

  /**
   * Turn an error into words for a result or the evidence: the runner's keys masked,
   * other keys masked, control characters escaped, and cut.
   *
   * :param error: The error, or anything thrown.
   * :return: The words.
   */
  errorText(error) {
    const text = error !== null && typeof error === "object" && typeof error.message === "string" ? error.message : String(error);
    return Report.shown(this.keys.mask(text)).slice(0, PageCheck.MAX_ERROR);
  }

  /**
   * Print a progress line in a single-site run.
   *
   * :param text: The line.
   */
  say(text) {
    if (this.print !== null && !this.batch) {
      this.print(Report.shown(text));
    }
  }

  /**
   * Tell a broken Chrome from a bug: a DevTools command with no answer in time, or a pipe
   * that closed because Chrome went away, means the page stopped answering.
   *
   * :param error: The error.
   * :return: "hung" for those, or null for any other error.
   */
  static brokenBy(error) {
    if (error !== null && typeof error === "object" && (error.code === "timeout" || error.code === "closed")) {
      return "hung";
    }
    return null;
  }

  /**
   * Make a try's ending.
   *
   * :param outcome: The try's outcome.
   * :param detail: Words about it, or null.
   * :return: { outcome, detail }.
   */
  static ending(outcome, detail) {
    return {
      outcome: outcome,
      detail: detail,
    };
  }

  /**
   * Make a load's judgement.
   *
   * :param load: The load's outcome.
   * :param detail: Words about it, or null.
   * :return: { load, detail }.
   */
  static loadWords(load, detail) {
    return {
      load: load,
      detail: detail,
    };
  }

  /**
   * Read the timings: tests may shorten any limit, and unset keys keep the constants.
   *
   * :param given: The timings option.
   * :return: { tryLimitMs, scriptedLimitMs, realVisitLimitMs, findLimitMs, pauseLimitMs, turnQuietMs,
   *   turnLimitMs, firstRequestMs, sendButtonExtraMs, realRetryDelaysMs, answerLimitMs,
   *   lockWaitMs, holdMs, pollMs }; answerLimitMs, lockWaitMs and holdMs are null when
   *   unset, so their owners keep their own constants.
   */
  static timingsOf(given) {
    return {
      tryLimitMs: PageCheck.limitOf(given.tryLimitMs, PageCheck.TRY_LIMIT_MS),
      scriptedLimitMs: PageCheck.limitOf(given.scriptedLimitMs, PageCheck.SCRIPTED_LIMIT_MS),
      realVisitLimitMs: PageCheck.limitOf(given.realVisitLimitMs, PageCheck.REAL_VISIT_LIMIT_MS),
      findLimitMs: PageCheck.limitOf(given.findLimitMs, PageDriver.FIND_LIMIT_MS),
      pauseLimitMs: PageCheck.limitOf(given.pauseLimitMs, PageCheck.PAUSE_LIMIT_MS),
      turnQuietMs: PageCheck.limitOf(given.turnQuietMs, PageDriver.TURN_QUIET_MS),
      turnLimitMs: PageCheck.limitOf(given.turnLimitMs, PageDriver.TURN_LIMIT_MS),
      firstRequestMs: PageCheck.limitOf(given.firstRequestMs, PageDriver.FIRST_REQUEST_MS),
      sendButtonExtraMs: PageCheck.limitOf(given.sendButtonExtraMs, PageDriver.SEND_BUTTON_EXTRA_MS),
      realRetryDelaysMs: PageCheck.delaysOf(given.realRetryDelaysMs),
      answerLimitMs: typeof given.answerLimitMs === "number" ? given.answerLimitMs : null,
      lockWaitMs: typeof given.lockWaitMs === "number" ? given.lockWaitMs : null,
      holdMs: typeof given.holdMs === "number" ? given.holdMs : null,
      pollMs: Math.max(1, PageCheck.limitOf(given.pollMs, PageDriver.POLL_MS)),
    };
  }

  /**
   * Read one time limit.
   *
   * :param value: The test's value, or undefined.
   * :param fallback: The constant.
   * :return: The limit in milliseconds.
   */
  static limitOf(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  /**
   * Read the real request's retry delays.
   *
   * :param value: The test's list, or undefined.
   * :return: The delays in milliseconds: the test's when it is a list of numbers, else
   *   RealExchange.RETRY_DELAYS_MS.
   */
  static delaysOf(value) {
    if (!Array.isArray(value) || !value.length) {
      return RealExchange.RETRY_DELAYS_MS.slice();
    }
    const delays = [];
    for (const delay of value) {
      delays.push(PageCheck.limitOf(delay, 0));
    }
    return delays;
  }

  /**
   * Give the runner's own address blocks: from the test's interfaces, or from this
   * computer's, worked out once per process.
   *
   * :param interfaces: An os.networkInterfaces()-shaped object, or null.
   * :return: The blocks from AddressRules.runnerBlocks().
   */
  static runnerBlocksFor(interfaces) {
    if (interfaces !== null && typeof interfaces === "object") {
      return AddressRules.runnerBlocks(interfaces);
    }
    if (PageCheck.RUNNER_BLOCKS === null) {
      PageCheck.RUNNER_BLOCKS = AddressRules.runnerBlocks(os.networkInterfaces());
    }
    return PageCheck.RUNNER_BLOCKS;
  }

  /**
   * Delete Chrome profiles that killed runs left behind, once per process.
   */
  static cleanProfilesOnce() {
    if (PageCheck.PROFILES_CLEANED) {
      return;
    }
    PageCheck.PROFILES_CLEANED = true;
    ChromeSession.deleteStaleProfiles();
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
   * Say a time limit in words, such as "12 minutes".
   *
   * :param ms: The limit in milliseconds.
   * :return: The words.
   */
  static durationWords(ms) {
    if (ms >= 60000 && ms % 60000 === 0) {
      return `${ms / 60000} minutes`;
    }
    if (ms >= 1000 && ms % 1000 === 0) {
      return `${ms / 1000} seconds`;
    }
    return `${ms} ms`;
  }

  /**
   * Give a URL's host: lower case, an IPv6 address without brackets.
   *
   * :param url: The URL text.
   * :return: The host, or null when it is not a URL.
   */
  static hostOf(url) {
    try {
      return new URL(String(url)).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    } catch (error) {
      return null;
    }
  }

  /**
   * Give a URL's origin.
   *
   * :param url: The URL text.
   * :return: The origin, or null when it is not an http(s) URL.
   */
  static originOf(url) {
    try {
      const origin = new URL(String(url)).origin;
      return origin.startsWith("http://") || origin.startsWith("https://") ? origin : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Make a file name part from a page's host.
   *
   * :param url: The page's URL.
   * :return: The host with every character but letters, digits, dots and dashes as "-".
   */
  static safeHost(url) {
    const host = PageCheck.hostOf(url);
    return (host === null || host === "" ? "page" : host).replace(/[^a-z0-9.-]/g, "-");
  }

  /**
   * Give the words of a crash report.
   *
   * :param info: The driver's crash info, or a text.
   * :return: The words.
   */
  static wordsOf(info) {
    if (info !== null && typeof info === "object") {
      return typeof info.what === "string" ? info.what : "the page crashed";
    }
    return info === null || info === undefined ? "the page crashed" : String(info);
  }

  /**
   * Say whether two lists of names are the same, in order.
   *
   * :param left: A list.
   * :param right: Another list.
   * :return: True when they hold the same names in the same order.
   */
  static sameList(left, right) {
    if (left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Copy the strings of a list.
   *
   * :param list: The list, or anything else.
   * :return: The strings, in order.
   */
  static strings(list) {
    const copies = [];
    for (const item of PageCheck.listOf(list)) {
      if (typeof item === "string" && item !== "") {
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
   * Do nothing: the settled value of evidence work is not used.
   */
  static ignore() {
  }
}
