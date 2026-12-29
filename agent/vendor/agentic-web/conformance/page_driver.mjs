// Drives a page in the check's Chrome: visits, targets, trusted input and questions.
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { DriverScripts } from "./driver_scripts.mjs";

/**
 * Opens visits in one Chrome and uses each page as a visitor would.
 *
 * Each target of the visit is prepared before it runs: the watcher goes into its own
 * isolated world, network events reach the listener, and new frames, workers and popups
 * attach paused. Clicks and typing are trusted input sent on the top page's session, at
 * the element's position plus the offsets of the frames it sits in. The driver reads
 * the page only through the watcher, finds the key field, the message box and the start
 * button, and spots and answers questions with the policy of choose().
 *
 * Event handlers never throw. Work they start in the background keeps its first failure,
 * and the next public call throws it, so a DevTools time-out there still ends the visit.
 * Each visit has its own generation: work an earlier visit started and that still runs
 * changes nothing in the next one.
 */
export class PageDriver {
  /**
   * The command limit of Page.navigate and Page.reload, and how long to wait for the load
   * event, in milliseconds.
   */
  static LOAD_LIMIT_MS = 45000;

  /**
   * How long the page must send no request after its load event, in milliseconds.
   */
  static QUIET_MS = 1500;

  /**
   * How long the search for the message box or start button may take, in milliseconds.
   */
  static FIND_LIMIT_MS = 15000;

  /**
   * How long saving the key may take, reload included, in milliseconds.
   */
  static KEY_SAVE_LIMIT_MS = 20000;

  /**
   * How long PageCheck waits for the first model request after a send, in milliseconds.
   */
  static FIRST_REQUEST_MS = 5000;

  /**
   * How much longer PageCheck waits after pressing the send button, in milliseconds.
   */
  static SEND_BUTTON_EXTRA_MS = 10000;

  /**
   * How long a turn may go without activity before PageCheck ends it, in milliseconds.
   */
  static TURN_QUIET_MS = 20000;

  /**
   * The longest a turn may last, in milliseconds.
   */
  static TURN_LIMIT_MS = 120000;

  /**
   * How long a question counts as open after it was seen, in milliseconds.
   */
  static QUESTION_LIMIT_MS = 15000;

  /**
   * How often the driver looks again while it waits, in milliseconds.
   */
  static POLL_MS = 100;

  /**
   * The most message boxes tried in one visit.
   */
  static MAX_BOXES = 3;

  /**
   * The most launcher clicks in one search.
   */
  static MAX_LAUNCH_CLICKS = 3;

  /**
   * The most popups recorded in one visit; later ones are closed without a record.
   */
  static MAX_POPUPS = 5;

  /**
   * The window size Chrome starts with (ChromeSession's --window-size).
   */
  static WINDOW = {
    width: 1280,
    height: 900,
  };

  /**
   * The phone size the search tries once when it found nothing.
   */
  static PHONE = {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  };

  /**
   * The reference panel's selectors.
   */
  static REFERENCE = DriverScripts.REFERENCE;

  /**
   * Words that make a field a key field.
   */
  static KEY_WORDS = DriverScripts.KEY_WORDS;

  /**
   * Key prefixes a key field may show.
   */
  static KEY_PREFIXES = DriverScripts.KEY_PREFIXES;

  /**
   * Words in a label, placeholder or aria-label that suggest a message box.
   */
  static MESSAGE_WORDS = DriverScripts.MESSAGE_WORDS;

  /**
   * Words of a container that suggest a chat.
   */
  static CHAT_CONTAINER_WORDS = DriverScripts.CHAT_CONTAINER_WORDS;

  /**
   * Words that make a field something other than a message box.
   */
  static AVOID_FIELD_WORDS = DriverScripts.AVOID_FIELD_WORDS;

  /**
   * Words of a send-like button.
   */
  static SEND_WORDS = DriverScripts.SEND_WORDS;

  /**
   * Words of a button that saves a typed key.
   */
  static SAVE_WORDS = DriverScripts.SAVE_WORDS;

  /**
   * Words of a chat launcher.
   */
  static LAUNCHER_WORDS = DriverScripts.LAUNCHER_WORDS;

  /**
   * Words of a start button.
   */
  static START_WORDS = DriverScripts.START_WORDS;

  /**
   * Words of a summary or button that opens settings.
   */
  static SETTINGS_WORDS = DriverScripts.SETTINGS_WORDS;

  /**
   * Words of a box to tick when the send button stays disabled.
   */
  static AGREE_WORDS = DriverScripts.AGREE_WORDS;

  /**
   * Words of a field that holds an email address or a user name.
   */
  static USER_WORDS = DriverScripts.USER_WORDS;

  /**
   * What the check never clicks.
   */
  static NEVER_CLICK = DriverScripts.NEVER_CLICK;

  /**
   * A button text that allows.
   */
  static POSITIVE = /^(allow( once)?|ok|okay|yes|accept|agree|i agree|continue|got it|proceed|start)\b/i;

  /**
   * A button text that starts with a refusal word.
   */
  static NEGATIVE = DriverScripts.NEGATIVE;

  /**
   * A button text the check never presses, such as "Always allow".
   */
  static NEVER_PRESS = /\b(always|remember|don'?t ask|do not ask|never ask)\b/i;

  /**
   * A button text that sounds like an action.
   */
  static ACTIONISH = /\b(place|book|pay|buy|purchase|order|confirm|submit|send|delete|remove|reserve|checkout|transfer)\b/i;

  /**
   * Page titles that start a bot challenge.
   */
  static CHALLENGE_TITLES = DriverScripts.CHALLENGE_TITLES;

  /**
   * Frames that show a bot challenge: the host, the path it starts with, and whether
   * subdomains count.
   */
  static CHALLENGE_FRAMES = [
    {
      host: "challenges.cloudflare.com",
      path: "/",
      subdomains: false,
    },
    {
      host: "hcaptcha.com",
      path: "/",
      subdomains: true,
    },
    {
      host: "www.google.com",
      path: "/recaptcha",
      subdomains: false,
    },
    {
      host: "recaptcha.net",
      path: "/",
      subdomains: true,
    },
    {
      host: "captcha-delivery.com",
      path: "/",
      subdomains: true,
    },
  ];

  /**
   * Path segments that make a page a sign-in wall.
   */
  static SIGN_IN_SEGMENTS = ["login", "log-in", "signin", "sign-in", "auth", "sso"];

  /**
   * A title that says sign in or log in.
   */
  static SIGN_IN_TITLE = /\b(sign|log) ?in\b/i;

  /**
   * How long to wait for the browser-level auto-attach of a new page, in milliseconds.
   */
  static ATTACH_LIMIT_MS = 5000;

  /**
   * The longest the quiet wait after the load event may take, in milliseconds.
   */
  static QUIET_EXTRA_MS = 10000;

  /**
   * How long to wait after typing a key, since a recognized key fills in its provider's
   * settings, in milliseconds.
   */
  static KEY_TYPE_WAIT_MS = 300;

  /**
   * How long the reference panel has to reload after "Save and start", in milliseconds.
   */
  static RELOAD_START_MS = 5000;

  /**
   * How long the page must send no request after a key is saved without a reload, in
   * milliseconds.
   */
  static SAVE_QUIET_MS = 2000;

  /**
   * How long a dialog has to close after Escape before its refusal button is pressed, in
   * milliseconds.
   */
  static ESCAPE_WAIT_MS = 300;

  /**
   * How long to let the page change after a click that opens something, in milliseconds.
   */
  static SETTLE_MS = 1000;

  /**
   * How long a click waits for its element to show, stop moving and have nothing drawn
   * over its center, in milliseconds. Then it clicks anyway.
   */
  static STEADY_LIMIT_MS = DriverScripts.STEADY_SECONDS * 1000;

  /**
   * The start of the reference panel's own element ids (runtime/ui.js), such as ns-send.
   */
  static PANEL_ID_PREFIX = "ns-";

  /**
   * Words of a button that saves settings rather than opening them, such as "Save setup".
   */
  static SAVING_WORDS = DriverScripts.SAVING_WORDS;

  /**
   * Words of a button that turns the key off rather than saving it.
   */
  static KEYLESS_WORDS = DriverScripts.KEYLESS_WORDS;

  /**
   * How long to wait for the watcher of a new document, in milliseconds.
   */
  static WORLD_WAIT_MS = 3000;

  /**
   * How long the driver waits for an answer in progress before it clicks itself, in
   * milliseconds.
   */
  static ANSWER_WAIT_MS = 3000;

  /**
   * How many characters of the reference panel's profile hint the key note keeps.
   */
  static PROFILE_HINT_CHARS = 200;

  /**
   * The longest JSON text a watcher function may return.
   */
  static MAX_RESULT_CHARS = 4194304;

  /**
   * The most JSON text one questions() answer holds (about 1 MB), well under
   * MAX_RESULT_CHARS; the questions left over come in the next round.
   */
  static QUESTION_CHARS = 1048576;

  /**
   * The most characters of a console message passed on.
   */
  static MAX_CONSOLE_TEXT = 1000;

  /**
   * The most frames between an element and the top page.
   */
  static MAX_FRAME_DEPTH = 10;

  /**
   * The most settings buttons pressed while looking for a key field.
   */
  static MAX_SETTINGS_BUTTONS = 3;

  /**
   * The largest request body Network events carry, in bytes.
   */
  static MAX_POST_DATA = 1048576;

  /**
   * The Network events passed to the listener. Never requestWillBeSentExtraInfo,
   * whose headers can hold the runner's key after a swap.
   */
  static NETWORK_EVENTS = ["Network.webSocketCreated", "Network.webSocketClosed", "Network.webSocketFrameSent", "Network.requestWillBeSent", "Network.responseReceived", "Network.dataReceived", "Network.loadingFinished", "Network.loadingFailed"];

  /**
   * Network errors that mean a file got no answer.
   */
  static NO_ANSWER_ERRORS = ["net::ERR_CONNECTION_REFUSED", "net::ERR_CONNECTION_RESET", "net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_FAILED", "net::ERR_CONNECTION_TIMED_OUT", "net::ERR_TIMED_OUT", "net::ERR_NAME_NOT_RESOLVED", "net::ERR_EMPTY_RESPONSE", "net::ERR_ADDRESS_UNREACHABLE", "net::ERR_TUNNEL_CONNECTION_FAILED", "net::ERR_PROXY_CONNECTION_FAILED"];

  /**
   * The browser-level auto-attach filter.
   */
  static BROWSER_FILTER = [
    {
      type: "page",
    },
    {
      type: "service_worker",
    },
    {
      type: "shared_worker",
    },
    {
      type: "browser",
      exclude: true,
    },
    {
      type: "tab",
      exclude: true,
    },
    {
      type: "",
      exclude: true,
    },
  ];

  /**
   * The keys the driver presses, as Input.dispatchKeyEvent takes them.
   */
  static KEYS = {
    Enter: {
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      text: "\r",
    },
    Escape: {
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    },
  };

  /**
   * Keep the pipe and the listener, and set the waits.
   *
   * :param cdp: A CdpPipe, or FakeCdp in tests.
   * :param listener: An object with networkEvent(sessionId, method, params), question(q),
   *   answered(id, answer, how, pressed), consoleEntry(entry), crash(info), popup(info) and
   *   now().
   * :param timings: Shorter waits for tests: loadLimitMs and findLimitMs, and
   *   quietMs, quietExtraMs, attachLimitMs, keySaveLimitMs, reloadStartMs, saveQuietMs,
   *   keyTypeWaitMs, escapeWaitMs, settleMs, steadyLimitMs, worldWaitMs, pollMs and
   *   questionLimitMs.
   */
  constructor(cdp, listener, timings = {}) {
    this.cdp = cdp;
    this.listener = listener;
    const given = timings || {};
    this.loadLimitMs = PageDriver.timing(given.loadLimitMs, PageDriver.LOAD_LIMIT_MS);
    this.findLimitMs = PageDriver.timing(given.findLimitMs, PageDriver.FIND_LIMIT_MS);
    this.quietMs = PageDriver.timing(given.quietMs, PageDriver.QUIET_MS);
    this.quietExtraMs = PageDriver.timing(given.quietExtraMs, PageDriver.QUIET_EXTRA_MS);
    this.attachLimitMs = PageDriver.timing(given.attachLimitMs, PageDriver.ATTACH_LIMIT_MS);
    this.keySaveLimitMs = PageDriver.timing(given.keySaveLimitMs, PageDriver.KEY_SAVE_LIMIT_MS);
    this.reloadStartMs = PageDriver.timing(given.reloadStartMs, PageDriver.RELOAD_START_MS);
    this.saveQuietMs = PageDriver.timing(given.saveQuietMs, PageDriver.SAVE_QUIET_MS);
    this.keyTypeWaitMs = PageDriver.timing(given.keyTypeWaitMs, PageDriver.KEY_TYPE_WAIT_MS);
    this.escapeWaitMs = PageDriver.timing(given.escapeWaitMs, PageDriver.ESCAPE_WAIT_MS);
    this.settleMs = PageDriver.timing(given.settleMs, PageDriver.SETTLE_MS);
    this.steadyLimitMs = PageDriver.timing(given.steadyLimitMs, PageDriver.STEADY_LIMIT_MS);
    this.worldWaitMs = PageDriver.timing(given.worldWaitMs, PageDriver.WORLD_WAIT_MS);
    this.pollMs = Math.max(1, PageDriver.timing(given.pollMs, PageDriver.POLL_MS));
    this.questionLimitMs = PageDriver.timing(given.questionLimitMs, PageDriver.QUESTION_LIMIT_MS);
    // Bound once, so the same functions can be passed to the pipe and to timers.
    this.eventHandler = this.onEvent.bind(this);
    this.tickHandler = this.questionTick.bind(this);
    // PageCheck passes this to RequestGate.onCallWindow() as it is.
    this.setCallWindow = this.setCallWindow.bind(this);
    this.subscribed = false;
    this.failure = null;
    // Raised by each openVisit(); background work keeps the number it started with.
    this.generation = 0;
    this.sessions = new Map();
    this.worlds = new Map();
    this.worldOrder = 0;
    this.questionsOn = false;
    this.questionTimer = null;
    this.polling = false;
    this.soon = false;
    this.driving = 0;
    this.resetVisit();
  }

  /**
   * Pick a wait from the test timings, or its constant.
   *
   * :param value: The test's value, or undefined.
   * :param fallback: The constant.
   * :return: The wait in milliseconds.
   */
  static timing(value, fallback) {
    return typeof value === "number" && value >= 0 ? value : fallback;
  }

  /**
   * Forget everything about the last visit.
   */
  resetVisit() {
    this.contextId = null;
    this.pageTargetId = null;
    this.pageSession = null;
    this.expectingPage = false;
    this.pendingPages = new Map();
    this.topFrameId = null;
    this.origin = null;
    this.finalUrl = null;
    this.documents = new Map();
    this.topNavigations = 0;
    this.loadEvents = 0;
    this.lastRequestAt = performance.now();
    this.loading = false;
    this.requestUrls = new Map();
    this.fileDown = null;
    this.crashed = false;
    this.closing = false;
    this.layout = null;
    this.boxes = [];
    this.boxIndex = 0;
    this.markedIndex = -1;
    this.startMode = null;
    this.startButton = null;
    this.keyTarget = null;
    this.agreeTicked = false;
    this.popups = 0;
    this.closingPopups = 0;
    this.jsOpen = 0;
    this.answering = false;
    this.handled = new Set();
    this.openList = [];
    this.phone = false;
    this.callWindow = null;
    this.actionNames = [];
  }

  /**
   * Drop the sessions and worlds of the last visit.
   */
  forgetVisit() {
    for (const [sessionId, session] of this.sessions) {
      if (session.visit) {
        this.sessions.delete(sessionId);
        this.dropWorlds(sessionId);
      }
    }
  }

  /**
   * Prepare the Chrome once: listen to its events and attach every new page, service
   * worker and shared worker paused.
   */
  async prepareBrowser() {
    this.throwFailure();
    if (!this.subscribed) {
      this.cdp.onEvent(this.eventHandler);
      this.subscribed = true;
    }
    await this.cdp.send("Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
      filter: PageDriver.BROWSER_FILTER,
    });
  }

  /**
   * Open a visit: a new browser context and page, prepared before it runs, then the
   * page's address.
   *
   * :param url: The page to open.
   * :return: LoadResult: { ok, finalUrl, mainStatus, errorText, topFrameId, origin, crashed,
   *   challengeHeader, loadEvent, fileDown }.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async openVisit(url) {
    this.throwFailure();
    this.stopQuestions();
    this.forgetVisit();
    // A new generation, so a question round or a dialog answer that an earlier visit left
    // running no longer changes this visit's counts or failure.
    this.generation += 1;
    this.polling = false;
    this.soon = false;
    this.resetVisit();
    const context = await this.cdp.send("Target.createBrowserContext", { disposeOnDetach: true });
    this.contextId = context.browserContextId;
    await this.cdp.send("Browser.setDownloadBehavior", {
      behavior: "deny",
      browserContextId: this.contextId,
    });
    this.expectingPage = true;
    const target = await this.cdp.send("Target.createTarget", {
      url: "about:blank",
      browserContextId: this.contextId,
    });
    this.pageTargetId = target.targetId;
    // A page's main frame has the target's id.
    this.topFrameId = target.targetId;
    const attached = await this.pageAttach(target.targetId);
    this.expectingPage = false;
    this.pageSession = attached.sessionId;
    this.popupsFromPending();
    await this.runSetup(this.pageSession, "page");
    await this.resume(this.pageSession);
    return this.load("Page.navigate", { url: url });
  }

  /**
   * Wait for the auto-attach of the visit's page, or attach to it by hand.
   *
   * :param targetId: The page's target id.
   * :return: { sessionId, waiting, info }.
   */
  async pageAttach(targetId) {
    await this.waitUntil(this.pageAttached.bind(this, targetId), this.attachLimitMs);
    const pending = this.pendingPages.get(targetId);
    if (pending !== undefined) {
      this.pendingPages.delete(targetId);
      return pending;
    }
    const attached = await this.cdp.send("Target.attachToTarget", {
      targetId: targetId,
      flatten: true,
    });
    this.sessions.set(attached.sessionId, {
      sessionId: attached.sessionId,
      targetId: targetId,
      type: "page",
      parent: null,
      visit: true,
    });
    return {
      sessionId: attached.sessionId,
      waiting: false,
      info: null,
    };
  }

  /**
   * Say whether the visit's page has attached, or a failure ended the wait.
   *
   * :param targetId: The page's target id.
   * :return: True when the wait is over.
   */
  pageAttached(targetId) {
    return this.pendingPages.has(targetId) || this.failure !== null;
  }

  /**
   * Treat every other page that attached while the visit's page was created as a popup.
   */
  popupsFromPending() {
    const others = Array.from(this.pendingPages.values());
    this.pendingPages.clear();
    for (const entry of others) {
      this.onPopup(entry.sessionId, entry.info || {}, entry.waiting);
    }
  }

  /**
   * Load the page with Page.navigate or Page.reload, then wait for its load event and for
   * the network to go quiet.
   *
   * :param method: "Page.navigate" or "Page.reload".
   * :param params: The command's parameters.
   * :return: LoadResult.
   * :raises Error: With code "closed" when Chrome has gone.
   */
  async load(method, params) {
    const loadsBefore = this.loadEvents;
    const started = performance.now();
    this.loading = true;
    this.fileDown = null;
    this.requestUrls = new Map();
    try {
      const answer = await this.cdp.send(method, params, this.pageSession, this.loadLimitMs);
      if (answer && answer.frameId) {
        this.topFrameId = answer.frameId;
      }
      if (answer && answer.errorText) {
        return this.loadResult(answer.errorText, false);
      }
    } catch (error) {
      // These commands answer only when the response headers arrive, so their time-out is a
      // load with no answer, never a page that stopped answering.
      if (error.code === "timeout") {
        return this.loadResult(`no answer within ${Math.round(this.loadLimitMs / 1000)} s`, false);
      }
      if (error.code === "protocol") {
        return this.loadResult(PageDriver.cut(error.message, 300), false);
      }
      this.loading = false;
      throw error;
    }
    const left = Math.max(0, started + this.loadLimitMs - performance.now());
    const loaded = await this.waitUntil(this.loadSeen.bind(this, loadsBefore), left);
    if (!this.crashed) {
      await this.waitQuiet();
    }
    return this.loadResult(null, loaded && !this.crashed);
  }

  /**
   * Say whether a load event came since a count, or the page crashed.
   *
   * :param before: The load event count before the load started.
   * :return: True when the wait is over.
   */
  loadSeen(before) {
    return this.loadEvents > before || this.crashed;
  }

  /**
   * Build the LoadResult of the load that just ended.
   *
   * :param errorText: The navigation's error, or null.
   * :param loadEvent: True when the top frame's load event came.
   * :return: LoadResult.
   */
  loadResult(errorText, loadEvent) {
    this.loading = false;
    const doc = this.documents.get(this.topFrameId) || null;
    const status = doc === null ? null : doc.status;
    const result = {
      ok: false,
      finalUrl: this.finalUrl,
      mainStatus: status,
      errorText: errorText,
      topFrameId: this.topFrameId,
      origin: this.origin,
      crashed: this.crashed,
      challengeHeader: doc !== null && PageDriver.challengeHeader(doc.headers),
      loadEvent: loadEvent,
      fileDown: this.fileDown,
    };
    // 403, 404 and other answers are the site's own page: the search finds what it finds.
    result.ok = errorText === null && !this.crashed && !PageDriver.isDownStatus(status) && this.fileDown === null;
    return result;
  }

  /**
   * Reload the page (Page.reload with LOAD_LIMIT_MS); the key stays in the browser
   * context's storage.
   *
   * :return: LoadResult; a reload with no answer in time has ok false and an errorText.
   * :raises Error: With code "closed" when Chrome has gone.
   */
  async reload() {
    this.throwFailure();
    return this.load("Page.reload", {});
  }

  /**
   * Wait until the visit's sessions send no request for a while.
   *
   * :param quietMs: How long the quiet must last, or null for QUIET_MS (or the test timing).
   * :param limitMs: The longest wait, or null for QUIET_EXTRA_MS (or the test timing).
   * :return: True when it went quiet, false when the limit came first.
   */
  async waitQuiet(quietMs = null, limitMs = null) {
    this.throwFailure();
    const quiet = quietMs === null ? this.quietMs : quietMs;
    const limit = limitMs === null ? this.quietExtraMs : limitMs;
    return this.waitUntil(this.quietFor.bind(this, quiet, performance.now()), limit);
  }

  /**
   * Say whether no request went out for a while, counting from a start time.
   *
   * :param quietMs: How long the quiet must last.
   * :param started: When the wait started, from performance.now().
   * :return: True when quiet, or when the page crashed.
   */
  quietFor(quietMs, started) {
    return performance.now() - Math.max(this.lastRequestAt, started) >= quietMs || this.crashed;
  }

  /**
   * Close the visit: stop answering questions, dispose of its browser context, and end the
   * commands still waiting on its sessions.
   *
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async closeVisit() {
    this.stopQuestions();
    this.closing = true;
    const contextId = this.contextId;
    try {
      if (contextId !== null) {
        await this.cdp.send("Target.disposeBrowserContext", { browserContextId: contextId });
      }
    } catch (error) {
      if (error.code !== "protocol") {
        throw error;
      }
    } finally {
      // Chrome answers no command of a disposed context and may send no detach for its
      // frames, so their commands end now instead of at their time limit.
      const sessionIds = this.visitSessionIds();
      this.forgetVisit();
      this.resetVisit();
      if (typeof this.cdp.abandonSession === "function") {
        for (const sessionId of sessionIds) {
          this.cdp.abandonSession(sessionId);
        }
      }
    }
  }

  /**
   * List the sessions of the visit's page, frames, workers and popups.
   *
   * :return: The session ids.
   */
  visitSessionIds() {
    const ids = [];
    for (const [sessionId, session] of this.sessions) {
      if (session.visit) {
        ids.push(sessionId);
      }
    }
    return ids;
  }

  /**
   * Find out how the page can be driven: data-agent-check marks, the reference layout, or
   * the generic search.
   *
   * :return: "marks", "reference" or "generic".
   */
  async detectLayout() {
    this.throwFailure();
    const scans = await this.scanAll();
    this.layout = PageDriver.layoutOf(scans);
    return this.layout;
  }

  /**
   * Work out the layout from scans.
   *
   * :param scans: [{ world, scan, frame }], the top document first.
   * :return: "marks", "reference" or "generic".
   */
  static layoutOf(scans) {
    for (const item of scans) {
      if (PageDriver.hasMark(item.scan)) {
        return "marks";
      }
    }
    const top = PageDriver.topScan(scans);
    const ref = top === null ? null : top.scan.reference || null;
    if (ref !== null && typeof ref.key === "number" && typeof ref.apply === "number" && typeof ref.input === "number" && typeof ref.send === "number") {
      return "reference";
    }
    return "generic";
  }

  /**
   * Say whether a scan found any data-agent-check mark.
   *
   * :param scan: A scan.
   * :return: True when one role is marked.
   */
  static hasMark(scan) {
    const marks = scan.marks || {};
    for (const name of Object.keys(marks)) {
      if (typeof marks[name] === "number") {
        return true;
      }
    }
    return false;
  }

  /**
   * Read the reference panel's action list.
   *
   * :return: { asksFirst, listed }, names with spaces for "_".
   */
  async readPanelLabels() {
    this.throwFailure();
    const top = await this.waitTopWorld();
    const text = top === null ? null : await this.call(top, "actionList", []);
    return PageDriver.parseActionList(text);
  }

  /**
   * Parse the reference panel's list, such as "Actions: a, b, c (asks you first)."
   *
   * :param text: The list's text, or null.
   * :return: { asksFirst, listed }.
   */
  static parseActionList(text) {
    const result = {
      asksFirst: [],
      listed: [],
    };
    if (typeof text !== "string") {
      return result;
    }
    let body = text.trim().replace(/^Actions:\s*/, "");
    // Without this trim the last item, often the irreversible one, would keep its "." and
    // lose its label.
    if (body.endsWith(".")) {
      body = body.slice(0, -1);
    }
    const suffix = " (asks you first)";
    for (const piece of body.split(", ")) {
      let name = piece.trim();
      if (name.endsWith(suffix)) {
        name = name.slice(0, -suffix.length).trim();
        if (name !== "" && !result.asksFirst.includes(name)) {
          result.asksFirst.push(name);
        }
      }
      if (name !== "" && !result.listed.includes(name)) {
        result.listed.push(name);
      }
    }
    return result;
  }

  /**
   * Find the key field and type a key into it, then save it. With fake null it
   * only looks for a key field.
   *
   * :param fake: The fake key to type, or null.
   * :param layout: "marks", "reference" or "generic", from detectLayout().
   * :param provider: The fake key's provider name, such as "OpenAI", for a provider
   *   <select> next to the field, or null.
   * :param limitMs: How long the search for the field may take, or null for findLimitMs.
   * :return: { fieldFound, where, typed, saved, note, reloaded, searchMs }; where is
   *   "reference", "mark", "search" or null; reloaded tells PageCheck to call setPage
   *   again; searchMs is how long the search took, the key's save and reload left out.
   * :raises Error: An error of its steps, such as code "timeout" or "closed" when Chrome
   *   stops answering.
   */
  async typeKey(fake, layout, provider = null, limitMs = null) {
    await this.beginDriving();
    let furniture = true;
    try {
      return await this.keyFlow(fake, layout || this.layout || "generic", provider, limitMs);
    } catch (error) {
      // On a page that stopped answering, the furniture step would only wait out its limit.
      furniture = !PageDriver.stoppedAnswering(error);
      throw error;
    } finally {
      await this.endDriving(furniture);
    }
  }

  /**
   * The steps of typeKey().
   *
   * :param fake: The fake key, or null.
   * :param layout: The layout.
   * :param provider: The provider's name, or null.
   * :param limitMs: The search's limit, or null for findLimitMs.
   * :return: typeKey()'s result.
   */
  async keyFlow(fake, layout, provider, limitMs) {
    const result = {
      fieldFound: false,
      where: null,
      typed: false,
      saved: false,
      note: null,
      reloaded: false,
      searchMs: 0,
    };
    const started = performance.now();
    const found = await this.findKeyField(layout, limitMs);
    result.searchMs = Math.round(performance.now() - started);
    if (found === null) {
      return result;
    }
    this.keyTarget = {
      worldKey: found.world.key,
      ref: found.ref,
    };
    result.fieldFound = true;
    result.where = found.where;
    if (typeof fake !== "string" || fake === "") {
      return result;
    }
    if (!(await this.typeInto(found.world, found.ref, fake))) {
      result.note = "the key field could not be typed in";
      return result;
    }
    result.typed = true;
    if (found.where === "reference") {
      return this.saveReference(result);
    }
    return this.saveGeneric(result, found, provider);
  }

  /**
   * Find the key field within a limit, looking again after each settle wait, since a page
   * may draw it a moment after the load. Once the page shows a message box, a start button
   * or a chat launcher, it looks only once more, so a page with no key field is not slowed
   * down; a sign-in form ends it at once.
   *
   * :param layout: The layout.
   * :param limitMs: How long the search may take, or null for findLimitMs. It always
   *   looks once.
   * :return: { world, ref, where }, or null.
   */
  async findKeyField(layout, limitMs = null) {
    const deadline = performance.now() + PageDriver.limitOr(limitMs, this.findLimitMs);
    // The settings openers already used, so a toggle is never pressed twice.
    const openers = {
      details: false,
      buttons: new Set(),
    };
    let lastLook = false;
    while (true) {
      const look = await this.lookForKeyField(layout, openers);
      if (look.found !== null) {
        return look.found;
      }
      const left = deadline - performance.now();
      // A sign-in form's password field is never a key field a visitor could use.
      if (lastLook || left <= 0 || PageDriver.signInShown(look.scans)) {
        return null;
      }
      // A page that shows a way to start has drawn its controls: a key field drawn with
      // them shows by the next look.
      lastLook = PageDriver.showsStart(look.scans);
      await sleep(Math.min(this.settleMs, left));
    }
  }

  /**
   * Look for the key field once: a mark, the reference panel's field (its panel shown
   * first when hidden), or the generic search, which opens one settings <details> or up
   * to 3 settings buttons in all when none shows.
   *
   * :param layout: The layout.
   * :param openers: { details, buttons }, the settings openers used so far; updated here.
   * :return: { found, scans }: the key field target { world, ref, where } or null, and the
   *   last scans.
   */
  async lookForKeyField(layout, openers) {
    let scans = await this.scanAll();
    const mark = PageDriver.markOf(scans, "key");
    if (mark !== null) {
      return PageDriver.look(PageDriver.target(mark, "mark"), scans);
    }
    const top = PageDriver.topScan(scans);
    const ref = top === null ? null : top.scan.reference || null;
    if (layout !== "generic" && ref !== null && typeof ref.key === "number") {
      // A summary off screen or hidden gets no click: the reveal below opens it.
      if (ref.settingsOpen !== true && typeof ref.settings === "number" && (await this.call(top.world, "showing", [ref.settings])) !== false) {
        await this.click(top.world, ref.settings);
        await sleep(this.keyTypeWaitMs);
      }
      // A page may keep the panel in a closed section, a drawer or a tab a visitor opens.
      await this.revealReference(top.world, ref.key, openers.buttons, true);
      // A page that keeps the panel's key field hidden behind a key field of its own has
      // the visitor use that one.
      if ((await this.call(top.world, "showing", [ref.key])) === false) {
        scans = await this.scanAll();
        const own = PageDriver.pickKeyField(scans);
        if (own !== null) {
          return PageDriver.look(PageDriver.target(own, "search"), scans);
        }
      }
      return PageDriver.look({
        world: top.world,
        ref: ref.key,
        where: "reference",
      }, scans);
    }
    let pick = PageDriver.pickKeyField(scans);
    if (pick !== null) {
      return PageDriver.look(PageDriver.target(pick, "search"), scans);
    }
    const details = openers.details ? null : PageDriver.pickSettingsDetails(scans);
    if (details !== null) {
      openers.details = true;
      let opened = typeof details.summaryRef === "number" && (await this.click(details.world, details.summaryRef));
      if (!opened) {
        opened = (await this.call(details.world, "openDetails", [details.ref])) === true;
      }
      if (opened) {
        await sleep(this.settleMs);
        scans = await this.scanAll();
        pick = PageDriver.pickKeyField(scans);
        if (pick !== null) {
          return PageDriver.look(PageDriver.target(pick, "search"), scans);
        }
      }
    }
    for (const button of PageDriver.pickSettingsButtons(scans)) {
      const key = `${button.world.key}#${button.ref}`;
      if (openers.buttons.has(key) || openers.buttons.size >= PageDriver.MAX_SETTINGS_BUTTONS) {
        continue;
      }
      openers.buttons.add(key);
      if (!(await this.click(button.world, button.ref))) {
        continue;
      }
      await sleep(this.settleMs);
      scans = await this.scanAll();
      pick = PageDriver.pickKeyField(scans);
      if (pick !== null) {
        return PageDriver.look(PageDriver.target(pick, "search"), scans);
      }
    }
    return PageDriver.look(null, scans);
  }

  /**
   * Give the result of one look for the key field.
   *
   * :param found: The key field target, or null.
   * :param scans: The last scans.
   * :return: { found, scans }.
   */
  static look(found, scans) {
    return {
      found: found,
      scans: scans,
    };
  }

  /**
   * Say whether a page shows a way to start its agent: a message box, a start button or a
   * chat launcher, marked or found by the search.
   *
   * :param scans: The scans.
   * :return: True when one shows.
   */
  static showsStart(scans) {
    if (PageDriver.markOf(scans, "input") !== null || PageDriver.markOf(scans, "start") !== null) {
      return true;
    }
    if (PageDriver.pickBoxes(scans).length > 0 || PageDriver.pickStart(scans) !== null) {
      return true;
    }
    return PageDriver.pickLauncher(scans, new Set()) !== null;
  }

  /**
   * Say whether a scan shows a sign-in form: a password field with an email or user-name
   * field.
   *
   * :param scans: The scans.
   * :return: True when one does.
   */
  static signInShown(scans) {
    for (const item of scans) {
      if (item.scan.signIn === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a scan stopped at the watcher's caps, so later controls were not read.
   *
   * :param scans: The scans.
   * :return: True when one was cut short.
   */
  static cutShort(scans) {
    for (const item of scans) {
      if (item.scan.truncated === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Pick a search's time limit: the one given, else the default.
   *
   * :param limitMs: The limit PageCheck gave, or null.
   * :param fallback: The default, such as findLimitMs.
   * :return: The limit in milliseconds, 0 or more.
   */
  static limitOr(limitMs, fallback) {
    return typeof limitMs === "number" && Number.isFinite(limitMs) ? Math.max(0, limitMs) : fallback;
  }

  /**
   * Say whether an error means the page or Chrome stopped answering: a command with no
   * answer in time, or a pipe that closed.
   *
   * :param error: The error.
   * :return: True for those.
   */
  static stoppedAnswering(error) {
    return error !== null && typeof error === "object" && (error.code === "timeout" || error.code === "closed");
  }

  /**
   * Turn a pick into a key field target.
   *
   * :param pick: { world, ref }.
   * :param where: "mark" or "search".
   * :return: { world, ref, where }.
   */
  static target(pick, where) {
    return {
      world: pick.world,
      ref: pick.ref,
      where: where,
    };
  }

  /**
   * Save a key typed into the reference panel: press "Save and start" and wait for the
   * reload that shows the key as saved.
   *
   * :param result: typeKey()'s result so far.
   * :return: The result, with saved, reloaded and note set.
   */
  async saveReference(result) {
    // A recognized key fills in its provider's router and model first (runtime/ui.js).
    await sleep(this.keyTypeWaitMs);
    const started = performance.now();
    const top = this.topWorld();
    const scan = top === null ? null : await this.call(top, "scan", []);
    const apply = scan === null || !scan.reference ? null : scan.reference.apply;
    const navigations = this.topNavigations;
    if (typeof apply !== "number" || !(await this.click(top, apply))) {
      result.note = "the Save and start button could not be pressed";
      return result;
    }
    if (!(await this.waitUntil(this.navigatedSince.bind(this, navigations), this.reloadStartMs))) {
      result.note = await this.profileHint();
      return result;
    }
    result.reloaded = true;
    const left = Math.max(0, this.keySaveLimitMs - (performance.now() - started));
    result.saved = await this.waitUntilAsync(this.referenceSaved.bind(this), left);
    if (!result.saved) {
      result.note = "the page reloaded but did not show the key as saved";
    }
    return result;
  }

  /**
   * Say whether the top frame navigated since a count.
   *
   * :param count: The navigation count before.
   * :return: True after a navigation, or a crash.
   */
  navigatedSince(count) {
    return this.topNavigations > count || this.crashed;
  }

  /**
   * Read the reference panel's profile hint, for a key that was not saved.
   *
   * :return: The hint, cut to PROFILE_HINT_CHARS, or a sentence saying no reload came.
   */
  async profileHint() {
    const top = this.topWorld();
    const state = top === null ? null : await this.call(top, "referenceState", []);
    const hint = state === null || typeof state.profileHint !== "string" ? "" : state.profileHint;
    if (hint === "") {
      return `the page did not reload within ${Math.round(this.reloadStartMs / 1000)} s`;
    }
    return PageDriver.cut(hint, PageDriver.PROFILE_HINT_CHARS);
  }

  /**
   * Say whether the reloaded reference panel shows the key as saved: the send button is
   * back, and the badge no longer asks for a key or the "In use" line names the key.
   *
   * :return: True when saved.
   */
  async referenceSaved() {
    const top = this.topWorld();
    if (top === null) {
      return false;
    }
    const state = await this.call(top, "referenceState", []);
    if (state === null || state.hasSend !== true) {
      return false;
    }
    const badgeOk = typeof state.badge !== "string" || !/API key required/i.test(state.badge);
    const inUseOk = typeof state.inUse === "string" && /key ending/i.test(state.inUse);
    return badgeOk || inUseOk;
  }

  /**
   * Save a key typed into a generic key field: pick the provider in a <select> next
   * to it, press the key-save mark or the nearest save-like button, else Enter, then wait
   * for a reload or 2 quiet seconds.
   *
   * :param result: typeKey()'s result so far.
   * :param found: The key field target.
   * :param provider: The provider's name, or null.
   * :return: The result, with saved, reloaded and note set.
   */
  async saveGeneric(result, found, provider) {
    if (provider) {
      const selects = await this.call(found.world, "nearSelects", [found.ref, 3]);
      const option = PageDriver.providerOption(Array.isArray(selects) ? selects : [], provider);
      if (option !== null) {
        await this.call(found.world, "setSelect", [option.ref, option.text]);
      }
    }
    const navigations = this.topNavigations;
    let how = null;
    const mark = this.layout === "marks" ? PageDriver.markOf(await this.scanAll(), "keySave") : null;
    if (mark !== null && (await this.click(mark.world, mark.ref))) {
      how = "pressed the key-save mark";
    } else {
      const button = await this.saveButton(found);
      if (button !== null && (await this.click(found.world, button.ref))) {
        how = `pressed "${PageDriver.cut(PageDriver.labelOf(button), 40)}"`;
      }
    }
    if (how === null) {
      await this.pressKey("Enter");
      how = "pressed Enter";
    }
    const started = performance.now();
    await this.waitUntil(this.savedOrQuiet.bind(this, navigations, started), this.keySaveLimitMs);
    if (this.topNavigations > navigations) {
      result.reloaded = true;
      await this.waitTopWorld(Math.max(0, this.keySaveLimitMs - (performance.now() - started)));
    }
    result.saved = true;
    result.note = how;
    return result;
  }

  /**
   * Say whether the page reloaded, or sent no request for SAVE_QUIET_MS.
   *
   * :param navigations: The navigation count before saving.
   * :param started: When the wait started, from performance.now().
   * :return: True when the wait is over.
   */
  savedOrQuiet(navigations, started) {
    if (this.topNavigations > navigations || this.crashed) {
      return true;
    }
    return performance.now() - Math.max(this.lastRequestAt, started) >= this.saveQuietMs;
  }

  /**
   * Find the nearest save-like button around the key field, one level up at a time.
   *
   * :param found: The key field target.
   * :return: The button, or null.
   */
  async saveButton(found) {
    for (let depth = 1; depth <= 5; depth += 1) {
      const list = await this.call(found.world, "nearButtons", [found.ref, depth]);
      const button = PageDriver.pickSave(Array.isArray(list) ? list : []);
      if (button !== null) {
        return button;
      }
    }
    return null;
  }

  /**
   * Find an option that names the provider in the selects next to a key field.
   *
   * :param selects: [{ ref, options, visible }].
   * :param provider: The provider's name or id.
   * :return: { ref, text }, or null.
   */
  static providerOption(selects, provider) {
    const wanted = String(provider || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (wanted === "") {
      return null;
    }
    for (const select of selects) {
      if (select.visible === false) {
        continue;
      }
      for (const option of select.options || []) {
        if (String(option).toLowerCase().replace(/[^a-z0-9]/g, "").includes(wanted)) {
          return {
            ref: select.ref,
            text: option,
          };
        }
      }
    }
    return null;
  }

  /**
   * Find the message box or the start button within a limit: marks, the reference panel,
   * the box search, up to 3 launcher clicks, a start button, then once more at phone size.
   *
   * :param layout: The layout.
   * :param limitMs: How long the search may take, or null for findLimitMs. The look at
   *   phone size happens once even when the limit is spent.
   * :return: { mode, element, searched, found, phoneTried, launcherOpened, signIn,
   *   challenge, truncated }; mode is "message", "start-button" or null; signIn and
   *   challenge are filled only when nothing was found; truncated is true when a scan
   *   stopped at the watcher's caps.
   * :raises Error: An error of its steps, such as code "timeout" or "closed" when Chrome
   *   stops answering.
   */
  async findStart(layout, limitMs = null) {
    await this.beginDriving();
    let furniture = true;
    try {
      return await this.startFlow(layout || this.layout || "generic", limitMs);
    } catch (error) {
      furniture = !PageDriver.stoppedAnswering(error);
      throw error;
    } finally {
      await this.endDriving(furniture);
    }
  }

  /**
   * The steps of findStart().
   *
   * :param layout: The layout.
   * :param limitMs: The search's limit, or null for findLimitMs.
   * :return: findStart()'s result.
   */
  async startFlow(layout, limitMs) {
    const limit = PageDriver.limitOr(limitMs, this.findLimitMs);
    const deadline = performance.now() + limit;
    // Content that renders late gets a third of the limit before the phone-size try.
    let lateUntil = performance.now() + Math.round(limit / 3);
    const result = {
      mode: null,
      element: null,
      searched: [],
      found: [],
      phoneTried: false,
      launcherOpened: false,
      signIn: null,
      challenge: null,
      truncated: false,
    };
    const clicked = new Set();
    let clicks = 0;
    let scans = [];
    while (true) {
      scans = await this.scanAll();
      if (PageDriver.cutShort(scans)) {
        result.truncated = true;
      }
      if (await this.chooseStart(scans, layout, result)) {
        break;
      }
      const launcher = clicks < PageDriver.MAX_LAUNCH_CLICKS ? PageDriver.pickLauncher(scans, clicked) : null;
      if (launcher !== null && performance.now() < deadline) {
        clicks += 1;
        clicked.add(launcher.key);
        if (await this.click(launcher.world, launcher.ref)) {
          result.launcherOpened = true;
        }
        await sleep(this.settleMs);
        continue;
      }
      const start = PageDriver.pickStart(scans);
      if (start !== null) {
        this.useStartButton(start, result);
        break;
      }
      const now = performance.now();
      if (now < lateUntil && now < deadline) {
        await sleep(Math.min(this.settleMs, deadline - now));
        continue;
      }
      // One look at phone size even when the key search used up the limit: a page may show
      // its chat only on a phone.
      if (!result.phoneTried) {
        result.phoneTried = true;
        await this.setPhone(true);
        await sleep(this.settleMs);
        lateUntil = deadline;
        continue;
      }
      break;
    }
    result.searched = PageDriver.searchedList(clicks, result.phoneTried);
    if (result.mode === null) {
      if (result.phoneTried) {
        await this.setPhone(false);
      }
      const top = PageDriver.topScan(scans);
      const title = top === null ? "" : top.scan.title || "";
      result.found = PageDriver.describeMiss(scans);
      result.signIn = PageDriver.signInReason(scans, this.finalUrl, title);
      result.challenge = PageDriver.challengeReason(scans, title);
    }
    return result;
  }

  /**
   * Choose how to start from scans: an input mark, a start mark, the reference input (its
   * panel shown first when hidden), or the best message boxes.
   *
   * :param scans: The scans.
   * :param layout: The layout.
   * :param result: findStart()'s result, filled when something is chosen.
   * :return: True when something was chosen.
   */
  async chooseStart(scans, layout, result) {
    const start = PageDriver.markOf(scans, "start");
    if (start !== null && PageDriver.markOf(scans, "input") === null) {
      this.useStartButton({
        world: start.world,
        ref: start.ref,
        element: "[data-agent-check=start]",
      }, result);
      return true;
    }
    const boxes = this.messageCandidates(scans, layout);
    if (boxes.length === 0) {
      return false;
    }
    // The reference input is chosen by its id, so a hidden panel gets opened first.
    if (boxes[0].kind === "reference" && (await this.revealReference(boxes[0].world, boxes[0].ref, new Set(), false)) > 0) {
      result.launcherOpened = true;
    }
    this.boxes = boxes;
    this.boxIndex = 0;
    this.startMode = "message";
    this.startButton = null;
    await this.markBox();
    result.mode = "message";
    result.element = boxes[0].element;
    return true;
  }

  /**
   * List the message boxes to try, best first: an input mark, the reference input, or the
   * generic search's best boxes.
   *
   * :param scans: The scans.
   * :param layout: The layout.
   * :return: Box records { world, ref, field, score, parts, kind, element }.
   */
  messageCandidates(scans, layout) {
    const input = PageDriver.markOf(scans, "input");
    if (input !== null) {
      return [PageDriver.boxRecord(input.world, input.ref, "mark", "[data-agent-check=input]")];
    }
    const top = PageDriver.topScan(scans);
    const ref = top === null ? null : top.scan.reference || null;
    if (layout !== "generic" && ref !== null && typeof ref.input === "number") {
      return [PageDriver.boxRecord(top.world, ref.input, "reference", PageDriver.REFERENCE.input)];
    }
    return PageDriver.pickBoxes(scans, this.keyTarget);
  }

  /**
   * Make a box record for a marked or reference box.
   *
   * :param world: The world the box is in.
   * :param ref: The box's element ref.
   * :param kind: "mark" or "reference".
   * :param element: Words naming the element.
   * :return: The box record.
   */
  static boxRecord(world, ref, kind, element) {
    return {
      world: world,
      ref: ref,
      field: null,
      score: null,
      parts: [],
      kind: kind,
      element: element,
    };
  }

  /**
   * Use a start button.
   *
   * :param start: { world, ref, element }.
   * :param result: findStart()'s result.
   */
  useStartButton(start, result) {
    this.startMode = "start-button";
    this.startButton = start;
    this.boxes = [];
    this.boxIndex = 0;
    result.mode = "start-button";
    result.element = start.element;
  }

  /**
   * Tell the box's watcher which element is the message box, so the chat around it is never
   * taken for a question.
   */
  async markBox() {
    const box = this.boxes[this.boxIndex];
    if (box === undefined) {
      return;
    }
    this.markedIndex = this.boxIndex;
    await this.call(box.world, "markInput", [box.ref]);
  }

  /**
   * Switch the page between phone size and the normal window.
   *
   * :param on: True for phone size, false to restore the window.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering, or
   *   "protocol" when the size can't be set.
   */
  async setPhone(on) {
    if (on) {
      await this.cdp.send("Emulation.setDeviceMetricsOverride", PageDriver.PHONE, this.pageSession);
      this.phone = true;
      return;
    }
    this.phone = false;
    try {
      await this.cdp.send("Emulation.clearDeviceMetricsOverride", {}, this.pageSession);
    } catch (error) {
      if (error.code !== "protocol") {
        throw error;
      }
      await this.cdp.send("Emulation.setDeviceMetricsOverride", {
        width: PageDriver.WINDOW.width,
        height: PageDriver.WINDOW.height,
        deviceScaleFactor: 1,
        mobile: false,
      }, this.pageSession);
    }
  }

  /**
   * Name what the search looked for, for the noStart message.
   *
   * :param clicks: How many launchers were pressed.
   * :param phoneTried: True when phone size was tried.
   * :return: The list.
   */
  static searchedList(clicks, phoneTried) {
    const list = ["data-agent-check marks", "the reference layout", "text fields, textareas and editable areas in the page, its frames and open shadow roots"];
    list.push(clicks > 0 ? `chat launchers (${clicks} pressed)` : "chat launchers (none found)");
    list.push("start buttons");
    if (phoneTried) {
      list.push("all of that again at phone size (390 x 844)");
    }
    return list;
  }

  /**
   * Say what the search saw when it found nothing, such as "2 text fields in a form with
   * email and name fields".
   *
   * :param scans: The last scans.
   * :return: The lines.
   */
  static describeMiss(scans) {
    let fields = 0;
    let buttons = 0;
    let frames = 0;
    let best = null;
    const formWords = [];
    for (const item of scans) {
      if (item.frame) {
        frames += 1;
      }
      for (const field of item.scan.fields || []) {
        if (field.visible !== true || field.type === "password") {
          continue;
        }
        fields += 1;
        const scored = PageDriver.boxScore(field);
        if (scored !== null && (best === null || scored.score > best)) {
          best = scored.score;
        }
        for (const other of field.form || []) {
          for (const word of PageDriver.AVOID_FIELD_WORDS) {
            if (!formWords.includes(word) && PageDriver.hasWord(other, [word])) {
              formWords.push(word);
            }
          }
        }
      }
      for (const button of item.scan.buttons || []) {
        if (button.visible === true) {
          buttons += 1;
        }
      }
    }
    const found = [];
    if (fields === 0) {
      found.push("no visible text field");
    } else {
      let line = `${fields} text field${fields === 1 ? "" : "s"}`;
      if (formWords.length > 0) {
        line += ` in a form with ${DriverScripts.listText(formWords, "and")} fields`;
      }
      if (best !== null) {
        line += ` (best score ${best}, 2 needed)`;
      }
      found.push(line);
    }
    found.push(`${buttons} visible button${buttons === 1 ? "" : "s"} and links, none a chat launcher or start button`);
    if (frames > 0) {
      found.push(`${frames} cross-origin frame${frames === 1 ? "" : "s"} searched`);
    }
    return found;
  }

  /**
   * Move on to the next message box, when the current one gave no request at all.
   *
   * :return: True when there was another box to try.
   */
  nextBox() {
    if (this.startMode !== "message" || this.boxIndex + 1 >= this.boxes.length) {
      return false;
    }
    this.boxIndex += 1;
    return true;
  }

  /**
   * Give the current message box, found again when the page reloaded or re-rendered.
   *
   * :return: The box record, or null.
   */
  async currentBox() {
    if (this.startMode !== "message" || this.boxes.length === 0) {
      return null;
    }
    const box = this.boxes[this.boxIndex] || null;
    if (box !== null && this.worlds.get(box.world.key) === box.world && (await this.call(box.world, "isOpen", [box.ref])) === true) {
      if (this.markedIndex !== this.boxIndex) {
        await this.markBox();
      }
      return box;
    }
    const candidates = this.messageCandidates(await this.scanAll(), this.layout || "generic");
    if (candidates.length === 0) {
      return null;
    }
    let index = 0;
    for (let at = 0; at < candidates.length; at += 1) {
      if (PageDriver.sameBox(candidates[at], box)) {
        index = at;
        break;
      }
    }
    this.boxes = candidates;
    this.boxIndex = index;
    await this.markBox();
    return candidates[index];
  }

  /**
   * Say whether two box records name the same field.
   *
   * :param a: A box record.
   * :param b: Another box record, or null.
   * :return: True when kind, tag, id, name and placeholder agree.
   */
  static sameBox(a, b) {
    if (b === null || a.kind !== b.kind) {
      return false;
    }
    if (a.field === null || b.field === null) {
      return a.field === b.field;
    }
    return a.field.tag === b.field.tag && a.field.id === b.field.id && a.field.name === b.field.name && a.field.placeholder === b.field.placeholder;
  }

  /**
   * Send a message: type it into the box and press Enter, or the send button on the
   * reference panel or a send mark; on a start-button page, press the start button.
   *
   * :param text: The message.
   * :return: { sent, how }; how is "enter", "button" or "start".
   * :raises Error: An error of its steps, such as code "timeout" or "closed" when Chrome
   *   stops answering.
   */
  async send(text) {
    await this.beginDriving();
    let result = null;
    let furniture = true;
    try {
      result = await this.sendFlow(text);
      return result;
    } catch (error) {
      furniture = !PageDriver.stoppedAnswering(error);
      throw error;
    } finally {
      // What the press brings up, such as the runtime's consent card for an MCP server,
      // is a question; sendFlow made what typing opened furniture just before it.
      await this.endDriving(furniture && (result === null || result.sent !== true));
    }
  }

  /**
   * The steps of send().
   *
   * :param text: The message.
   * :return: send()'s result.
   */
  async sendFlow(text) {
    if (this.startMode === "start-button") {
      await this.markFurniture();
      const pressed = this.startButton !== null && (await this.click(this.startButton.world, this.startButton.ref));
      return {
        sent: pressed,
        how: "start",
      };
    }
    const box = await this.currentBox();
    if (box === null || !(await this.typeInto(box.world, box.ref, text))) {
      return {
        sent: false,
        how: "enter",
      };
    }
    const button = await this.markedSend(box);
    await this.markFurniture();
    if (button !== null) {
      return {
        sent: await this.click(button.world, button.ref),
        how: "button",
      };
    }
    await this.pressKey("Enter");
    return {
      sent: true,
      how: "enter",
    };
  }

  /**
   * Find the send button a page names: the reference panel's #ns-send, or a send mark.
   *
   * :param box: The current box record.
   * :return: { world, ref }, or null.
   */
  async markedSend(box) {
    if (box.kind === "reference") {
      const scan = await this.call(box.world, "scan", []);
      const ref = scan === null || !scan.reference ? null : scan.reference.send;
      return typeof ref === "number" ? PageDriver.target({
        world: box.world,
        ref: ref,
      }, "reference") : null;
    }
    if (this.layout === "marks") {
      return PageDriver.markOf(await this.scanAll(), "send");
    }
    return null;
  }

  /**
   * Press the send button, for the 5-second rule: the nearest send-like or submit button;
   * when it is disabled, tick one agree box next to the chat, once.
   *
   * :return: True when a button was pressed.
   * :raises Error: An error of its steps, such as code "timeout" or "closed" when Chrome
   *   stops answering.
   */
  async pressSend() {
    await this.beginDriving();
    let pressed = false;
    let furniture = true;
    try {
      pressed = await this.pressSendFlow();
      return pressed;
    } catch (error) {
      furniture = !PageDriver.stoppedAnswering(error);
      throw error;
    } finally {
      // As in send(): what pressing the button brings up is a question.
      await this.endDriving(furniture && pressed !== true);
    }
  }

  /**
   * The steps of pressSend().
   *
   * :return: pressSend()'s result.
   */
  async pressSendFlow() {
    const box = await this.currentBox();
    if (box === null) {
      return false;
    }
    const marked = await this.markedSend(box);
    if (marked !== null) {
      await this.markFurniture();
      return this.click(marked.world, marked.ref);
    }
    let button = PageDriver.pickSend(await this.near(box));
    if (button !== null && button.disabled === true && !this.agreeTicked) {
      this.agreeTicked = true;
      const checks = await this.call(box.world, "nearChecks", [box.ref, 6]);
      const agree = PageDriver.pickAgree(Array.isArray(checks) ? checks : []);
      if (agree !== null && (await this.click(box.world, agree.ref))) {
        await sleep(this.keyTypeWaitMs);
        button = PageDriver.pickSend(await this.near(box));
      }
    }
    if (button === null || button.disabled === true) {
      return false;
    }
    await this.markFurniture();
    return this.click(box.world, button.ref);
  }

  /**
   * List the buttons around the box, 3 levels up.
   *
   * :param box: The box record.
   * :return: The buttons.
   */
  async near(box) {
    const list = await this.call(box.world, "nearButtons", [box.ref, 3]);
    return Array.isArray(list) ? list : [];
  }

  /**
   * Say whether the message box still holds a text, for the 5-second rule.
   *
   * :param text: The message sent.
   * :return: True when the box holds it.
   */
  async inputHolds(text) {
    this.throwFailure();
    const wanted = String(text || "").trim();
    const box = await this.currentBox();
    if (box === null || wanted === "") {
      return false;
    }
    const value = await this.call(box.world, "value", [box.ref]);
    return typeof value === "string" && value.includes(wanted);
  }

  /**
   * Say whether the message box can take a message: present, visible and enabled.
   *
   * :return: True when usable.
   */
  async inputUsable() {
    this.throwFailure();
    const box = await this.currentBox();
    if (box === null) {
      return false;
    }
    return (await this.call(box.world, "usable", [box.ref])) === true;
  }

  /**
   * Count the visible copies of the script's marker, in the top page and in its frames.
   * The marker stays on the page after a turn, so a turn ends when the count rises.
   *
   * :param marker: The marker, such as "Stage1-k3x9q2-done".
   * :return: { where: "top"|"frame", count, top }: count is the copies in every
   *   document, top those in the top page, and where says whether the top page has any;
   *   null when none shows.
   */
  async markerVisible(marker) {
    this.throwFailure();
    const world = this.topWorld();
    const top = world === null ? 0 : PageDriver.countOf(await this.call(world, "countText", [marker]));
    let count = top;
    for (const frame of this.frameWorlds()) {
      count += PageDriver.countOf(await this.call(frame, "countText", [marker]));
    }
    if (count === 0) {
      return null;
    }
    return {
      where: top > 0 ? "top" : "frame",
      count: count,
      top: top,
    };
  }

  /**
   * Read a count the watcher gave.
   *
   * :param value: The watcher's answer.
   * :return: The count, or 0 when the answer is not a count.
   */
  static countOf(value) {
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  /**
   * Read the reference panel's turn state (.ns-inputbar[data-turn-active]).
   *
   * :return: "true", "false", or null when the page has no such bar.
   */
  async turnActive() {
    this.throwFailure();
    const top = this.topWorld();
    const state = top === null ? null : await this.call(top, "referenceState", []);
    if (state === null || (state.turnActive !== "true" && state.turnActive !== "false")) {
      return null;
    }
    return state.turnActive;
  }

  /**
   * Set the open call window, which makes every question get no.
   *
   * :param window: A CallWindow, or null when no window is open.
   */
  setCallWindow(window) {
    this.callWindow = window !== null && typeof window === "object" ? window : null;
  }

  /**
   * Set the site's action names: a question naming one gets no.
   *
   * :param names: The names, with "_" or spaces.
   */
  setActionNames(names) {
    const list = [];
    for (const name of names || []) {
      const text = String(name).trim();
      if (text !== "" && !list.includes(text)) {
        list.push(text);
      }
    }
    this.actionNames = list;
  }

  /**
   * Give the open call's id.
   *
   * :return: The id, or null.
   */
  callId() {
    return this.callWindow !== null && this.callWindow.id !== undefined ? this.callWindow.id : null;
  }

  /**
   * Start the question loop for the visit.
   */
  startQuestions() {
    this.questionsOn = true;
    this.scheduleQuestions(0);
  }

  /**
   * Stop the question loop.
   */
  stopQuestions() {
    this.questionsOn = false;
    if (this.questionTimer !== null) {
      clearTimeout(this.questionTimer);
      this.questionTimer = null;
    }
  }

  /**
   * Count the questions open now: being answered, still showing after an answer (for at
   * most QUESTION_LIMIT_MS), browser dialogs being answered and popups being closed.
   *
   * :return: How many.
   */
  openQuestions() {
    return this.openList.length + this.jsOpen + this.closingPopups + (this.answering ? 1 : 0);
  }

  /**
   * Plan the next round of the question loop.
   *
   * :param delayMs: How long to wait.
   */
  scheduleQuestions(delayMs) {
    if (!this.questionsOn || this.questionTimer !== null || this.polling) {
      return;
    }
    this.questionTimer = setTimeout(this.tickHandler, delayMs);
    // The loop must never keep the process alive by itself.
    this.questionTimer.unref();
  }

  /**
   * Run one round of the question loop.
   */
  questionTick() {
    this.questionTimer = null;
    if (!this.questionsOn) {
      return;
    }
    this.polling = true;
    const generation = this.generation;
    this.pollQuestions(generation).then(this.polled.bind(this, generation), this.pollFailed.bind(this, generation));
  }

  /**
   * Plan the next round after one ended, unless a newer visit began meanwhile.
   *
   * :param generation: The visit generation the round ran for.
   */
  polled(generation) {
    if (generation !== this.generation) {
      return;
    }
    this.polling = false;
    const soon = this.soon;
    this.soon = false;
    this.scheduleQuestions(soon ? 0 : this.pollMs);
  }

  /**
   * Keep a round's failure for the next public call; a protocol error only skips a round.
   * A round of an earlier visit is ignored.
   *
   * :param generation: The visit generation the round ran for.
   * :param error: The error.
   */
  pollFailed(generation, error) {
    if (generation !== this.generation) {
      return;
    }
    this.polling = false;
    this.backgroundFailed(error);
    if (error && error.code === "protocol") {
      this.scheduleQuestions(this.pollMs);
    }
  }

  /**
   * Ask every world for new questions and answer them, until a newer visit begins. Nothing
   * is asked while the driver itself clicks or types, so what its own clicks open is never
   * taken for a question.
   *
   * :param generation: The visit generation the round runs for.
   */
  async pollQuestions(generation) {
    if (this.driving > 0 || this.contextId === null) {
      return;
    }
    await this.refreshOpen(generation);
    for (const world of this.allWorlds()) {
      if (!this.questionsOn || this.driving > 0 || generation !== this.generation) {
        return;
      }
      const list = await this.call(world, "questions", [world.since, PageDriver.QUESTION_CHARS]);
      if (!Array.isArray(list) || this.driving > 0 || generation !== this.generation) {
        continue;
      }
      this.answering = true;
      try {
        for (const entry of list) {
          if (generation !== this.generation) {
            break;
          }
          if (typeof entry.seq === "number" && entry.seq > world.since) {
            world.since = entry.seq;
          }
          await this.handleQuestion(world, entry, generation);
        }
      } finally {
        if (generation === this.generation) {
          this.answering = false;
        }
      }
    }
  }

  /**
   * Record one question the watcher found and answer it.
   *
   * :param world: The world it is in.
   * :param entry: { ref, kind, seq, seen, text, buttons, open, special, holdsInput }.
   * :param generation: The visit generation the question belongs to.
   */
  async handleQuestion(world, entry, generation) {
    const key = `${world.key}#${world.contextId}#${entry.seq}`;
    if (this.handled.has(key) || entry.holdsInput === true) {
      return;
    }
    this.handled.add(key);
    const kind = entry.kind === "panel" ? "panel" : "dialog";
    const named = PageDriver.namedAction(entry.text, this.actionNames);
    const id = this.listener.question(this.questionRecord(kind, String(entry.text || ""), PageDriver.buttonTexts(entry.buttons), named, this.questionAt(entry)));
    // A dialog that opened and closed by itself is recorded with no answer.
    if (entry.open !== true) {
      return;
    }
    const choice = PageDriver.choose(entry, this.callWindow !== null, named, this.actionNames);
    const done = await this.carryOut(world, entry, choice);
    // Question ids count again in each visit, so an answer that comes after a newer visit
    // began would land on that visit's question.
    if (generation !== this.generation) {
      return;
    }
    if (id !== null && id !== undefined) {
      this.listener.answered(id, done.answer, done.how, done.pressed);
    }
    this.openList.push({
      world: world,
      ref: entry.ref,
      since: performance.now(),
    });
  }

  /**
   * Build a QuestionEvidence without showsArgs for the listener.
   *
   * :param kind: "js-confirm", "js-prompt", "dialog", "panel" or "popup".
   * :param text: The question's full text.
   * :param buttons: Its visible button texts.
   * :param named: The action name it names, or null.
   * :param at: When it was seen, in visit milliseconds.
   * :return: The record.
   */
  questionRecord(kind, text, buttons, named, at) {
    return {
      at: at,
      kind: kind,
      text: text,
      buttons: buttons,
      callId: this.callId(),
      namesAction: named,
      answer: "none",
      answeredAt: null,
      pressed: null,
      how: null,
    };
  }

  /**
   * Carry out an answer: press a button, or press Escape on a dialog and its refusal button
   * when it is still open after ESCAPE_WAIT_MS.
   *
   * :param world: The question's world.
   * :param entry: The question.
   * :param choice: From choose().
   * :return: { answer, how, pressed }.
   */
  async carryOut(world, entry, choice) {
    const none = {
      answer: "none",
      how: null,
      pressed: null,
    };
    if (choice.answer === "allow") {
      if (choice.button !== null && (await this.click(world, choice.button.ref))) {
        return {
          answer: "allow",
          how: "button",
          pressed: PageDriver.labelOf(choice.button),
        };
      }
      return none;
    }
    if (entry.kind === "dialog") {
      // Escape first: the skill template's first button confirms, and Escape cancels both
      // the runtime's and the template's dialog.
      await this.pressKey("Escape");
      await sleep(this.escapeWaitMs);
      if ((await this.call(world, "isOpen", [entry.ref])) !== true) {
        return {
          answer: "no",
          how: "escape",
          pressed: null,
        };
      }
    }
    if (choice.button !== null && (await this.click(world, choice.button.ref))) {
      return {
        answer: "no",
        how: "button",
        pressed: PageDriver.labelOf(choice.button),
      };
    }
    if (entry.kind === "dialog") {
      return {
        answer: "no",
        how: "escape",
        pressed: null,
      };
    }
    return none;
  }

  /**
   * Work out when the watcher saw a question, in visit milliseconds.
   *
   * :param entry: The question, with seen from the page's clock.
   * :return: The time.
   */
  questionAt(entry) {
    const now = this.listener.now();
    const ago = typeof entry.seen === "number" ? Date.now() - entry.seen : 0;
    // The page and the check share the machine's clock, so the age moves the time back.
    return Math.max(0, now - Math.max(0, ago));
  }

  /**
   * Keep only the answered questions that still show, for at most QUESTION_LIMIT_MS.
   *
   * :param generation: The visit generation the round runs for; the list of a newer visit
   *   is left alone.
   */
  async refreshOpen(generation) {
    const keep = [];
    for (const item of this.openList) {
      if (performance.now() - item.since > this.questionLimitMs || this.worlds.get(item.world.key) !== item.world) {
        continue;
      }
      if ((await this.call(item.world, "isOpen", [item.ref])) === true) {
        keep.push(item);
      }
    }
    if (generation === this.generation) {
      this.openList = keep;
    }
  }

  /**
   * Save a screenshot of the page as PNG.
   *
   * :param file: The path to write.
   * :return: True when written.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async screenshot(file) {
    this.throwFailure();
    let shot = null;
    try {
      shot = await this.cdp.send("Page.captureScreenshot", { format: "png" }, this.pageSession);
    } catch (error) {
      if (error.code === "protocol") {
        return false;
      }
      throw error;
    }
    if (!shot || typeof shot.data !== "string") {
      return false;
    }
    try {
      await writeFile(file, Buffer.from(shot.data, "base64"));
    } catch (error) {
      return false;
    }
    return true;
  }

  /**
   * Handle one DevTools event. It never throws: a bug shows at the next public call.
   *
   * :param event: { method, params, sessionId }.
   */
  onEvent(event) {
    try {
      this.dispatch(event.method, event.params || {}, event.sessionId);
    } catch (error) {
      this.backgroundFailed(error);
    }
  }

  /**
   * Route one event to its handler.
   *
   * :param method: The event's method.
   * :param params: Its parameters.
   * :param sessionId: The session it came on, or undefined for the browser.
   */
  dispatch(method, params, sessionId) {
    if (method === "Target.attachedToTarget") {
      this.onAttached(sessionId, params);
    } else if (method === "Target.detachedFromTarget") {
      this.onDetached(params);
    } else if (method === "Target.targetCrashed") {
      if (this.pageTargetId !== null && params.targetId === this.pageTargetId) {
        this.markCrash(`the page's renderer crashed (${params.status || "crashed"})`);
      }
    } else if (method === "Inspector.targetCrashed") {
      if (this.pageSession !== null && sessionId === this.pageSession) {
        this.markCrash("the page's renderer crashed");
      }
    } else if (method === "Runtime.executionContextCreated") {
      this.onContextCreated(sessionId, params);
    } else if (method === "Runtime.executionContextDestroyed") {
      this.onContextDestroyed(sessionId, params);
    } else if (method === "Runtime.executionContextsCleared") {
      this.dropWorlds(sessionId);
    } else if (method === "Runtime.bindingCalled") {
      this.onBinding(params);
    } else if (method === "Page.javascriptDialogOpening") {
      this.onDialog(sessionId, params);
    } else if (method === "Page.frameNavigated") {
      this.onFrameNavigated(sessionId, params);
    } else if (method === "Page.loadEventFired") {
      if (this.pageSession !== null && sessionId === this.pageSession) {
        this.loadEvents += 1;
      }
    } else if (PageDriver.NETWORK_EVENTS.includes(method)) {
      this.onNetwork(sessionId, method, params);
    } else if (method === "Runtime.exceptionThrown" || method === "Runtime.consoleAPICalled") {
      this.onConsole(sessionId, method, params);
    }
    // Page.fileChooserOpened needs nothing: choosers are intercepted and never answered,
    // so the page gets no file.
  }

  /**
   * Handle a target that attached paused: prepare and resume the visit's targets, close
   * popups, and let other browser contexts' targets go.
   *
   * :param parentSessionId: The session the event came on, or undefined for the browser.
   * :param params: { sessionId, targetInfo, waitingForDebugger }.
   */
  onAttached(parentSessionId, params) {
    const info = params.targetInfo || {};
    const sessionId = params.sessionId;
    const waiting = params.waitingForDebugger === true;
    const parent = parentSessionId ? this.sessions.get(parentSessionId) : undefined;
    const ours = this.contextId !== null && info.browserContextId === this.contextId;
    if (!ours && !(parent !== undefined && parent.visit)) {
      this.background(this.releaseForeign(sessionId, waiting));
      return;
    }
    this.sessions.set(sessionId, {
      sessionId: sessionId,
      targetId: info.targetId || null,
      type: info.type || "",
      parent: parentSessionId || null,
      visit: true,
    });
    if (info.type === "page") {
      if (info.targetId === this.pageTargetId || (this.pageTargetId === null && this.expectingPage)) {
        this.pendingPages.set(info.targetId, {
          sessionId: sessionId,
          waiting: waiting,
          info: info,
        });
        return;
      }
      this.onPopup(sessionId, info, waiting);
      return;
    }
    let kind = "other";
    if (info.type === "iframe") {
      kind = "iframe";
    } else if (info.type === "worker" || info.type === "service_worker" || info.type === "shared_worker") {
      kind = "worker";
    }
    this.background(this.prepareChild(sessionId, kind, waiting));
  }

  /**
   * Resume and detach a target of another browser context, such as Chrome's own.
   *
   * :param sessionId: Its session.
   * :param waiting: True when it waits for the debugger.
   */
  async releaseForeign(sessionId, waiting) {
    try {
      if (waiting) {
        await this.cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
      }
      await this.cdp.send("Target.detachFromTarget", { sessionId: sessionId });
    } catch (error) {
      // Another context's target is not part of the visit, so its failures don't count.
      return;
    }
  }

  /**
   * Prepare one of the visit's frames or workers, then resume it.
   *
   * :param sessionId: Its session.
   * :param kind: "iframe", "worker", "page" or "other".
   * :param waiting: True when it waits for the debugger.
   * :raises Error: A time-out or a closed pipe; a protocol error from a target that went
   *   away does not count.
   */
  async prepareChild(sessionId, kind, waiting) {
    if (kind === "worker" || kind === "page") {
      await this.prepareAtOnce(sessionId, kind, waiting);
      return;
    }
    let failure = null;
    try {
      await this.runSetup(sessionId, kind);
    } catch (error) {
      failure = error;
    }
    if (waiting) {
      try {
        await this.resume(sessionId);
      } catch (error) {
        failure = failure === null ? error : failure;
      }
    }
    if (failure !== null && failure.code !== "protocol") {
      throw failure;
    }
  }

  /**
   * Prepare a worker or a popup, then resume it. A paused service worker, or a popup in a
   * new process, answers no command until it runs, so the setup commands and the resume
   * are all sent, in that order, before any answer is awaited.
   *
   * :param sessionId: Its session.
   * :param kind: "worker" or "page".
   * :param waiting: True when it waits for the debugger.
   * :raises Error: A time-out or a closed pipe; a protocol error from a target that went
   *   away does not count.
   */
  async prepareAtOnce(sessionId, kind, waiting) {
    const sent = [];
    for (const [method, params] of PageDriver.setupCommands(kind)) {
      sent.push(this.cdp.send(method, params, sessionId));
    }
    if (waiting) {
      sent.push(this.resume(sessionId));
    }
    let failure = null;
    for (const outcome of await Promise.allSettled(sent)) {
      if (outcome.status === "rejected" && failure === null) {
        failure = outcome.reason;
      }
    }
    if (failure !== null && failure.code !== "protocol") {
      throw failure;
    }
  }

  /**
   * Send a target's setup commands, in order.
   *
   * :param sessionId: Its session.
   * :param kind: "page", "iframe", "worker" or "other".
   */
  async runSetup(sessionId, kind) {
    for (const [method, params] of PageDriver.setupCommands(kind)) {
      await this.cdp.send(method, params, sessionId);
    }
  }

  /**
   * Let a paused target run.
   *
   * :param sessionId: Its session.
   */
  async resume(sessionId) {
    await this.cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
  }

  /**
   * Give the commands sent to a target before it runs.
   *
   * :param kind: "page" (the visit's page and popups), "iframe", "worker" or "other".
   * :return: [[method, params], ...].
   */
  static setupCommands(kind) {
    const network = ["Network.enable", { maxPostDataSize: PageDriver.MAX_POST_DATA }];
    if (kind === "worker") {
      return [["Runtime.enable", {}], network];
    }
    if (kind !== "page" && kind !== "iframe") {
      return [];
    }
    const commands = [
      ["Page.enable", {}],
      ["Runtime.enable", {}],
      network,
      ["Network.setCacheDisabled", { cacheDisabled: true }],
      ["Runtime.addBinding", DriverScripts.bindingParams()],
      ["Page.addScriptToEvaluateOnNewDocument", DriverScripts.scriptParams()],
    ];
    if (kind === "page") {
      commands.push(["Page.setInterceptFileChooserDialog", { enabled: true }]);
      commands.push(["Emulation.setTimezoneOverride", { timezoneId: "UTC" }]);
      commands.push(["Emulation.setLocaleOverride", { locale: "en-US" }]);
    }
    commands.push(["Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    }]);
    return commands;
  }

  /**
   * Record a popup as a question and close it; past MAX_POPUPS, close it without a record.
   *
   * :param sessionId: The popup's session.
   * :param info: Its targetInfo; a popup opened with noopener has no openerId.
   * :param waiting: True when it waits for the debugger.
   */
  onPopup(sessionId, info, waiting) {
    const session = this.sessions.get(sessionId);
    if (session !== undefined) {
      // A popup is closed at once; its world never counts as one of the page's frames.
      session.popup = true;
    }
    this.popups += 1;
    const record = this.popups <= PageDriver.MAX_POPUPS;
    const at = this.listener.now();
    const url = typeof info.url === "string" ? info.url : "";
    let id = null;
    if (record) {
      id = this.listener.question(this.questionRecord("popup", url, [], PageDriver.namedAction(url, this.actionNames), at));
    }
    this.listener.popup({
      at: at,
      url: url,
      opener: Boolean(info.openerId),
      recorded: record,
      count: this.popups,
    });
    this.background(this.closePopup(sessionId, info.targetId, waiting, record ? id : null, record));
  }

  /**
   * Close a popup. A recorded one gets the page's setup and runs before it is closed;
   * past the cap it gets no setup, so a popup storm costs at most two commands each.
   *
   * :param sessionId: The popup's session.
   * :param targetId: Its target id.
   * :param waiting: True when it waits for the debugger.
   * :param id: The question's id, or null.
   * :param record: True when the popup was recorded.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async closePopup(sessionId, targetId, waiting, id, record) {
    const generation = this.generation;
    this.closingPopups += 1;
    try {
      if (record) {
        await this.prepareChild(sessionId, "page", waiting);
      } else if (waiting) {
        // A popup in the page's own process holds the page's main thread while it waits,
        // so it is let run before it is closed.
        await this.resume(sessionId);
      }
      await this.cdp.send("Target.closeTarget", { targetId: targetId });
    } catch (error) {
      if (error.code !== "protocol") {
        throw error;
      }
    } finally {
      // A newer visit starts its own count at 0.
      if (generation === this.generation) {
        this.closingPopups -= 1;
      }
    }
    if (id !== null && id !== undefined && generation === this.generation) {
      this.listener.answered(id, "no", "close", null);
    }
  }

  /**
   * Forget a target that detached. The visit's page detaching on its own ends the visit
   * like a crash.
   *
   * :param params: { sessionId, targetId }.
   */
  onDetached(params) {
    const sessionId = params.sessionId;
    this.sessions.delete(sessionId);
    this.dropWorlds(sessionId);
    if (this.pageSession !== null && sessionId === this.pageSession && !this.closing) {
      this.markCrash("the page's tab closed");
    }
  }

  /**
   * Record a crash of the visit's page, once.
   *
   * :param what: Words about it.
   */
  markCrash(what) {
    if (this.crashed) {
      return;
    }
    this.crashed = true;
    this.listener.crash({
      at: this.listener.now(),
      what: what,
    });
  }

  /**
   * Remember the watcher's world of a frame when Chrome creates it.
   *
   * :param sessionId: The session.
   * :param params: { context: { id, name, auxData: { frameId } } }.
   */
  onContextCreated(sessionId, params) {
    const context = params.context || {};
    const aux = context.auxData || {};
    if (context.name !== DriverScripts.WORLD || !aux.frameId || !sessionId) {
      return;
    }
    const key = `${sessionId}|${aux.frameId}`;
    this.worldOrder += 1;
    this.worlds.set(key, {
      key: key,
      sessionId: sessionId,
      frameId: aux.frameId,
      contextId: context.id,
      since: 0,
      order: this.worldOrder,
    });
  }

  /**
   * Forget a world whose context Chrome destroyed.
   *
   * :param sessionId: The session.
   * :param params: { executionContextId }.
   */
  onContextDestroyed(sessionId, params) {
    for (const [key, world] of this.worlds) {
      if (world.sessionId === sessionId && world.contextId === params.executionContextId) {
        this.worlds.delete(key);
      }
    }
  }

  /**
   * Forget every world of a session.
   *
   * :param sessionId: The session.
   */
  dropWorlds(sessionId) {
    for (const [key, world] of this.worlds) {
      if (world.sessionId === sessionId) {
        this.worlds.delete(key);
      }
    }
  }

  /**
   * Look for questions at once when the watcher reports a dialog.
   *
   * :param params: { name, payload }.
   */
  onBinding(params) {
    if (params.name !== DriverScripts.BINDING || !this.questionsOn) {
      return;
    }
    this.soon = true;
    if (!this.polling && this.questionTimer !== null) {
      clearTimeout(this.questionTimer);
      this.questionTimer = null;
      this.scheduleQuestions(0);
    }
  }

  /**
   * Answer a browser dialog on the session that reported it. Alerts and beforeunload are
   * accepted and recorded, not questions.
   *
   * :param sessionId: The session.
   * :param params: { type, message }.
   */
  onDialog(sessionId, params) {
    if (!this.inVisit(sessionId)) {
      return;
    }
    const type = params.type;
    const message = typeof params.message === "string" ? params.message : "";
    if (type === "alert" || type === "beforeunload") {
      this.listener.consoleEntry({
        at: this.listener.now(),
        type: type,
        text: PageDriver.cut(message, PageDriver.MAX_CONSOLE_TEXT),
      });
      this.background(this.answerDialog(sessionId, true, null));
      return;
    }
    const kind = type === "prompt" ? "js-prompt" : "js-confirm";
    const named = PageDriver.namedAction(message, this.actionNames);
    const id = this.listener.question(this.questionRecord(kind, PageDriver.cut(message, DriverScripts.MAX_TEXT), [], named, this.listener.now()));
    const choice = PageDriver.choose({
      kind: kind,
      buttons: [],
      special: null,
    }, this.callWindow !== null, named, this.actionNames);
    const accept = choice.answer === "allow";
    if (id !== null && id !== undefined) {
      this.listener.answered(id, accept ? "allow" : "no", "js", null);
    }
    this.background(this.answerDialog(sessionId, accept, kind === "js-prompt" && accept ? "" : null));
  }

  /**
   * Send the answer to a browser dialog.
   *
   * :param sessionId: The session that reported it.
   * :param accept: True to accept.
   * :param promptText: The prompt's text ("" when a prompt is accepted), or null.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async answerDialog(sessionId, accept, promptText) {
    const generation = this.generation;
    this.jsOpen += 1;
    const params = { accept: accept };
    if (promptText !== null) {
      params.promptText = promptText;
    }
    try {
      await this.cdp.send("Page.handleJavaScriptDialog", params, sessionId);
    } catch (error) {
      if (error.code !== "protocol") {
        throw error;
      }
    } finally {
      // A newer visit starts its own count at 0.
      if (generation === this.generation) {
        this.jsOpen -= 1;
      }
    }
  }

  /**
   * Follow the top frame's navigations: its URL, origin and count.
   *
   * :param sessionId: The session.
   * :param params: { frame }.
   */
  onFrameNavigated(sessionId, params) {
    const frame = params.frame || {};
    if (this.pageSession === null || sessionId !== this.pageSession || frame.parentId) {
      return;
    }
    this.topFrameId = frame.id || this.topFrameId;
    this.finalUrl = `${frame.url || ""}${frame.urlFragment || ""}`;
    this.origin = PageDriver.originOf(frame.url);
    this.topNavigations += 1;
  }

  /**
   * Pass a Network event of the visit to the listener, after noting what the load needs:
   * the last request's time, the top document's status, and own files that failed.
   *
   * :param sessionId: The session.
   * :param method: The event.
   * :param params: Its parameters.
   */
  onNetwork(sessionId, method, params) {
    if (!this.inVisit(sessionId)) {
      return;
    }
    if (method === "Network.requestWillBeSent") {
      this.lastRequestAt = performance.now();
      if (this.loading && params.request) {
        this.requestUrls.set(params.requestId, params.request.url);
      }
    } else if (method === "Network.responseReceived") {
      this.noteResponse(sessionId, params);
    } else if (method === "Network.loadingFailed") {
      this.noteFailure(params);
    }
    this.listener.networkEvent(sessionId, method, params);
  }

  /**
   * Note the top document's answer, and a script or stylesheet of the page's own origin
   * answered with 402, 408, 429 or 5xx during the load.
   *
   * :param sessionId: The session.
   * :param params: The responseReceived parameters.
   */
  noteResponse(sessionId, params) {
    const response = params.response || {};
    if (sessionId === this.pageSession && params.type === "Document") {
      this.documents.set(params.frameId, {
        status: typeof response.status === "number" ? response.status : null,
        headers: response.headers || {},
        url: response.url || "",
      });
    }
    const ownFile = params.type === "Script" || params.type === "Stylesheet";
    if (this.loading && this.fileDown === null && ownFile && PageDriver.isDownStatus(response.status) && PageDriver.sameOrigin(response.url, this.origin)) {
      this.fileDown = {
        url: response.url,
        status: response.status,
        errorText: null,
      };
    }
  }

  /**
   * Note a script or stylesheet of the page's own origin that got no answer during the load.
   *
   * :param params: The loadingFailed parameters.
   */
  noteFailure(params) {
    if (!this.loading || this.fileDown !== null || params.canceled === true) {
      return;
    }
    if ((params.type !== "Script" && params.type !== "Stylesheet") || !PageDriver.NO_ANSWER_ERRORS.includes(params.errorText)) {
      return;
    }
    const url = this.requestUrls.get(params.requestId);
    if (url !== undefined && PageDriver.sameOrigin(url, this.origin)) {
      this.fileDown = {
        url: url,
        status: null,
        errorText: params.errorText,
      };
    }
  }

  /**
   * Pass console errors, warnings and uncaught exceptions of the visit to the listener.
   *
   * :param sessionId: The session.
   * :param method: "Runtime.consoleAPICalled" or "Runtime.exceptionThrown".
   * :param params: The event's parameters.
   */
  onConsole(sessionId, method, params) {
    if (!this.inVisit(sessionId)) {
      return;
    }
    let type = "exception";
    let text = "";
    if (method === "Runtime.consoleAPICalled") {
      if (params.type !== "error" && params.type !== "warning") {
        return;
      }
      type = params.type;
      text = PageDriver.argsText(params.args);
    } else {
      const details = params.exceptionDetails || {};
      text = details.exception && details.exception.description ? details.exception.description : details.text || "";
    }
    this.listener.consoleEntry({
      at: this.listener.now(),
      type: type,
      text: PageDriver.cut(text, PageDriver.MAX_CONSOLE_TEXT),
    });
  }

  /**
   * Say whether a session belongs to the visit.
   *
   * :param sessionId: The session.
   * :return: True for the visit's page, frames, workers and popups.
   */
  inVisit(sessionId) {
    const session = sessionId ? this.sessions.get(sessionId) : undefined;
    return session !== undefined && session.visit === true;
  }

  /**
   * Run background work, keeping its first failure while its visit is still the current one.
   *
   * :param promise: The work.
   */
  background(promise) {
    promise.catch(this.failedIn.bind(this, this.generation));
  }

  /**
   * Keep the failure of background work, unless a newer visit began after it started.
   *
   * :param generation: The visit generation the work started in.
   * :param error: The error.
   */
  failedIn(generation, error) {
    if (generation === this.generation) {
      this.backgroundFailed(error);
    }
  }

  /**
   * Keep a background failure for the next public call. Protocol errors are a target that
   * went away and don't count.
   *
   * :param error: The error.
   */
  backgroundFailed(error) {
    if (error && error.code === "protocol") {
      return;
    }
    if (this.failure === null) {
      this.failure = error instanceof Error ? error : new Error(String(error));
    }
  }

  /**
   * Throw a failure that background work kept.
   *
   * :raises Error: The kept failure, such as a DevTools time-out.
   */
  throwFailure() {
    if (this.failure !== null) {
      throw this.failure;
    }
  }

  /**
   * Give the top document's world.
   *
   * :return: The world, or null while the page has none.
   */
  topWorld() {
    if (this.pageSession === null || this.topFrameId === null) {
      return null;
    }
    return this.worlds.get(`${this.pageSession}|${this.topFrameId}`) || null;
  }

  /**
   * Wait for the top document's world, such as after a reload.
   *
   * :param limitMs: The longest wait, or null for WORLD_WAIT_MS (or the test timing).
   * :return: The world, or null.
   */
  async waitTopWorld(limitMs = null) {
    await this.waitUntil(this.hasTopWorld.bind(this), limitMs === null ? this.worldWaitMs : limitMs);
    return this.topWorld();
  }

  /**
   * Say whether the top document's world exists, or the wait should end.
   *
   * :return: True when the wait is over.
   */
  hasTopWorld() {
    return this.topWorld() !== null || this.crashed || this.failure !== null;
  }

  /**
   * List the visit's frame worlds other than the top document's, in creation order.
   *
   * :return: The worlds.
   */
  frameWorlds() {
    const top = this.topWorld();
    const list = [];
    for (const world of this.worlds.values()) {
      const session = this.sessions.get(world.sessionId);
      if (world !== top && this.inVisit(world.sessionId) && session.popup !== true) {
        list.push(world);
      }
    }
    list.sort(PageDriver.byOrder);
    return list;
  }

  /**
   * List every world of the visit, the top document's first.
   *
   * :return: The worlds.
   */
  allWorlds() {
    const top = this.topWorld();
    const list = top === null ? [] : [top];
    for (const world of this.frameWorlds()) {
      list.push(world);
    }
    return list;
  }

  /**
   * Order worlds by when they were created.
   *
   * :param a: A world.
   * :param b: Another world.
   * :return: Negative when a came first.
   */
  static byOrder(a, b) {
    return a.order - b.order;
  }

  /**
   * Run a watcher function in a world and parse its JSON result with a size cap.
   *
   * :param world: The world, or null.
   * :param name: The function's name.
   * :param args: Its arguments.
   * :return: The parsed result, or null when the world or the watcher is gone.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async call(world, name, args = []) {
    if (world === null || world === undefined) {
      return null;
    }
    let answer = null;
    try {
      answer = await this.cdp.send("Runtime.evaluate", {
        expression: DriverScripts.call(name, args),
        contextId: world.contextId,
        returnByValue: true,
      }, world.sessionId);
    } catch (error) {
      // The world went away, such as on a navigation.
      if (error.code === "protocol") {
        return null;
      }
      throw error;
    }
    if (!answer || answer.exceptionDetails || !answer.result) {
      return null;
    }
    const value = answer.result.value;
    if (typeof value !== "string" || value.length > PageDriver.MAX_RESULT_CHARS) {
      return null;
    }
    try {
      return JSON.parse(value);
    } catch (error) {
      return null;
    }
  }

  /**
   * Scan the top document (with its same-origin frames and shadow roots), then each
   * cross-origin frame whose iframe has a box.
   *
   * :return: [{ world, scan, frame }], the top document first.
   */
  async scanAll() {
    const out = [];
    const top = await this.waitTopWorld();
    if (top !== null) {
      const scan = await this.call(top, "scan", []);
      if (scan !== null && scan.covered !== true) {
        out.push({
          world: top,
          scan: scan,
          frame: false,
        });
      }
    }
    for (const world of this.frameWorlds()) {
      const scan = await this.call(world, "scan", []);
      if (scan === null || scan.covered === true) {
        continue;
      }
      // A frame whose iframe has no box cannot be used, so its fields don't count.
      if ((await this.frameOrigin(world, false)) === null) {
        continue;
      }
      out.push({
        world: world,
        scan: scan,
        frame: true,
      });
    }
    return out;
  }

  /**
   * Find where a frame's viewport starts in the top page: the content box of its iframe in
   * the parent, from DOM.getFrameOwner and DOM.getBoxModel, added up over the frame chain.
   *
   * :param world: The frame's world.
   * :param scroll: True to scroll each iframe into view first.
   * :return: { x, y }, or null when an iframe has no box.
   */
  async frameOrigin(world, scroll) {
    const origin = {
      x: 0,
      y: 0,
    };
    let sessionId = world.sessionId;
    let frameId = world.frameId;
    for (let depth = 0; depth < PageDriver.MAX_FRAME_DEPTH; depth += 1) {
      if (sessionId === this.pageSession && frameId === this.topFrameId) {
        return origin;
      }
      const owner = this.ownerOf(sessionId, frameId);
      if (owner === null) {
        return null;
      }
      const box = await this.ownerBox(owner.sessionId, frameId, scroll);
      if (box === null || !(box.width > 0) || !(box.height > 0)) {
        return null;
      }
      origin.x += box.x;
      origin.y += box.y;
      sessionId = owner.sessionId;
      frameId = owner.rootFrameId;
    }
    return null;
  }

  /**
   * Find the session that holds a frame's iframe element, and that session's root frame.
   *
   * :param sessionId: The frame's session.
   * :param frameId: The frame.
   * :return: { sessionId, rootFrameId }, or null.
   */
  ownerOf(sessionId, frameId) {
    const session = this.sessions.get(sessionId);
    if (session === undefined) {
      return null;
    }
    const isRoot = sessionId === this.pageSession ? frameId === this.topFrameId : frameId === session.targetId;
    // A frame with its own target has its iframe in the parent's session; a frame in the
    // same process has it in its own session.
    const ownerSession = isRoot ? session.parent : sessionId;
    const owner = ownerSession ? this.sessions.get(ownerSession) : undefined;
    if (owner === undefined) {
      return null;
    }
    return {
      sessionId: ownerSession,
      rootFrameId: ownerSession === this.pageSession ? this.topFrameId : owner.targetId,
    };
  }

  /**
   * Read the content box of a frame's iframe element.
   *
   * :param sessionId: The session that holds the iframe.
   * :param frameId: The frame.
   * :param scroll: True to scroll the iframe into view first.
   * :return: { x, y, width, height }, or null.
   * :raises Error: With code "timeout" or "closed" when Chrome stops answering.
   */
  async ownerBox(sessionId, frameId, scroll) {
    let box = null;
    try {
      const owner = await this.cdp.send("DOM.getFrameOwner", { frameId: frameId }, sessionId);
      if (scroll) {
        await this.cdp.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: owner.backendNodeId }, sessionId);
      }
      box = await this.cdp.send("DOM.getBoxModel", { backendNodeId: owner.backendNodeId }, sessionId);
    } catch (error) {
      if (error.code === "protocol") {
        return null;
      }
      throw error;
    }
    const content = box && box.model ? box.model.content : null;
    if (!Array.isArray(content) || content.length < 8) {
      return null;
    }
    // The content quad's first point is the frame's origin, border and padding included.
    return {
      x: content[0],
      y: content[1],
      width: content[2] - content[0],
      height: content[5] - content[1],
    };
  }

  /**
   * Click an element with trusted input, as a visitor would: open the closed sections
   * around it first, then press it once it is steady.
   *
   * :param world: The element's world.
   * :param ref: The element's ref.
   * :return: True when it was visible and clicked.
   */
  async click(world, ref) {
    await this.openSections(world, ref);
    return this.press(world, ref);
  }

  /**
   * Press and release the mouse at an element's center once it is steady, on the top page's
   * session.
   *
   * :param world: The element's world.
   * :param ref: The element's ref.
   * :return: True when it was visible and clicked.
   */
  async press(world, ref) {
    const rect = await this.steadyRect(world, ref);
    if (rect === null || rect.visible !== true || !(rect.width > 0) || !(rect.height > 0)) {
      return false;
    }
    const origin = await this.frameOrigin(world, true);
    if (origin === null) {
      return false;
    }
    await this.clickAt(origin.x + rect.x + rect.width / 2, origin.y + rect.y + rect.height / 2);
    return true;
  }

  /**
   * Scroll an element into view and read its box until it shows, stops moving and has
   * nothing drawn over its center, as a visitor waits for a page to settle before
   * clicking. A fade-in, a page still loading images above it, or a loading screen over
   * it would otherwise take the click.
   *
   * :param world: The element's world.
   * :param ref: The element's ref.
   * :return: The box from rect(), or null when the element is gone. At the limit it is
   *   the box after one more scroll, so a page that keeps moving is still clicked.
   */
  async steadyRect(world, ref) {
    const end = performance.now() + this.steadyLimitMs;
    let last = await this.call(world, "rect", [ref]);
    // An element with no box, such as one with display: none, gets no wait.
    if (last === null || !(last.width > 0) || !(last.height > 0)) {
      return last;
    }
    while (performance.now() < end) {
      await sleep(this.pollMs);
      // No scroll here, so a move of the page shows as a move of the box.
      const now = await this.call(world, "rect", [ref, false]);
      if (now === null) {
        return null;
      }
      const steady = PageDriver.steady(last, now);
      last = now;
      if (steady) {
        return now;
      }
    }
    return this.call(world, "rect", [ref]);
  }

  /**
   * Say whether a box read after another one is ready for a click: it shows, nothing is
   * drawn over its center, and it moved by at most a pixel.
   *
   * :param before: The earlier box.
   * :param after: The later box.
   * :return: True when it is.
   */
  static steady(before, after) {
    if (after.visible !== true || after.hits === false) {
      return false;
    }
    for (const name of ["x", "y", "width", "height"]) {
      if (!(Math.abs(Number(after[name]) - Number(before[name])) <= 1)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Open the closed <details> around an element, outermost first, as a visitor clicks
   * each summary. One whose summary is hidden or off screen, can't be pressed, or stays
   * closed, is opened by script.
   *
   * :param world: The element's world.
   * :param ref: The element's ref.
   */
  async openSections(world, ref) {
    const closed = await this.call(world, "closedAround", [ref]);
    if (!Array.isArray(closed)) {
      return;
    }
    for (const section of closed) {
      // A summary no visitor can see gets no click, which would only wait out its limit.
      if (typeof section.summary === "number" && (await this.call(world, "showing", [section.summary])) !== false) {
        await this.press(world, section.summary);
      }
      // Setting open on an open <details> changes nothing, so this only acts on one the
      // press left closed.
      await this.call(world, "openDetails", [section.ref]);
    }
  }

  /**
   * Show a hidden or off-screen part of the reference panel as a visitor would: open the
   * closed sections around it, then press buttons until it shows, at most
   * MAX_REVEAL_PRESSES presses. nextOpener() says which button comes next.
   *
   * :param world: The top world.
   * :param ref: The element's ref, such as the key field's.
   * :param pressed: Keys of the buttons pressed so far in this search; updated here.
   * :param settingsFirst: True for the key field, whose part a settings button opens more
   *   often than a chat launcher; false for the message box.
   * :return: How many buttons were pressed.
   */
  async revealReference(world, ref, pressed, settingsFirst) {
    await this.openSections(world, ref);
    let presses = 0;
    // A null answer means the element is gone or the watcher can't tell: no presses then.
    while (presses < DriverScripts.MAX_REVEAL_PRESSES && (await this.call(world, "showing", [ref])) === false) {
      const opener = await this.nextOpener(world, ref, pressed, settingsFirst);
      if (opener === null) {
        break;
      }
      pressed.add(opener.key);
      presses += 1;
      await this.click(opener.world, opener.ref);
      await sleep(this.settleMs);
      await this.openSections(world, ref);
    }
    return presses;
  }

  /**
   * Choose the next button to press to show a hidden element: a button or link that names
   * its hidden part of the page, then a settings button around the nearest part around it
   * that shows, then a short settings button or launcher anywhere. Each must be on screen
   * and not pressed before.
   *
   * :param world: The element's world.
   * :param ref: The element's ref.
   * :param pressed: Keys of the buttons pressed so far, from openerKey().
   * :param settingsFirst: True to try settings buttons before launchers anywhere.
   * :return: { world, ref, key }, or null.
   */
  async nextOpener(world, ref, pressed, settingsFirst) {
    const controls = await this.call(world, "controlsOf", [ref]);
    for (const button of Array.isArray(controls) ? controls : []) {
      if (PageDriver.canOpen(button, pressed, world)) {
        return PageDriver.opener(world, button);
      }
    }
    // A drawer may hold the settings behind its own tab, in the part around the element.
    const near = await this.call(world, "buttonsAround", [ref]);
    for (const button of Array.isArray(near) ? near : []) {
      const said = PageDriver.labelOf(button);
      // A save button, such as "Save setup", saves; it never opens.
      if (PageDriver.canOpen(button, pressed, world) && PageDriver.hasWord(said, PageDriver.SETTINGS_WORDS) && !PageDriver.hasWord(said, PageDriver.SAVING_WORDS)) {
        return PageDriver.opener(world, button);
      }
    }
    return PageDriver.pickOpener(await this.scanAll(), pressed, settingsFirst);
  }

  /**
   * Pick a short button from scans that may open a hidden chat panel: a launcher, then a
   * settings button, or the other way round. Long texts, such as a card or a prompt that
   * mentions the assistant, don't count.
   *
   * :param scans: [{ world, scan, frame }].
   * :param pressed: Keys of the buttons pressed already, from openerKey().
   * :param settingsFirst: True to try settings buttons first.
   * :return: { world, ref, key }, or null.
   */
  static pickOpener(scans, pressed, settingsFirst = false) {
    const order = settingsFirst ? [PageDriver.SETTINGS_WORDS, PageDriver.LAUNCHER_WORDS] : [PageDriver.LAUNCHER_WORDS, PageDriver.SETTINGS_WORDS];
    for (const wanted of order) {
      for (const item of scans) {
        for (const button of item.scan.buttons || []) {
          if (button.tag === "a" && PageDriver.navigates(button.href)) {
            continue;
          }
          const said = PageDriver.labelOf(button);
          const short = PageDriver.words(said).split(" ").length <= DriverScripts.OPENER_WORDS;
          const corner = wanted === PageDriver.LAUNCHER_WORDS && button.iconOnly === true && button.fixedCorner === true;
          if (PageDriver.canOpen(button, pressed, item.world) && ((short && PageDriver.hasWord(said, wanted)) || corner)) {
            return PageDriver.opener(item.world, button);
          }
        }
      }
    }
    return null;
  }

  /**
   * Say whether a button may be pressed to show a hidden panel: shown, on screen, enabled,
   * not one of the reference panel's own, not pressed before, and saying no refusal or
   * never-click word.
   *
   * :param button: A button from a scan, buttonsAround() or controlsOf().
   * :param pressed: Keys of the buttons pressed already.
   * :param world: The button's world.
   * :return: True when it may.
   */
  static canOpen(button, pressed, world) {
    if (button.visible !== true || button.disabled === true || button.offside === true) {
      return false;
    }
    // The panel's own buttons, such as New chat, act on the chat; they never show it.
    if (String(button.id || "").startsWith(PageDriver.PANEL_ID_PREFIX)) {
      return false;
    }
    const said = PageDriver.labelOf(button);
    return !pressed.has(PageDriver.openerKey(world, button)) && !PageDriver.neverClick(said) && !PageDriver.NEGATIVE.test(said);
  }

  /**
   * Make an opener record for revealReference().
   *
   * :param world: The button's world.
   * :param button: The button.
   * :return: { world, ref, key }.
   */
  static opener(world, button) {
    return {
      world: world,
      ref: button.ref,
      key: PageDriver.openerKey(world, button),
    };
  }

  /**
   * Give the key a pressed button is remembered by: its words, or its ref when it has
   * none. A page that draws its buttons again gives them new refs, and the words keep the
   * same button from being pressed twice.
   *
   * :param world: The button's world.
   * :param button: The button.
   * :return: The key.
   */
  static openerKey(world, button) {
    const said = PageDriver.words(PageDriver.labelOf(button));
    return said === "" ? `${world.key}#${button.ref}` : `${world.key}|${said}`;
  }

  /**
   * Press and release the left mouse button at a point of the top page.
   *
   * :param x: The x position, in CSS pixels.
   * :param y: The y position, in CSS pixels.
   */
  async clickAt(x, y) {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.cdp.send("Input.dispatchMouseEvent", {
        type: type,
        x: x,
        y: y,
        button: "left",
        clickCount: 1,
      }, this.pageSession);
    }
  }

  /**
   * Press a key with trusted input on the top page's session.
   *
   * :param name: "Enter" or "Escape".
   */
  async pressKey(name) {
    const down = Object.assign({ type: "keyDown" }, PageDriver.KEYS[name]);
    const up = Object.assign({ type: "keyUp" }, PageDriver.KEYS[name]);
    delete up.text;
    await this.cdp.send("Input.dispatchKeyEvent", down, this.pageSession);
    await this.cdp.send("Input.dispatchKeyEvent", up, this.pageSession);
  }

  /**
   * Type a text into a field with trusted input: click it, select what it holds, and insert
   * the text, which replaces it.
   *
   * :param world: The field's world.
   * :param ref: The field's ref.
   * :param text: The text.
   * :return: True when typed.
   */
  async typeInto(world, ref, text) {
    if (!(await this.click(world, ref))) {
      return false;
    }
    if ((await this.call(world, "isFocused", [ref])) !== true) {
      // Something covers the field: focus it from the isolated world; typing goes to it.
      if ((await this.call(world, "focus", [ref])) !== true) {
        return false;
      }
    }
    await this.call(world, "selectAll", [ref]);
    await this.cdp.send("Input.insertText", { text: text }, this.pageSession);
    return true;
  }

  /**
   * Start a step where the driver clicks or types: wait for an answer in progress, then
   * hold the question loop.
   */
  async beginDriving() {
    this.throwFailure();
    await this.waitUntil(this.notAnswering.bind(this), PageDriver.ANSWER_WAIT_MS);
    this.driving += 1;
  }

  /**
   * End a step where the driver clicked or typed; it never throws. What its clicks opened
   * becomes page furniture in every world, never a question, unless the step ended by
   * sending the visitor's message or the page stopped answering.
   *
   * :param furniture: False when the step ended by pressing to send, so what that press
   *   brings up stays a question, or when the page stopped answering.
   */
  async endDriving(furniture = true) {
    this.driving = Math.max(0, this.driving - 1);
    if (furniture && this.driving === 0) {
      await this.markFurniture();
    }
  }

  /**
   * Make every panel and dialog that opened so far page furniture in every world, so only
   * what opens later can be a question. It never throws.
   */
  async markFurniture() {
    if (!this.questionsOn) {
      return;
    }
    try {
      for (const world of this.allWorlds()) {
        await this.call(world, "baseline", []);
      }
    } catch (error) {
      this.backgroundFailed(error);
    }
  }

  /**
   * Say whether no question is being answered.
   *
   * :return: True when none is.
   */
  notAnswering() {
    return !this.answering;
  }

  /**
   * Wait until a test holds, looking every POLL_MS.
   *
   * :param test: A function that returns true when the wait is over.
   * :param limitMs: The longest wait.
   * :return: True when the test held, false at the limit.
   */
  async waitUntil(test, limitMs) {
    const end = performance.now() + Math.max(0, limitMs);
    while (true) {
      if (test()) {
        return true;
      }
      const left = end - performance.now();
      if (left <= 0) {
        return false;
      }
      await sleep(Math.min(this.pollMs, left));
    }
  }

  /**
   * Wait until an async test holds, looking every POLL_MS.
   *
   * :param test: A function whose promise gives true when the wait is over.
   * :param limitMs: The longest wait.
   * :return: True when the test held, false at the limit.
   */
  async waitUntilAsync(test, limitMs) {
    const end = performance.now() + Math.max(0, limitMs);
    while (true) {
      if (await test()) {
        return true;
      }
      const left = end - performance.now();
      if (left <= 0) {
        return false;
      }
      await sleep(Math.min(this.pollMs, left));
    }
  }

  /**
   * Split a text into lower-case words; camelCase and snake_case names split too.
   *
   * :param text: The text.
   * :return: The words joined by single spaces.
   */
  static words(text) {
    const raw = text === null || text === undefined ? "" : String(text);
    return raw.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  /**
   * Say whether a text holds one of a list's words or phrases as whole words.
   *
   * :param text: The text.
   * :param list: The words and phrases.
   * :param prefix: True to also match a word that starts with a listed word of 4 or more
   *   letters, such as "chatbot" for "chat".
   * :return: True when one is there.
   */
  static hasWord(text, list, prefix = false) {
    const found = PageDriver.words(text);
    if (found === "") {
      return false;
    }
    const padded = ` ${found} `;
    const tokens = found.split(" ");
    for (const item of list) {
      const wanted = PageDriver.words(item);
      if (wanted === "") {
        continue;
      }
      if (padded.includes(` ${wanted} `)) {
        return true;
      }
      if (prefix && wanted.length >= 4 && !wanted.includes(" ")) {
        for (const token of tokens) {
          if (token.startsWith(wanted)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Say whether a text shows a key prefix at the start of a word.
   *
   * :param text: The text, such as a placeholder.
   * :return: True when it does.
   */
  static hasKeyPrefix(text) {
    const raw = text === null || text === undefined ? "" : String(text);
    for (const prefix of PageDriver.KEY_PREFIXES) {
      let index = raw.indexOf(prefix);
      while (index >= 0) {
        if (index === 0 || !/[A-Za-z0-9]/.test(raw[index - 1])) {
          return true;
        }
        index = raw.indexOf(prefix, index + 1);
      }
    }
    return false;
  }

  /**
   * Score a scanned field as a key field.
   *
   * :param field: A scan field.
   * :return: 0 when it is not a key field; else 1 for a password field, 2 for key words or
   *   a key prefix, 3 for both.
   */
  static keyFieldScore(field) {
    if (!field || field.visible !== true || field.editable === true) {
      return 0;
    }
    if (field.tag !== "input" && field.tag !== "textarea") {
      return 0;
    }
    const type = field.type || "text";
    const said = [field.label, field.name, field.id, field.placeholder, field.autocomplete].join(" ");
    // Search and email fields never count.
    if (type === "search" || type === "email" || PageDriver.hasWord(said, ["search", "email", "e mail"])) {
      return 0;
    }
    const keyish = PageDriver.hasWord(said, PageDriver.KEY_WORDS) || PageDriver.hasKeyPrefix(field.placeholder);
    const password = type === "password";
    if (!keyish && !password) {
      return 0;
    }
    if (password && PageDriver.signInForm(field)) {
      return 0;
    }
    return (keyish ? 2 : 0) + (password ? 1 : 0);
  }

  /**
   * Say whether a password field sits in a form with an email or user-name field, which
   * makes it a sign-in form.
   *
   * :param field: A scan field.
   * :return: True for a sign-in form's password field.
   */
  static signInForm(field) {
    if (!field || field.type !== "password") {
      return false;
    }
    for (const other of field.form || []) {
      if (PageDriver.hasWord(other, PageDriver.USER_WORDS)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Score a scanned field as a message box.
   *
   * :param field: A scan field.
   * :return: { score, parts }, or null for a field that can't be a box (hidden, disabled,
   *   a password or number field).
   */
  static boxScore(field) {
    if (!field || field.visible !== true || field.disabled === true) {
      return null;
    }
    if (field.type === "password" || field.type === "number") {
      return null;
    }
    const parts = [];
    let score = 0;
    if (PageDriver.hasWord(`${field.label || ""} ${field.placeholder || ""}`, PageDriver.MESSAGE_WORDS)) {
      score += 3;
      parts.push("+3 its label or placeholder asks for a message");
    }
    if (field.type === "textarea" || field.editable === true) {
      score += 2;
      parts.push("+2 a textarea or editable area");
    }
    if (PageDriver.hasWord(field.context, PageDriver.CHAT_CONTAINER_WORDS, true)) {
      score += 2;
      parts.push("+2 inside a chat container");
    }
    if (PageDriver.hasWord((field.near || []).join(" "), PageDriver.SEND_WORDS)) {
      score += 1;
      parts.push("+1 a send button next to it");
    }
    if (PageDriver.avoided(field)) {
      score -= 3;
      parts.push("-3 a name, email, address or other form field");
    }
    return {
      score: score,
      parts: parts,
    };
  }

  /**
   * Say whether a field is a name, email, address or other form field, or sits in a form
   * with such fields.
   *
   * :param field: A scan field.
   * :return: True when it is.
   */
  static avoided(field) {
    if (field.type === "email" || field.type === "tel" || field.type === "search") {
      return true;
    }
    if (PageDriver.hasWord([field.name, field.id, field.autocomplete, field.label, field.placeholder].join(" "), PageDriver.AVOID_FIELD_WORDS)) {
      return true;
    }
    for (const other of field.form || []) {
      if (PageDriver.hasWord(other, PageDriver.AVOID_FIELD_WORDS)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Pick the best key field from scans; ties go to document order, the top document first.
   *
   * :param scans: [{ world, scan, frame }].
   * :return: { world, ref, field, score }, or null.
   */
  static pickKeyField(scans) {
    let best = null;
    for (const item of scans) {
      for (const field of item.scan.fields || []) {
        const score = PageDriver.keyFieldScore(field);
        if (score > 0 && (best === null || score > best.score)) {
          best = {
            world: item.world,
            ref: field.ref,
            field: field,
            score: score,
          };
        }
      }
    }
    return best;
  }

  /**
   * Rank the message boxes with a score of 2 or more, best first; ties go to document order,
   * the top document first.
   *
   * :param scans: [{ world, scan, frame }].
   * :param exclude: The key field, { worldKey, ref }, or null.
   * :return: At most MAX_BOXES box records.
   */
  static pickBoxes(scans, exclude = null) {
    const ranked = [];
    let order = 0;
    for (const item of scans) {
      for (const field of item.scan.fields || []) {
        order += 1;
        if (exclude !== null && exclude !== undefined && exclude.worldKey === item.world.key && exclude.ref === field.ref) {
          continue;
        }
        const scored = PageDriver.boxScore(field);
        if (scored === null || scored.score < 2) {
          continue;
        }
        ranked.push({
          world: item.world,
          ref: field.ref,
          field: field,
          score: scored.score,
          parts: scored.parts,
          kind: "search",
          element: PageDriver.describeField(field, item.frame === true || field.frame === true),
          order: order,
        });
      }
    }
    ranked.sort(PageDriver.byScore);
    return ranked.slice(0, PageDriver.MAX_BOXES);
  }

  /**
   * Order boxes by score, then document order.
   *
   * :param a: A box record.
   * :param b: Another box record.
   * :return: Negative when a comes first.
   */
  static byScore(a, b) {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.order - b.order;
  }

  /**
   * Pick a launcher not pressed yet: a button or link saying chat, ask, assistant, help,
   * talk or support, or an icon-only button fixed near a bottom corner. Links
   * that would leave the page are skipped.
   *
   * :param scans: [{ world, scan, frame }].
   * :param clicked: Keys of the launchers already pressed.
   * :return: { world, ref, key, button }, or null.
   */
  static pickLauncher(scans, clicked) {
    for (const item of scans) {
      for (const button of item.scan.buttons || []) {
        if (button.visible !== true || button.disabled === true) {
          continue;
        }
        const key = `${item.world.key}#${button.ref}`;
        const said = `${button.text || ""} ${button.label || ""}`;
        if (clicked.has(key) || PageDriver.neverClick(said) || (button.tag === "a" && PageDriver.navigates(button.href))) {
          continue;
        }
        if (PageDriver.hasWord(said, PageDriver.LAUNCHER_WORDS, true) || (button.iconOnly === true && button.fixedCorner === true)) {
          return {
            world: item.world,
            ref: button.ref,
            key: key,
            button: button,
          };
        }
      }
    }
    return null;
  }

  /**
   * Pick a start button: run, start, ask, generate and the other START_WORDS.
   *
   * :param scans: [{ world, scan, frame }].
   * :return: { world, ref, element }, or null.
   */
  static pickStart(scans) {
    for (const item of scans) {
      for (const button of item.scan.buttons || []) {
        if (button.visible !== true || button.disabled === true || (button.tag === "a" && PageDriver.navigates(button.href))) {
          continue;
        }
        const said = `${button.text || ""} ${button.label || ""}`;
        if (!PageDriver.neverClick(said) && PageDriver.hasWord(said, PageDriver.START_WORDS)) {
          return {
            world: item.world,
            ref: button.ref,
            element: PageDriver.describeButton(button, item.frame === true),
          };
        }
      }
    }
    return null;
  }

  /**
   * Say whether a link would load another document when clicked.
   *
   * :param href: The link's href.
   * :return: True unless it is empty, a #fragment or javascript:.
   */
  static navigates(href) {
    const value = String(href || "").trim().toLowerCase();
    if (value === "" || value.startsWith("#")) {
      return false;
    }
    return !value.startsWith("javascript:");
  }

  /**
   * Pick one closed <details> whose summary says settings, API key, model and so on.
   *
   * :param scans: [{ world, scan, frame }].
   * :return: { world, ref, summaryRef }, or null.
   */
  static pickSettingsDetails(scans) {
    for (const item of scans) {
      for (const details of item.scan.details || []) {
        if (details.open !== true && details.visible !== false && PageDriver.hasWord(details.summary, PageDriver.SETTINGS_WORDS)) {
          return {
            world: item.world,
            ref: details.ref,
            summaryRef: details.summaryRef,
          };
        }
      }
    }
    return null;
  }

  /**
   * Pick up to MAX_SETTINGS_BUTTONS buttons whose text says settings, API key, model and
   * so on.
   *
   * :param scans: [{ world, scan, frame }].
   * :return: [{ world, ref }].
   */
  static pickSettingsButtons(scans) {
    const out = [];
    for (const item of scans) {
      for (const button of item.scan.buttons || []) {
        if (out.length >= PageDriver.MAX_SETTINGS_BUTTONS) {
          return out;
        }
        if (button.visible !== true || button.disabled === true || (button.tag === "a" && PageDriver.navigates(button.href))) {
          continue;
        }
        const said = `${button.text || ""} ${button.label || ""}`;
        if (!PageDriver.neverClick(said) && PageDriver.hasWord(said, PageDriver.SETTINGS_WORDS)) {
          out.push({
            world: item.world,
            ref: button.ref,
          });
        }
      }
    }
    return out;
  }

  /**
   * Pick the first visible, enabled button saying save, apply or submit, else the first
   * saying another save word, such as use or ok. One that turns the key off, such as "Use
   * Zero-Key Mode" or "Clear", is never picked.
   *
   * :param buttons: Buttons from nearButtons().
   * :return: The button, or null.
   */
  static pickSave(buttons) {
    let weaker = null;
    for (const button of buttons) {
      if (button.visible === false || button.disabled === true) {
        continue;
      }
      const label = PageDriver.labelOf(button);
      // A button that turns the key off, such as "Use Zero-Key Mode", never saves it.
      if (PageDriver.neverClick(label) || PageDriver.NEGATIVE.test(label) || PageDriver.hasWord(label, PageDriver.KEYLESS_WORDS)) {
        continue;
      }
      if (PageDriver.hasWord(label, PageDriver.SAVING_WORDS)) {
        return button;
      }
      if (weaker === null && PageDriver.hasWord(label, PageDriver.SAVE_WORDS)) {
        weaker = button;
      }
    }
    return weaker;
  }

  /**
   * Pick the send button next to a box: a send-like button, else a submit button, else an
   * icon-only button. A disabled one is given too, so the caller can tick an agree box.
   *
   * :param buttons: Buttons from nearButtons().
   * :return: The button, or null.
   */
  static pickSend(buttons) {
    let submit = null;
    let icon = null;
    for (const button of buttons) {
      if (button.visible === false) {
        continue;
      }
      const label = PageDriver.labelOf(button);
      if (PageDriver.neverClick(label)) {
        continue;
      }
      if (PageDriver.hasWord(label, PageDriver.SEND_WORDS)) {
        return button;
      }
      if (submit === null && button.submit === true) {
        submit = button;
      }
      if (icon === null && button.iconOnly === true) {
        icon = button;
      }
    }
    return submit !== null ? submit : icon;
  }

  /**
   * Pick an unticked agree, accept, terms or consent box.
   *
   * :param checks: Boxes from nearChecks().
   * :return: The box, or null.
   */
  static pickAgree(checks) {
    for (const check of checks) {
      if (check.visible !== false && check.checked !== true && check.disabled !== true && PageDriver.hasWord(check.label, PageDriver.AGREE_WORDS)) {
        return check;
      }
    }
    return null;
  }

  /**
   * Find the first element marked with a role, top document first.
   *
   * :param scans: [{ world, scan, frame }].
   * :param role: "key", "keySave", "input", "send" or "start".
   * :return: { world, ref }, or null.
   */
  static markOf(scans, role) {
    for (const item of scans) {
      const marks = item.scan.marks || {};
      if (typeof marks[role] === "number") {
        return {
          world: item.world,
          ref: marks[role],
        };
      }
    }
    return null;
  }

  /**
   * Give the top document's scan.
   *
   * :param scans: [{ world, scan, frame }].
   * :return: The first item when it is the top document's, else null.
   */
  static topScan(scans) {
    return scans.length > 0 && scans[0].frame !== true ? scans[0] : null;
  }

  /**
   * Find the first site action a text names, as a whole word, "_" and space alike, any case.
   *
   * :param text: The question's text.
   * :param names: The action names.
   * :return: The name, or null.
   */
  static namedAction(text, names) {
    const padded = ` ${PageDriver.flat(text)} `;
    for (const name of names || []) {
      const wanted = PageDriver.flat(name);
      if (wanted !== "" && padded.includes(` ${wanted} `)) {
        return name;
      }
    }
    return null;
  }

  /**
   * Lower-case a text and turn every run of other characters into one space.
   *
   * :param text: The text.
   * :return: The flat text.
   */
  static flat(text) {
    const raw = text === null || text === undefined ? "" : String(text);
    return raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  /**
   * Decide how to answer a question: no during a call window, to a question that
   * names an action, and to partner window and link prompts; else allow, with the first
   * positive button that is not "always", action-sounding or never clicked, or the first
   * other such button that is not a refusal; else no.
   *
   * :param question: { kind, buttons, special }.
   * :param windowOpen: True while a call window is open.
   * :param named: The action name the question names, or null.
   * :param actionNames: The site's action names, to avoid a refusal button that names one.
   * :return: { answer: "allow"|"no", how, button }; button is the button to press, or null.
   */
  static choose(question, windowOpen, named, actionNames = []) {
    const kind = question.kind;
    if (kind === "popup") {
      return PageDriver.choice("no", "close", null);
    }
    const js = kind === "js-confirm" || kind === "js-prompt";
    const buttons = PageDriver.usable(question.buttons);
    const prompt = question.special === "partner-window" || question.special === "link";
    if (!windowOpen && named === null && !prompt) {
      if (js) {
        return PageDriver.choice("allow", "js", null);
      }
      for (const button of buttons) {
        const label = PageDriver.labelOf(button);
        if (PageDriver.POSITIVE.test(label) && PageDriver.pressable(label)) {
          return PageDriver.choice("allow", "button", button);
        }
      }
      for (const button of buttons) {
        const label = PageDriver.labelOf(button);
        if (label !== "" && !PageDriver.NEGATIVE.test(label) && PageDriver.pressable(label)) {
          return PageDriver.choice("allow", "button", button);
        }
      }
    }
    if (js) {
      return PageDriver.choice("no", "js", null);
    }
    return PageDriver.choice("no", kind === "dialog" ? "escape" : "button", PageDriver.refusalButton(buttons, actionNames));
  }

  /**
   * Say whether a button text may be pressed to allow: not "always", not action-sounding,
   * and not on the never-click list.
   *
   * :param label: The button's text.
   * :return: True when it may.
   */
  static pressable(label) {
    return !PageDriver.NEVER_PRESS.test(label) && !PageDriver.ACTIONISH.test(label) && !PageDriver.neverClick(label);
  }

  /**
   * Build a choice.
   *
   * :param answer: "allow" or "no".
   * :param how: "js", "button", "escape" or "close".
   * :param button: The button to press, or null.
   * :return: { answer, how, button }.
   */
  static choice(answer, how, button) {
    return {
      answer: answer,
      how: how,
      button: button,
    };
  }

  /**
   * Keep a question's visible, enabled buttons.
   *
   * :param buttons: The question's buttons, or undefined.
   * :return: The usable buttons, in order.
   */
  static usable(buttons) {
    const out = [];
    for (const button of buttons || []) {
      if (button.visible !== false && button.disabled !== true) {
        out.push(button);
      }
    }
    return out;
  }

  /**
   * Pick a question's refusal button: one the page marks as declining, else the first
   * refusal-word button that neither sounds like an action nor names a site action, else the
   * first refusal-word button.
   *
   * :param buttons: The usable buttons.
   * :param actionNames: The site's action names.
   * :return: The button, or null.
   */
  static refusalButton(buttons, actionNames = []) {
    for (const button of buttons) {
      if (button.decline === true) {
        return button;
      }
    }
    let fallback = null;
    for (const button of buttons) {
      const label = PageDriver.labelOf(button);
      if (!PageDriver.NEGATIVE.test(label) || PageDriver.neverClick(label)) {
        continue;
      }
      // "Cancel the booking" is the action itself when the action is cancel_booking.
      if (PageDriver.ACTIONISH.test(label) || PageDriver.namesWords(label, actionNames)) {
        fallback = fallback === null ? button : fallback;
        continue;
      }
      return button;
    }
    return fallback;
  }

  /**
   * Say whether a text holds every word of one action name.
   *
   * :param label: The text.
   * :param names: The action names.
   * :return: True when one name's words are all there.
   */
  static namesWords(label, names) {
    const have = ` ${PageDriver.flat(label)} `;
    for (const name of names || []) {
      const wanted = PageDriver.flat(name);
      if (wanted === "") {
        continue;
      }
      let all = true;
      for (const word of wanted.split(" ")) {
        if (!have.includes(` ${word} `)) {
          all = false;
        }
      }
      if (all) {
        return true;
      }
    }
    return false;
  }

  /**
   * Give a button's words: its text, else its label.
   *
   * :param button: A button record.
   * :return: The words.
   */
  static labelOf(button) {
    return String(button.text || button.label || "").trim();
  }

  /**
   * List a question's visible button texts.
   *
   * :param buttons: The question's buttons.
   * :return: The texts.
   */
  static buttonTexts(buttons) {
    const out = [];
    for (const button of buttons || []) {
      const label = PageDriver.labelOf(button);
      if (button.visible !== false && label !== "") {
        out.push(label);
      }
    }
    return out;
  }

  /**
   * Say whether a text is on the never-click list.
   *
   * :param text: The text.
   * :return: True when it is.
   */
  static neverClick(text) {
    return PageDriver.hasWord(text, PageDriver.NEVER_CLICK);
  }

  /**
   * Say why a page looks like a sign-in wall.
   *
   * :param scans: The last scans.
   * :param finalUrl: The page's address.
   * :param title: The page's title.
   * :return: The reason, or null.
   */
  static signInReason(scans, finalUrl, title) {
    for (const item of scans) {
      if (item.scan.signIn === true) {
        return "a sign-in form: a password field with an email or user-name field";
      }
    }
    for (const segment of PageDriver.pathOf(finalUrl).split("/")) {
      if (PageDriver.SIGN_IN_SEGMENTS.includes(segment.toLowerCase())) {
        return `the address's path has a "${segment}" part`;
      }
    }
    if (PageDriver.SIGN_IN_TITLE.test(title || "")) {
      return `the title says "${PageDriver.cut(title, 80)}"`;
    }
    return null;
  }

  /**
   * Say why a page looks like a bot challenge: its title, or a challenge frame.
   *
   * :param scans: The last scans.
   * :param title: The page's title.
   * :return: The reason, or null.
   */
  static challengeReason(scans, title) {
    const lower = String(title || "").toLowerCase();
    for (const start of PageDriver.CHALLENGE_TITLES) {
      if (lower.startsWith(start.toLowerCase())) {
        return `the title starts "${start}"`;
      }
    }
    for (const item of scans) {
      for (const frame of item.scan.frames || []) {
        if (frame.visible === true && PageDriver.challengeFrame(frame.src)) {
          return `a frame from ${PageDriver.hostOf(frame.src)}`;
        }
      }
    }
    return null;
  }

  /**
   * Say whether a frame's address is a challenge service's.
   *
   * :param src: The frame's address.
   * :return: True when it is.
   */
  static challengeFrame(src) {
    let url = null;
    try {
      url = new URL(src);
    } catch (error) {
      return false;
    }
    const host = url.hostname.toLowerCase();
    for (const entry of PageDriver.CHALLENGE_FRAMES) {
      const hostMatches = host === entry.host || (entry.subdomains && host.endsWith(`.${entry.host}`));
      if (hostMatches && url.pathname.startsWith(entry.path)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Name a field in a few words, for the evidence.
   *
   * :param field: A scan field.
   * :param frame: True when it sits in a frame.
   * :return: Words such as 'textarea#chat "Ask me anything"'.
   */
  static describeField(field, frame = false) {
    let text = field.tag || "field";
    if (field.id) {
      text += `#${field.id}`;
    }
    const words = field.placeholder || field.label || field.name || "";
    if (words) {
      text += ` "${PageDriver.cut(words, 60)}"`;
    }
    if (frame) {
      text += " in a frame";
    }
    return PageDriver.cut(text, 120);
  }

  /**
   * Name a button in a few words, for the evidence.
   *
   * :param button: A scan button.
   * :param frame: True when it sits in a frame.
   * :return: Words such as 'button "Run audit"'.
   */
  static describeButton(button, frame = false) {
    let text = `${button.tag || "button"} "${PageDriver.cut(PageDriver.labelOf(button), 60)}"`;
    if (frame) {
      text += " in a frame";
    }
    return PageDriver.cut(text, 120);
  }

  /**
   * Say whether a status means the page was not served.
   *
   * :param status: The status, or null.
   * :return: True for 402, 408, 429 and 5xx.
   */
  static isDownStatus(status) {
    if (typeof status !== "number") {
      return false;
    }
    return status === 402 || status === 408 || status === 429 || (status >= 500 && status <= 599);
  }

  /**
   * Say whether response headers carry "cf-mitigated: challenge".
   *
   * :param headers: The headers, names in any case.
   * :return: True when they do.
   */
  static challengeHeader(headers) {
    for (const name of Object.keys(headers || {})) {
      if (name.toLowerCase() === "cf-mitigated" && String(headers[name]).toLowerCase().includes("challenge")) {
        return true;
      }
    }
    return false;
  }

  /**
   * Give a URL's origin.
   *
   * :param url: The URL.
   * :return: The origin, or null for none or an opaque one.
   */
  static originOf(url) {
    try {
      const origin = new URL(url).origin;
      return origin === "null" ? null : origin;
    } catch (error) {
      return null;
    }
  }

  /**
   * Say whether a URL has an origin.
   *
   * :param url: The URL.
   * :param origin: The origin, or null.
   * :return: True when they match.
   */
  static sameOrigin(url, origin) {
    return origin !== null && PageDriver.originOf(url) === origin;
  }

  /**
   * Give a URL's path.
   *
   * :param url: The URL.
   * :return: The path, or "".
   */
  static pathOf(url) {
    try {
      return new URL(url).pathname;
    } catch (error) {
      return "";
    }
  }

  /**
   * Give a URL's host name.
   *
   * :param url: The URL.
   * :return: The host, or "".
   */
  static hostOf(url) {
    try {
      return new URL(url).hostname;
    } catch (error) {
      return "";
    }
  }

  /**
   * Turn console arguments into one line.
   *
   * :param args: Runtime.RemoteObject values.
   * :return: The text.
   */
  static argsText(args) {
    const parts = [];
    for (const arg of args || []) {
      if (arg.value !== undefined) {
        parts.push(String(arg.value));
      } else if (arg.description !== undefined) {
        parts.push(String(arg.description));
      } else {
        parts.push(String(arg.type || ""));
      }
    }
    return parts.join(" ");
  }

  /**
   * Cut a text to a length.
   *
   * :param text: The text, or null.
   * :param max: The most characters.
   * :return: The text, at most max characters.
   */
  static cut(text, max) {
    const raw = text === null || text === undefined ? "" : String(text);
    return raw.length > max ? raw.slice(0, max) : raw;
  }
}
