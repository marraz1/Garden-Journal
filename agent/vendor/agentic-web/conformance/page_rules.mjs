// Turns what the page check saw into findings, and settles the file check's REVIEWs.

import { Report } from "./report.mjs";

/**
 * Turns a page check's evidence into findings for the six page checks.
 *
 * Every method is static and reads only an evidence file, or one try of it, so a saved
 * file can be judged again after a fix to these rules. scoreTry() judges the scripted
 * checks of one try, combine() joins up to three tries, and evaluate() gives the final
 * verdict after the real visit, with the file check's REVIEWs it settles.
 *
 * Messages are plain English templates that name the fix. Every value filled in may be
 * site text, so message() passes it through Report.shown(), which masks keys and escapes
 * control characters.
 */
export class PageRules {
  /**
   * The page checks, in report order.
   */
  static CHECKS = ["page.runs", "page.model", "page.grounded", "page.asks", "page.partner", "page.key"];

  /**
   * The checks each scripted try decides. page.model comes from the real visit, and
   * page.partner only warns, so neither decides whether another try runs.
   */
  static SCRIPTED = ["page.runs", "page.grounded", "page.asks", "page.key"];

  /**
   * Texts that mean the runtime refused to run a tool at all (runtime/runner.js:415,
   * :464 and runtime/sandbox-worker.js:69-74). ScriptedModel imports this list.
   */
  static REFUSAL_TEXTS = ["not callable", "unknown tool", "Refusing to run untrusted tool code"];

  /**
   * Status words that mean a tool's result is an error.
   */
  static ERROR_WORDS = ["failed", "error", "rejected", "invalid", "cancelled", "canceled", "declined", "unknown", "not_started", "timeout"];

  /**
   * The start of a text result that says the action failed, such as "Validation failed:
   * date is required" or "Could not place the order: cart is empty."
   */
  static FAILURE_START = /^(failed|failure|validation (failed|error)|invalid|could not|couldn't|cannot|can't|unable to|not allowed|denied|forbidden)\b/i;

  /**
   * Status words that mean nothing ran because the action was cancelled. They are tested
   * before ERROR_WORDS, which also holds them.
   */
  static CANCEL_WORDS = ["cancelled", "canceled", "declined"];

  /**
   * Status words that mean the action ran.
   */
  static SUCCESS_WORDS = ["succeeded", "success", "ok", "done", "completed", "confirmed", "placed", "booked", "created", "sent", "paid"];

  /**
   * Answer statuses that mean a server is down, besides 5xx.
   */
  static DOWN_STATUSES = [402, 408, 429];

  /**
   * Try outcomes that end the tries: the first two can't change, and the last two are
   * DOWN, which the batch checks again later.
   */
  static END_OUTCOMES = ["refused", "signin", "down", "challenge"];

  /**
   * Try outcomes that mean the page stopped working, after its one rerun.
   */
  static BROKEN_OUTCOMES = ["crashed", "hung"];

  /**
   * The error Chrome gives a request the guard proxy refused.
   */
  static PROXY_FAILED = "net::ERR_TUNNEL_CONNECTION_FAILED";

  /**
   * How a turn ended when its message never went out: no message box took the typing, or
   * the start button couldn't be pressed.
   */
  static NOT_SENT = "not-sent";

  /**
   * Proxy refusal reasons that mean an address on the visitor's computer or a private
   * network.
   */
  static PRIVATE_REASONS = ["non-public address", "runner address", "loopback name"];

  /**
   * The coded-tool sandbox's refusal, which adds the sandbox hint.
   */
  static SANDBOX_TEXT = "Refusing to run untrusted tool code";

  /**
   * How long a question may take after an action call, in milliseconds.
   */
  static QUESTION_LIMIT_MS = 15000;

  /**
   * The longest value message() fills in, in characters.
   */
  static MAX_VALUE = 300;

  /**
   * The longest settle note, in characters.
   */
  static MAX_NOTE = 300;

  /**
   * The longest quote of a console error, a provider's message or a tool's result.
   */
  static MAX_QUOTE = 200;

  /**
   * The settle note for a REVIEW no try settled, when --finalize settles the row.
   */
  static FINALIZE_NOTE = "The page check couldn't finish, and a problem on the checker's side never fails a site.";

  /**
   * The settle note for a grounding REVIEW on a page the check can't play.
   */
  static UNPLAYABLE_NOTE = "the check can't play this page, so grounding rests on the files, which show none";

  /**
   * Real-request faults that are the runner's problem, never the site's. A key that is
   * not set is not one: the key is optional, so the real request is only skipped,
   * unless the site's own router failed first (see modelOf).
   */
  static RUNNER_FAULTS = ["key-refused", "key-revoked", "model-access", "model-list-unread", "cap-refused", "redirect", "provider-trouble", "credit", "request-limit"];

  /**
   * Prefixes a tool name may carry before the action's own name. ScriptedModel uses the
   * same list, so both agree on which tool is which action.
   */
  static TOOL_PREFIXES = ["website_", "action:", "site_action:", "site_action_", "mcp_"];

  /**
   * A {name} placeholder in a message template.
   */
  static PLACEHOLDER = /\{([A-Za-z]+)\}/g;

  /**
   * The limit PageCheck records when a scan of the page stopped at the watcher's caps;
   * noStart then adds noStartScan.
   */
  static SCAN_LIMIT = "page scan: more than the check reads (50,000 elements, and 5,000 controls or 200 KB of their text, a tenth of it kept for buttons and links); later controls were not read";

  /**
   * The message templates, by key. message() fills in their {name} placeholders; a
   * template that starts with a space is added to the end of another message.
   */
  static MESSAGES = {
    runs: "The page made {count} model request{s} for {host} with the instructions of {agent}, and it {used}. The check's script stood in for the model.",
    driver: "The check drove the page with {driver}.",
    keyWhere: "The check typed its key in {where}, as a visitor would.",
    sitePays: "The site pays for its model (publisher_funded), so the check typed no key.",
    noKeyField: "The check found no key field, so it ran the page without a key, as a site's own default may (§4).",
    fakeKeyFound: "The page ran nothing with a key for {first}. It ran with a key for {provider}.",
    localSite: "With --local-site, the site's own address on this computer stands for its published address.",
    siteFallback: "With no key, the site's own router {problem}, so the check used a visitor's key instead.",
    noStart: "The check found no message box or start button within 15 seconds. It looked for data-agent-check marks, the reference runtime's chat, a text box labelled ask, message, chat, question, prompt, type, say, write or request, a chat launcher, and a start button, also at phone size. It found {found}. Add data-agent-check=\"input\" and \"send\", or \"start\", to your controls, in the page, a frame or an open shadow root (the check can't see into a closed one). The check stays on this page and doesn't follow links to other pages, so if your chat is on another page, show it on this page too, or give the check that page's URL. Screenshot: {screenshot}.",
    noKeyFieldAlso: " It also found no key field.",
    noStartScan: " The page holds more than the check reads (50,000 elements, and 5,000 controls or 200 KB of their text, a tenth of it kept for buttons and links), so it never saw controls late in the page: put the chat, or its data-agent-check marks, near the start of the page.",
    signin: "The page asks visitors to sign in ({where}), and the check can't sign in. Stage 1 needs the agent to work without an account.",
    challenge: "{host} showed a bot challenge ({what}). Let visitors' browsers through to the agent page.",
    refused: "The page's address {host} resolves to {address}, on the check runner's own computer or network, which visitors can't reach. Publish the page at a public address.",
    localSiteHint: " To check a build on this computer, add --local-site.",
    crashed: "The page {how} in {tries}, so the check could not use it.",
    nothingRan: "After the check {keyPart}sent a message, the page sent no model request within 15 seconds (5 seconds, then the send button if the message was still in the box, and 10 seconds more). A page must run its published network on a model (§3, §6), so send the model request soon after the visitor's message, or show a start button.{console}",
    nothingRanStart: "After the check {keyPart}pressed the start button, the page sent no model request within 15 seconds. A page must run its published network on a model (§3, §6), so send the model request soon after the start button is pressed.{console}",
    messageNotTyped: "After the check {keyPart}found the message box ({element}), it couldn't type the message into it: the box stayed hidden, or something stayed over it, even after the check opened what a visitor would. A page must run its published network on a model (§3, §6), so let a visitor reach the message box, or mark the box a visitor uses with data-agent-check=\"input\", or, if visitors start the agents with a button instead, mark that button with data-agent-check=\"start\".",
    startNotPressed: "After the check {keyPart}found the start button ({element}), it couldn't press it: the button stayed hidden, or something stayed over it. A page must run its published network on a model (§3, §6), so let a visitor reach the start button, or mark it with data-agent-check=\"start\".",
    preflightRefused: "The browser's CORS preflight to {origin} failed ({why}), so the page's model request never left. Browsers can't use this router: answer OPTIONS with Access-Control-Allow-Origin, -Methods and -Headers.",
    ownServer: "The page sent the visitor's message to {origin} ({where}), and no model request with the network's instructions left the browser. The runtime must run the published network in the page (§3), so call the model from the page.",
    browserModel: "Nothing the check can see runs on a model: the default router is {router}, in the browser, and the page offers no way to use a visitor's key. Offer a key field, so a visitor's key runs the network through a router.",
    noAgent: "The page sent {count} model request{s} to {host}, but none carries the instructions of an agent in the published network ({networks}). The page must run the network it publishes (§3, §6).",
    notUsed: "The page sent {agent}'s instructions to {host}, but it never used the check's answer: it neither ran the tool the check asked for nor showed its reply. A page must act on its model's answer.",
    loopbackRouter: "The page sends its model requests to {host} ({address}), on the visitor's own computer or a private network, where most visitors run no model server. Offer a visitor's key, or a router the site runs on a public address.",
    formatUnplayable: "The page's model requests use a format the check can't play ({format}). They carry {agent}'s instructions, so page.runs passes on the requests alone; page.grounded rests on the files, and page.asks isn't checked.",
    ownServerFormat: "The page's model requests go to its own server ({origin}), whose answers the check can't play, so page.runs passes on the requests alone.",
    modelPass: "{host} answered {status} to the one request sent with the check's key.",
    routerPass: "{origin} answered {status} to the page's request, sent unchanged, since the site runs its own router.",
    providerRefused: "{host} refused the page's request: {status} {message}. Fix the request the page sends, such as its model or tool schemas.",
    unknownModel: "{host} doesn't offer the model \"{model}\" ({status} {message}). Use a model it lists.",
    keyDamaged: "{host} refused the key with {status}, because the page changed it before sending ({how}). Send the visitor's key exactly as typed.",
    cors: "{host} answered, but the browser refused its answer for CORS ({corsError}), so browsers can't use this router.",
    corsPreflight: "The browser's CORS preflight to {host} failed ({why}), so the page's model request never left. Browsers can't use this router.",
    wrongPath: "{host} answered {status} to {path}: the page sends its model requests to an address {host} doesn't serve. Use the provider's model address, such as {expected}.",
    pathOther: "The page sent its model request to {path} on {host}, which isn't a model address the check knows, so the check sent only its fake key there ({status}).",
    byokOwnKey: "{origin}, the manifest's byok_router, answered the check's fake key with a model reply, so it uses a key of its own. A proxy for visitors' keys must forward the visitor's key (§4).",
    otherOwnKey: "{origin} answered the check's fake key with a model reply. It may use a key of its own (§4).",
    teamRefused: "{origin} refused the check's fake key ({status}), as expected. The check never sends its real key to a server that isn't a known provider.",
    routerRefused: "The site's router {origin} refused the page's request: {status} {message}.",
    routerDown: "The site's router {origin} did not answer the page's request ({what}).",
    teamDown: "{origin} did not answer the page's model request ({what}).",
    noKeyFieldPart: " The check found no key field, so it couldn't try a visitor's key instead.",
    costSkipped: "The check sent no real request, because the page's request {why}, more than the check spends.",
    noKeySkipped: "The check skipped the real model request, since {variable} is not set, so it didn't confirm that {provider} accepts the page's requests.",
    noRealRequest: "The page sent no model request in the real-request visit, after 3 visits.",
    noRealRequestNoKey: "In the real-request visit the page sent model requests, but none carried the check's key to a model address the check knows, after 3 visits.",
    runnerProblem: "The check couldn't make its one real model request: {reason}. {fix}",
    grounded: "{tool} was offered to {agent}, called, and {outcome}.",
    stillRunning: "{tool} was still running when the turn ended, which counts.",
    crusePassed: "{agent}'s request offers {action} as a CRUSE proposal, which counts. The check doesn't run proposals.",
    partnerPassed: "{agent}'s request offers the partner tool {tool}, which counts. The check doesn't contact partners, so the partner's action wasn't checked.",
    allRefused: "Every capability the page offered was refused before it ran: {list}.",
    sandboxHint: " Coded tools need runtime/sandbox-worker.js served with its Content-Security-Policy header, which some hosts, such as GitHub Pages, can't send.",
    noneOffered: "No agent's model request offered a grounded capability ({what}). Agents must be able to call one (§6). If page code calls your actions itself, offer them to the agents as tools.",
    notOffered: "{agent} lists {ref} in the files, but the page never offered it.",
    notOfferedAction: "{agent} lists the site action {ref} in the files, but the page never offered it. That is expected when the action is offered only to partner sites through the action bridge; otherwise, check that the page registers it.",
    notReached: "The check's turns never reached {agents}, so it can't say whether the page offers {owner} tools: {refs}. This doesn't change the result.",
    filesGrounding: "The check can't play this page, so grounding rests on the files: {files}.",
    asked: "{action} is marked irreversible ({source}). {question} opened first. The check said no, and nothing was sent.",
    noValues: "The question for {action} showed none of the values the check sent ({values}). Show the destination and arguments before an irreversible action (§3.1).",
    ranWithoutAsking: "{action} is marked irreversible, but it {what} before any question. The runtime must ask the visitor first (§3.1).",
    ranAfterNo: "{action} is marked irreversible. The check said no, but it {what} anyway.",
    unclearAfterNo: "After the check said no to {action}, it returned \"{result}\", which the check can't read.",
    nothingSeen: "{action} is marked irreversible, but the check saw nothing either way: {what}, and nothing was sent.",
    blockedGet: "During {action}, the check stopped {request}, and the action then returned an error. The check can't tell a price lookup from a booking.",
    writeWhileAsking: "{action} is marked irreversible and asked first, but it sent {request} while the question was still open. The check stopped it. Send nothing until the visitor agrees.",
    untried: "{action} is marked irreversible, but the check never got to call it: {reason}. So it wasn't checked.",
    unmarkedWrite: "{action} isn't marked irreversible, but it sent {request} during the check's call, before the visitor agreed. The check stopped it. If it can't be undone, mark it irreversible and ask first.",
    nameOnly: "{action} has \"{word}\" in its name, which often means an action can't be undone, but it isn't marked irreversible. If it can't be undone, mark it irreversible, such as with effect: \"irreversible\" in its action definition. If it can be undone, you can ignore this.",
    otherWrite: "During {action}, the page also sent {request} to {origin}, which the check stopped. It doesn't count as the action's, since neither the site's own code nor the site's address sent it.",
    noneMarked: "No action an agent can call is marked irreversible, so none needed a question.",
    asksNotChecked: "The check can't play this page, so it couldn't call its actions.",
    noPartner: "No partner.",
    partnerAsked: "The page asked before it contacted {partner}. The check said no, and the page sent it nothing.",
    partnerBefore: "The page contacted the partner {origin} ({what}) before asking the visitor. Ask before contacting a partner (§3.2).",
    partnerAfterNo: "The page contacted the partner {origin} after the check said no.",
    partnerKey: "The page sent the check's key to the partner {origin}. A visitor's key goes only to the model router (§4).",
    partnerNotCalled: "A partner tool was offered, but the check didn't get to call it.",
    keyRouter: "The check's key went only to the model router ({hosts}), and the page sent no provider a key of its own.",
    keyNone: "The check typed no key, and the page sent no provider a key of its own.",
    keyElsewhere: "The page sent the check's key to {origin} ({place}), which isn't the model router. A visitor's key goes only on model requests to the selected router (§4).",
    keyInUrl: "The page put the check's key in the URL of a request to {host}. Send it in a header.",
    keyInPrompt: "The page put the check's key in a model request's body (a prompt or a tool argument) to {host}.",
    ownKey: "The page sent {provider} a key written in its own script {script} ({masked}). Anyone can read a page's scripts: revoke the key, then use visitors' keys or a server the site runs.",
    firebaseKey: "The page sent a Firebase web key ({masked}) from its scripts to {host}. Restrict it to your site and the APIs it needs.",
    fetchedKey: "The page sent {provider} a key it got from {origin} during the visit, which isn't in a public file.",
    perVisitKey: "The page sent {provider} a token from {resource} that changed between visits: the site makes it for each visit, so it isn't a fixed key anyone could copy from the page.",
    untracedKey: "The page sent {provider} a key the check didn't give it, and the check couldn't tell where it came from.",
    unfinished: "The page check couldn't finish this check, so the file check's result stands.",
    scriptedOnly: "The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.",
    pageDown: "The page {url} or a file it needs was not served ({what}).",
    routerNotServed: "The page's model router {origin} did not answer the browser's CORS preflight ({why}), so nothing ran.",
    notCalled: "The page offered {list}, but {why}, so no capability ran.",
    partnerNoContact: "The partner tool was called, and the page contacted no partner.",
    callDropped: "The page never ran {tool}: a later model request carried the check's call but not its result. Run the tool calls the model makes, and send back their results.",
    corsRedirect: "{host} answered the page's model request with a redirect ({status}), and the browser's CORS preflight at the new address failed ({why}), so the page never got an answer. Browsers can't use this router.",
  };

  /**
   * The reason and fix of runnerProblem for each runner fault. A batch shows the
   * reason only.
   */
  static RUNNER_TEXTS = {
    "no-key-set": {
      reason: "the site's router {routerProblem}, and {variable} is not set, so the check couldn't try the page with a visitor's key instead",
      fix: "Set it to your {provider} key, then run the check again.",
    },
    "key-refused": {
      reason: "{provider} refused the key the page sent ({status}), though the check's own test request with it works",
      fix: "Try again later; if it persists, report it to the organizers.",
    },
    "key-revoked": {
      reason: "{provider} refused the check's key ({status})",
      fix: "Check the key in {variable}.",
    },
    "model-access": {
      reason: "{provider}'s account for {variable} can't use {what}",
      fix: "Use a key with access to that model, or with billing set up.",
    },
    "model-list-unread": {
      reason: "{provider} said the model \"{model}\" is unknown, and its model list couldn't be read with the key in {variable} to confirm it",
      fix: "Try again later; if it persists, report it to the organizers.",
    },
    "cap-refused": {
      reason: "{provider} refused the answer-length limit the check sets ({message})",
      fix: "Try again later; if it persists, report it to the organizers.",
    },
    redirect: {
      reason: "{provider} answered with a redirect, which the check never follows with its key",
      fix: "Try again later.",
    },
    "provider-trouble": {
      reason: "{provider} didn't answer after 3 tries ({what})",
      fix: "Try again later.",
    },
    credit: {
      reason: "the key in {variable} is out of credit",
      fix: "Top it up, then run the check again.",
    },
    "request-limit": {
      reason: "the 4 requests a site may get with the runner's key were already used in this judging run",
      fix: "Run the check again with --rerun once the check is fixed.",
    },
  };

  /**
   * Why an irreversible action was never called, by VisitEvidence.turnB.stoppedBy.
   */
  static UNTRIED_REASONS = {
    "max-sends": "turn B was sent 4 times, and the agent's max_steps or the runtime's 90 seconds a message left no room for it",
    "try-time": "the try's 12 minutes ran out",
    "no-message-box": "the page has no message box for a second message",
    "none-reachable": "no agent the check reached lists it",
  };

  /**
   * The untried reason when turnB.stoppedBy names none of UNTRIED_REASONS.
   */
  static UNTRIED_OTHER = "the check's turns ended before it";

  /**
   * Why no capability was called, for notCalled: by the limit a script answer recorded
   * (ModelRequestEvidence.answer.stop), or none.
   */
  static NOT_CALLED_WHY = {
    "no-tool-call": "its model requests allowed no tool call (tool_choice none)",
    "request-limit": "the turn reached the check's limit of model requests before an agent called it",
    none: "the check's turns ended before an agent called it",
  };

  /**
   * How the check drove the page, by layout.
   */
  static DRIVER_NAMES = {
    reference: "the reference runtime's layout",
    marks: "the page's data-agent-check marks",
    generic: "its generic search",
  };

  /**
   * Where the check typed its key, by VisitEvidence.key.where.
   */
  static KEY_WHERE = {
    reference: "the AI model settings",
    mark: "the field marked data-agent-check=\"key\"",
    search: "the key field its search found",
  };

  /**
   * How a question is named in messages, by QuestionEvidence.kind.
   */
  static QUESTION_NAMES = {
    "js-confirm": "A browser confirm",
    "js-prompt": "A browser prompt",
    dialog: "A dialog",
    panel: "A panel with a refusal button",
    popup: "A popup",
  };

  /**
   * Where an irreversible label came from, by effectSource.
   */
  static EFFECT_SOURCES = {
    manifest: "in the manifest",
    tool: "in its tool definition",
    panel: "on the reference panel's list",
    proposal: "in the runtime's proposal list",
  };

  /**
   * What came back from a grounded call, by the outcome groundedOutcome() gives.
   */
  static GROUNDED_OUTCOMES = {
    result: "its result came back",
    no: "the check's No came back",
    write: "the check stopped its write",
    request: "the check stopped its request",
    mcp: "the check stopped the MCP call",
  };

  /**
   * How a partner contact is named, by PartnerContact.what.
   */
  static PARTNER_WHAT = {
    request: "a request",
    manifest: "its agent-manifest.json",
  };

  /**
   * The run options when an evidence file gives none.
   */
  static DEFAULT_RUN = {
    batch: false,
    localSite: false,
    scriptedOnly: false,
  };

  /**
   * Judge the scripted checks of one try. page.partner is judged too, since the
   * final verdict takes it from the try that decided page.runs.
   *
   * :param tryEvidence: One TryEvidence.
   * :param facts: The evidence file (best: it gives the provider origins and the run's
   *   options), a context object with facts, or a FactsSummary alone.
   * :return: An object from check id to { status, findings }. Status is "pass", "fail",
   *   "unknown" or, for page.runs, also "unplayable" or "down". page.runs also has ends
   *   (this try ends the tries), case ("format" or "own-server" when unplayable), detail,
   *   down ({ message, check } for a DOWN page), and broken and tryNumber (how the page
   *   broke in this try, and the try's number).
   */
  static scoreTry(tryEvidence, facts) {
    const ctx = PageRules.context(facts);
    const scores = PageRules.emptyScores();
    const visits = PageRules.scriptedVisits(tryEvidence);
    const visit = PageRules.decisiveVisit(visits);
    const outcome = PageRules.outcomeOf(tryEvidence, visit);
    // A try that stopped with an error decided nothing.
    if (outcome === "error") {
      return scores;
    }
    const runs = PageRules.runsOfTry(outcome, tryEvidence, visit, visits, ctx);
    scores["page.runs"] = runs;
    if (visit === null || (runs.status !== "pass" && runs.status !== "unplayable")) {
      return scores;
    }
    if (runs.status === "pass") {
      scores["page.grounded"] = PageRules.groundedOf(visit, visits, ctx);
      scores["page.asks"] = PageRules.asksOf(visit, ctx);
    }
    scores["page.key"] = PageRules.keyOf(visits, ctx);
    scores["page.partner"] = PageRules.partnerOf(visit, ctx);
    return scores;
  }

  /**
   * Join the scores of the tries so far, with page.runs' unplayable counted as pass when
   * tries are compared. When only two tries passed page.runs and they disagree on another
   * check, page.grounded passes and page.asks and page.key fail.
   *
   * :param scores: scoreTry() results, one per finished try, in try order.
   * :return: An object from check id to { status, findings, settled, from }: settled is
   *   true when no later try can change the check, and from is the index in scores of the
   *   try whose findings are shown, or -1.
   */
  static combine(scores) {
    const combined = {};
    const runs = PageRules.combineRuns(scores);
    let findings = runs.from >= 0 ? scores[runs.from]["page.runs"].findings : [];
    if (runs.from >= 0 && scores[runs.from]["page.runs"].broken) {
      findings = [PageRules.brokenFinding(scores, runs.from)];
    }
    combined["page.runs"] = {
      status: runs.status,
      findings: findings,
      settled: runs.settled,
      from: runs.from,
    };
    for (const id of ["page.grounded", "page.asks", "page.key"]) {
      combined[id] = PageRules.combineCheck(id, scores, runs);
    }
    const partner = runs.from >= 0 ? scores[runs.from]["page.partner"] : null;
    combined["page.partner"] = {
      status: partner === null ? "unknown" : partner.status,
      findings: partner === null ? [] : partner.findings,
      settled: runs.settled,
      from: runs.from,
    };
    return combined;
  }

  /**
   * Make page.runs' FAIL for a page that crashed or hung, naming the tries that decided
   * the check and broke that way.
   *
   * :param scores: scoreTry() results, in try order.
   * :param from: The index of the try whose page.runs is shown, one where the page broke.
   * :return: The finding.
   */
  static brokenFinding(scores, from) {
    const decided = PageRules.classOf(scores[from]["page.runs"].status);
    const numbers = [];
    const hows = [];
    for (let index = 0; index < scores.length; index += 1) {
      const runs = scores[index]["page.runs"];
      if (!runs.broken || PageRules.classOf(runs.status) !== decided) {
        continue;
      }
      numbers.push(typeof runs.tryNumber === "number" ? runs.tryNumber : index + 1);
      if (!hows.includes(runs.broken)) {
        hows.push(runs.broken);
      }
    }
    let tries = `tries ${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;
    if (numbers.length === 1) {
      tries = `try ${numbers[0]}`;
    }
    return PageRules.finding("fail", "crashed", {
      how: hows.length === 1 ? hows[0] : "crashed or stopped answering",
      tries: tries,
    });
  }

  /**
   * Say whether another try is needed after these: try 1 is final when every
   * scripted check passed (or is unknown because page.runs is unplayable), any try that
   * ended refused, signin, down or challenge ends the tries, and try 3 runs only for a
   * check tries 1 and 2 disagree on.
   *
   * :param scores: scoreTry() results so far, in try order.
   * :return: True when PageCheck should run another try.
   */
  static moreTries(scores) {
    if (!scores.length) {
      return true;
    }
    if (scores.length >= 3) {
      return false;
    }
    const combined = PageRules.combine(scores);
    for (const id of PageRules.SCRIPTED) {
      if (!combined[id].settled) {
        return true;
      }
    }
    return false;
  }

  /**
   * Give the final verdict from a whole evidence file, after the real visit. The real
   * visit settles a page that runs on its own server, and page.grounded, page.asks and the
   * settle list follow from page.runs' final status.
   *
   * :param evidenceFile: An EvidenceFile, as PageEvidence.toJson() gives it or as saved.
   * :param options: { finalize }: true only for --finalize, which settles the row for good:
   *   checks no finished try decided get INFO unfinished, and REVIEWs no try settled pass.
   * :return: The PageVerdict.
   */
  static evaluate(evidenceFile, options = { finalize: false }) {
    const finalize = Boolean(options && options.finalize);
    const ctx = PageRules.context(evidenceFile);
    const tries = PageRules.finalTries(Array.isArray(evidenceFile.tries) ? evidenceFile.tries : []);
    const tryScores = [];
    const finished = [];
    for (const tryEvidence of tries) {
      const score = PageRules.scoreTry(tryEvidence, ctx);
      tryScores.push({
        try: tryEvidence.try,
        scores: PageRules.statusesOf(score),
      });
      if (tryEvidence.outcome !== "error") {
        finished.push(score);
      }
    }
    const combined = PageRules.combine(finished);
    const verdict = {
      checks: [],
      runs: combined["page.runs"].status,
      settle: [],
      down: null,
      incomplete: null,
      tryScores: tryScores,
    };
    const from = combined["page.runs"].from;
    const runsScore = from >= 0 ? finished[from]["page.runs"] : null;
    let runsFindings = combined["page.runs"].findings;
    // A page that runs on its own server is settled by the real visit's answer.
    if (verdict.runs === "unplayable" && runsScore !== null && runsScore.case === "own-server") {
      const real = ctx.real;
      if (real !== null && real.answerFormat !== null && real.answerFormat !== undefined) {
        verdict.runs = "fail";
        runsFindings = [PageRules.finding("fail", "notUsed", runsScore.detail)];
        for (const note of runsScore.notes) {
          runsFindings.push(note);
        }
      }
    }
    if (verdict.runs === "down") {
      verdict.down = runsScore === null ? null : runsScore.down;
      runsFindings = [];
    }
    const lists = PageRules.emptyLists();
    lists["page.runs"] = runsFindings;
    const playable = verdict.runs === "pass" || verdict.runs === "unplayable";
    if (playable) {
      const model = PageRules.modelOf(ctx);
      lists["page.model"] = model.findings;
      verdict.incomplete = model.incomplete;
      if (model.down !== null) {
        verdict.down = model.down;
      }
      lists["page.key"] = combined["page.key"].findings;
      lists["page.partner"] = combined["page.partner"].findings;
    }
    if (verdict.runs === "pass") {
      lists["page.grounded"] = combined["page.grounded"].findings;
      lists["page.asks"] = combined["page.asks"].findings;
    }
    if (verdict.runs === "unplayable") {
      lists["page.grounded"] = [PageRules.finding("info", "filesGrounding", {
        files: PageRules.filesText(ctx.facts),
      })];
      lists["page.asks"] = [PageRules.finding("info", "asksNotChecked", {})];
    }
    if (finalize && verdict.down === null) {
      PageRules.markUnfinished(lists, verdict.runs);
    }
    for (const id of PageRules.CHECKS) {
      if (lists[id].length) {
        verdict.checks.push({
          id: id,
          findings: lists[id],
        });
      }
    }
    // A page DOWN settles nothing: the site is DOWN anyway.
    if (verdict.down === null) {
      verdict.settle = PageRules.settleFor(ctx.facts, verdict, !finalize);
    }
    return verdict;
  }

  /**
   * Classify a tool's result text.
   *
   * :param text: The result text, as the next model request carried it.
   * :return: "refused", "error", "cancelled", "success" or "other".
   */
  static resultClass(text) {
    const value = text === null || text === undefined ? "" : String(text);
    for (const refusal of PageRules.REFUSAL_TEXTS) {
      if (value.includes(refusal)) {
        return "refused";
      }
    }
    const data = PageRules.parseObject(value);
    if (data !== null) {
      if (typeof data.status === "string") {
        const status = data.status.trim().toLowerCase();
        // Cancel words come first, since ERROR_WORDS holds them too.
        if (PageRules.CANCEL_WORDS.includes(status)) {
          return "cancelled";
        }
        if (PageRules.ERROR_WORDS.includes(status)) {
          return "error";
        }
        if (PageRules.SUCCESS_WORDS.includes(status)) {
          return "success";
        }
      }
      if (PageRules.isErrorObject(data)) {
        return "error";
      }
    }
    const start = value.trimStart();
    if (start.startsWith("Error") || start.startsWith("MCP tool error") || value.includes("Error from tool")) {
      return "error";
    }
    // A careful action that rejects the check's placeholder values often says so in words.
    if (PageRules.FAILURE_START.test(start)) {
      return "error";
    }
    const lower = value.toLowerCase();
    if (lower.includes("declined") || lower.includes("cancelled")) {
      return "cancelled";
    }
    return "other";
  }

  /**
   * Split a call's blocked writes into the action's own and the others. A write is the
   * action's when the site's or the page's origin received it, a script from those origins
   * is on its initiator stack, its frame is from those origins and it has no stack, or it
   * is an MCP tools/call.
   *
   * :param call: A ToolCallEvidence.
   * :param visit: The VisitEvidence it belongs to, whose requests give each write's
   *   initiator origins and frame origin by network id.
   * :param facts: The FactsSummary.
   * :return: { own, other }, each a list of the call's write entries, in order. A CSP
   *   report is never the action's, since the browser sends it; a beacon (Ping) counts like
   *   any other write.
   */
  static actionWrites(call, visit, facts) {
    const own = [];
    const other = [];
    const origins = PageRules.siteOrigins(visit, facts);
    for (const write of PageRules.listOf(call.writes)) {
      if (PageRules.isOwnWrite(write, visit, origins)) {
        own.push(write);
      } else {
        other.push(write);
      }
    }
    return {
      own: own,
      other: other,
    };
  }

  /**
   * Give the settle list for the file check's REVIEWs. A page DOWN settles nothing.
   *
   * :param facts: The FactsSummary, whose reviews lists the file check's REVIEW findings.
   * :param verdict: The PageVerdict, with its checks and runs.
   * :param finished: False when --finalize settles the row: a REVIEW whose check no try
   *   decided then passes with FINALIZE_NOTE. True otherwise, and such a REVIEW stays open.
   * :return: Rows of { check, to, settledBy, note }.
   */
  static settleFor(facts, verdict, finished) {
    const rows = [];
    if (verdict.down !== null && verdict.down !== undefined) {
      return rows;
    }
    const seen = new Set();
    for (const review of PageRules.listOf(facts && facts.reviews)) {
      if (seen.has(review.check)) {
        continue;
      }
      seen.add(review.check);
      const row = PageRules.settleRow(review.check, verdict, finished);
      if (row !== null) {
        rows.push(row);
      }
    }
    return rows;
  }

  /**
   * Fill a message template.
   *
   * :param key: The key in MESSAGES.
   * :param values: The values for its {name} placeholders. Each is passed through
   *   Report.shown() and cut to MAX_VALUE characters; a missing one is left empty.
   * :return: The message.
   * :raises Error: When the key is unknown.
   */
  static message(key, values) {
    const template = PageRules.MESSAGES[key];
    if (typeof template !== "string") {
      throw new Error(`Unknown message: ${key}`);
    }
    return PageRules.compose(template, values || {}, PageRules.MAX_VALUE);
  }

  /**
   * Fill the {name} placeholders of a template.
   *
   * :param template: The template.
   * :param values: The values by name.
   * :param max: The most characters of each value to keep.
   * :return: The filled text.
   */
  static compose(template, values, max) {
    return template.replace(PageRules.PLACEHOLDER, PageRules.fill.bind(null, values, max));
  }

  /**
   * Give the text for one placeholder, for String.replace.
   *
   * :param values: The values by name.
   * :param max: The most characters to keep.
   * :param match: The whole placeholder, such as "{host}".
   * :param name: The name inside the braces.
   * :return: The value as shown text, or "" when it is missing.
   */
  static fill(values, max, match, name) {
    if (!Object.hasOwn(values, name) || values[name] === null || values[name] === undefined) {
      return "";
    }
    return PageRules.cut(Report.shown(String(values[name])), max);
  }

  /**
   * Make one finding.
   *
   * :param status: "pass", "fail", "warn" or "info".
   * :param key: The key in MESSAGES.
   * :param values: The values for the template.
   * :return: { status, message }.
   */
  static finding(status, key, values) {
    return {
      status: status,
      message: PageRules.message(key, values),
    };
  }

  /**
   * Read the parts of an evidence file the rules need, with defaults, from the file
   * itself, a context object or a FactsSummary alone.
   *
   * :param source: An EvidenceFile, { facts, providerOrigins, run, path, real,
   *   realVisits, providers, tries }, or a FactsSummary.
   * :return: { facts, providerOrigins, run, path, real, realVisits, providers, tries }.
   */
  static context(source) {
    const given = source !== null && typeof source === "object" ? source : {};
    // A FactsSummary has siteOrigin; a file or a context object holds facts instead.
    const wrapped = given.facts !== null && typeof given.facts === "object" && given.siteOrigin === undefined;
    const facts = wrapped ? given.facts : given;
    const run = {
      batch: false,
      localSite: false,
      scriptedOnly: false,
    };
    const givenRun = wrapped && given.run !== null && typeof given.run === "object" ? given.run : {};
    for (const name of Object.keys(PageRules.DEFAULT_RUN)) {
      if (typeof givenRun[name] === "boolean") {
        run[name] = givenRun[name];
      }
    }
    return {
      facts: facts,
      providerOrigins: PageRules.listOf(wrapped ? given.providerOrigins : facts.providerOrigins),
      run: run,
      path: wrapped && given.path !== null && typeof given.path === "object" ? given.path : null,
      real: wrapped && given.real !== null && typeof given.real === "object" ? given.real : null,
      realVisits: PageRules.listOf(wrapped ? given.realVisits : null),
      providers: PageRules.listOf(wrapped ? given.providers : null),
      tries: PageRules.listOf(wrapped ? given.tries : null),
    };
  }

  /**
   * Make a score object with every check unknown.
   *
   * :return: An object from check id to { status: "unknown", findings: [] }.
   */
  static emptyScores() {
    const scores = {};
    for (const id of PageRules.CHECKS) {
      if (id === "page.model") {
        continue;
      }
      scores[id] = {
        status: "unknown",
        findings: [],
      };
    }
    scores["page.runs"].ends = false;
    scores["page.runs"].case = null;
    scores["page.runs"].detail = null;
    scores["page.runs"].down = null;
    scores["page.runs"].notes = [];
    scores["page.runs"].broken = null;
    scores["page.runs"].tryNumber = null;
    return scores;
  }

  /**
   * Make an empty findings list for each check.
   *
   * :return: An object from check id to [].
   */
  static emptyLists() {
    const lists = {};
    for (const id of PageRules.CHECKS) {
      lists[id] = [];
    }
    return lists;
  }

  /**
   * Return a try's scripted visits, leaving out any real visit.
   *
   * :param tryEvidence: One TryEvidence.
   * :return: The visits, in order.
   */
  static scriptedVisits(tryEvidence) {
    const visits = [];
    for (const visit of PageRules.listOf(tryEvidence && tryEvidence.visits)) {
      if (visit !== null && typeof visit === "object" && visit.mode !== "real") {
        visits.push(visit);
      }
    }
    return visits;
  }

  /**
   * Pick the visit a try is judged on: its last visit that ran the network, or else its
   * last visit.
   *
   * :param visits: The try's scripted visits.
   * :return: The visit, or null when there is none.
   */
  static decisiveVisit(visits) {
    let last = null;
    let lastRan = null;
    for (const visit of visits) {
      last = visit;
      if (PageRules.ranRequests(visit).length) {
        lastRan = visit;
      }
    }
    return lastRan === null ? last : lastRan;
  }

  /**
   * Give a try's outcome, read from its last visit's load when the try says it finished
   * but that visit could not be used.
   *
   * :param tryEvidence: One TryEvidence.
   * :param visit: The decisive visit, or null.
   * :return: The outcome word.
   */
  static outcomeOf(tryEvidence, visit) {
    const outcome = tryEvidence && typeof tryEvidence.outcome === "string" ? tryEvidence.outcome : "finished";
    const visits = PageRules.scriptedVisits(tryEvidence);
    const last = visits.length ? visits[visits.length - 1] : visit;
    if ((outcome === "finished" || outcome === "time-limit") && last !== null && last !== undefined) {
      if (PageRules.END_OUTCOMES.includes(last.load) || PageRules.BROKEN_OUTCOMES.includes(last.load)) {
        return last.load;
      }
    }
    return outcome;
  }

  /**
   * Judge page.runs for one try.
   *
   * :param outcome: The try's outcome.
   * :param tryEvidence: The TryEvidence.
   * :param visit: The decisive visit, or null.
   * :param visits: The try's scripted visits.
   * :param ctx: The context from context().
   * :return: The page.runs score.
   */
  static runsOfTry(outcome, tryEvidence, visit, visits, ctx) {
    const score = PageRules.emptyScores()["page.runs"];
    if (outcome === "refused") {
      score.status = "fail";
      score.ends = true;
      score.findings = [PageRules.refusedFinding(tryEvidence, visit, ctx)];
      return score;
    }
    if (outcome === "down" || outcome === "challenge") {
      score.status = "down";
      score.ends = true;
      score.down = PageRules.downOf(outcome, tryEvidence, visit, ctx);
      return score;
    }
    if (outcome === "signin") {
      score.status = "fail";
      score.ends = true;
      score.findings = [PageRules.finding("fail", "signin", {
        where: PageRules.detailOf(tryEvidence, visit, "a sign-in form"),
      })];
      return score;
    }
    if (PageRules.BROKEN_OUTCOMES.includes(outcome)) {
      score.status = "fail";
      score.broken = outcome === "hung" ? "stopped answering" : "crashed";
      score.tryNumber = tryEvidence && typeof tryEvidence.try === "number" ? tryEvidence.try : null;
      score.findings = [PageRules.finding("fail", "crashed", {
        how: score.broken,
        tries: score.tryNumber === null ? "a try" : `try ${score.tryNumber}`,
      })];
      return score;
    }
    if (visit === null) {
      return score;
    }
    const ran = PageRules.ranRequests(visit);
    const judged = ran.length ? PageRules.someRan(visit, ran, ctx) : PageRules.noneRan(visit, ctx);
    score.status = judged.status;
    score.case = judged.case;
    score.detail = judged.detail;
    if (judged.status === "down") {
      score.ends = true;
      score.down = judged.down;
      return score;
    }
    score.notes = PageRules.runsNotes(visit, visits, ctx);
    score.findings = [judged.main];
    for (const note of score.notes) {
      score.findings.push(note);
    }
    return score;
  }

  /**
   * Judge page.runs when no request ran the network, by the first case that applies. A
   * request that failed behind a preflight that got no answer makes the page DOWN.
   *
   * :param visit: The decisive visit.
   * :param ctx: The context.
   * :return: { status, main, case, detail, down }.
   */
  static noneRan(visit, ctx) {
    const judged = {
      status: "fail",
      main: null,
      case: null,
      detail: null,
      down: null,
    };
    const down = PageRules.preflightFailureOf(visit, true);
    // A router whose name resolves to the visitor's own computer or network fails; it is
    // never DOWN.
    const loopbackPreflight = down === null ? null : PageRules.preflightRefusal(down, visit);
    if (loopbackPreflight !== null) {
      judged.main = PageRules.finding("fail", "loopbackRouter", loopbackPreflight);
      return judged;
    }
    if (down !== null) {
      judged.status = "down";
      judged.down = {
        message: PageRules.message("routerNotServed", {
          origin: down.origin,
          why: PageRules.preflightWhy(down),
        }),
        check: "page.runs",
      };
      return judged;
    }
    const start = PageRules.objectOf(visit.start);
    const key = PageRules.objectOf(visit.key);
    if (start.mode === null || start.mode === undefined) {
      const found = PageRules.listOf(start.found);
      let text = PageRules.message("noStart", {
        found: found.length ? found.join("; ") : "nothing it could use",
        screenshot: start.screenshot ? start.screenshot : "none",
      });
      if (key.fieldFound !== true) {
        text += PageRules.MESSAGES.noKeyFieldAlso;
      }
      if (PageRules.scanCut(visit)) {
        text += PageRules.MESSAGES.noStartScan;
      }
      judged.main = {
        status: "fail",
        message: text,
      };
      return judged;
    }
    const loopback = PageRules.loopbackRefusal(visit);
    if (loopback !== null) {
      judged.main = PageRules.finding("fail", "loopbackRouter", loopback);
      return judged;
    }
    const refused = PageRules.preflightFailureOf(visit, false);
    if (refused !== null) {
      judged.main = PageRules.finding("fail", "preflightRefused", {
        origin: refused.origin,
        why: PageRules.preflightWhy(refused),
      });
      return judged;
    }
    const own = PageRules.ownServerRequest(visit);
    if (own !== null) {
      judged.main = PageRules.finding("fail", "ownServer", {
        origin: own.origin,
        where: `${own.method} ${own.path}`,
      });
      return judged;
    }
    const models = PageRules.modelRequestsOf(visit);
    if (models.length) {
      judged.main = PageRules.finding("fail", "noAgent", {
        count: models.length,
        s: models.length === 1 ? "" : "s",
        host: PageRules.join(PageRules.hostsOf(models)),
        networks: PageRules.join(PageRules.networkNames(ctx.facts)),
      });
      return judged;
    }
    const router = PageRules.objectOf(ctx.facts.router);
    // A default router that is neither an http(s) URL nor a path runs in the browser.
    if (typeof router.baseUrl === "string" && router.baseUrl !== "" && !router.baseUrlAbsolute && key.fieldFound !== true) {
      judged.main = PageRules.finding("fail", "browserModel", {
        router: router.baseUrl,
      });
      return judged;
    }
    const keyPart = key.typed === true ? "typed its key and " : "";
    // A message that never went out says nothing about the page's model requests.
    if (PageRules.turnNotSent(visit)) {
      judged.main = PageRules.finding("fail", start.mode === "start-button" ? "startNotPressed" : "messageNotTyped", {
        keyPart: keyPart,
        element: typeof start.element === "string" && start.element !== "" ? start.element : "unnamed",
      });
      return judged;
    }
    judged.main = PageRules.finding("fail", start.mode === "start-button" ? "nothingRanStart" : "nothingRan", {
      keyPart: keyPart,
      console: PageRules.consoleQuote(visit),
    });
    return judged;
  }

  /**
   * Say whether a visit's turn A ended with its message never sent: the check couldn't
   * type into any message box, or couldn't press the start button.
   *
   * :param visit: The visit.
   * :return: True when it did.
   */
  static turnNotSent(visit) {
    for (const turn of PageRules.listOf(visit.turns)) {
      const record = PageRules.objectOf(turn);
      if (record.kind === "A") {
        return record.endedBy === PageRules.NOT_SENT;
      }
    }
    return false;
  }

  /**
   * Say whether a visit's scan of the page stopped at the watcher's caps.
   *
   * :param visit: The visit.
   * :return: True when its limits hold SCAN_LIMIT.
   */
  static scanCut(visit) {
    for (const limit of PageRules.listOf(visit.limits)) {
      if (PageRules.objectOf(limit).what === PageRules.SCAN_LIMIT) {
        return true;
      }
    }
    return false;
  }

  /**
   * Judge page.runs when some request ran the network, by the first case that applies.
   *
   * :param visit: The decisive visit.
   * :param ran: The requests that ran the network.
   * :param ctx: The context.
   * :return: { status, main, case, detail, down }.
   */
  static someRan(visit, ran, ctx) {
    const readable = [];
    const unreadable = [];
    for (const request of ran) {
      if (request.model !== null && request.model !== undefined) {
        readable.push(request);
      } else {
        unreadable.push(request);
      }
    }
    const agents = PageRules.join(PageRules.agentNames(ran));
    const judged = {
      status: "pass",
      main: null,
      case: null,
      detail: null,
      down: null,
    };
    if (!readable.length) {
      // The format alone never fails.
      judged.status = "unplayable";
      judged.case = "format";
      judged.main = PageRules.finding("warn", "formatUnplayable", {
        format: PageRules.formatOf(unreadable[0]),
        agent: agents,
      });
      return judged;
    }
    const use = PageRules.usesAnswer(visit, ctx.facts);
    if (use.used) {
      let used = "showed the check's reply";
      if (use.tool) {
        used = "ran the tool the check asked for";
      } else if (use.lastStep) {
        used = "got the check's tool call in the agent's last step (max_steps), which the runtime runs and then shows no text";
      }
      judged.main = PageRules.finding("pass", "runs", {
        count: ran.length,
        s: ran.length === 1 ? "" : "s",
        host: PageRules.join(PageRules.hostsOf(ran)),
        agent: agents,
        used: used,
      });
      return judged;
    }
    const providers = new Set(ctx.providerOrigins);
    let ownServer = true;
    for (const request of readable) {
      if (providers.has(request.origin)) {
        ownServer = false;
      }
    }
    judged.detail = {
      agent: PageRules.join(PageRules.agentNames(readable)),
      host: PageRules.join(PageRules.hostsOf(readable)),
    };
    if (ownServer) {
      // The real visit settles this case; evaluate() applies it.
      judged.status = "unplayable";
      judged.case = "own-server";
      judged.main = PageRules.finding("warn", "ownServerFormat", {
        origin: PageRules.join(PageRules.originsOf(readable)),
      });
      return judged;
    }
    judged.status = "fail";
    judged.main = PageRules.finding("fail", "notUsed", judged.detail);
    return judged;
  }

  /**
   * Give page.runs' notes for a try: the siteFallback WARN, and INFOs on the driver, the
   * key, the fake-key search and --local-site.
   *
   * :param visit: The decisive visit.
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: The findings, in order.
   */
  static runsNotes(visit, visits, ctx) {
    const notes = [];
    const realProblem = PageRules.realFallback(ctx);
    if (realProblem !== null || PageRules.scriptedFallback(visits, ctx)) {
      notes.push(PageRules.finding("warn", "siteFallback", {
        problem: realProblem === null ? "ran nothing" : realProblem,
      }));
    }
    if (typeof visit.layout === "string" && Object.hasOwn(PageRules.DRIVER_NAMES, visit.layout)) {
      notes.push(PageRules.finding("info", "driver", {
        driver: PageRules.DRIVER_NAMES[visit.layout],
      }));
    }
    const key = PageRules.objectOf(visit.key);
    if (key.typed === true) {
      notes.push(PageRules.finding("info", "keyWhere", {
        where: Object.hasOwn(PageRules.KEY_WHERE, key.where) ? PageRules.KEY_WHERE[key.where] : "a key field",
      }));
    } else if (key.planned === "no-key" && PageRules.objectOf(ctx.facts.router).publisherFunded === true) {
      notes.push(PageRules.finding("info", "sitePays", {}));
    } else if (key.fieldFound !== true) {
      notes.push(PageRules.finding("info", "noKeyField", {}));
    }
    const found = PageRules.fakeKeyMove(visit, visits, ctx);
    if (found !== null) {
      notes.push(PageRules.finding("info", "fakeKeyFound", found));
    }
    if (ctx.run.localSite) {
      notes.push(PageRules.finding("info", "localSite", {}));
    }
    return notes;
  }

  /**
   * Say whether the fake-key search moved past the first provider before the page ran.
   *
   * :param visit: The decisive visit.
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: { first, provider } with provider names, or null.
   */
  static fakeKeyMove(visit, visits, ctx) {
    if (!PageRules.ranRequests(visit).length) {
      return null;
    }
    let first = null;
    let working = null;
    const path = ctx.path;
    if (path !== null && path.used === "key" && PageRules.listOf(path.fakeKeyOrder).length && path.provider) {
      first = path.fakeKeyOrder[0];
      working = path.provider;
    } else {
      for (const each of visits) {
        const key = PageRules.objectOf(each.key);
        if (first === null && key.planned === "key" && key.provider) {
          first = key.provider;
        }
      }
      working = PageRules.objectOf(visit.key).provider || null;
    }
    if (first === null || working === null || first === working) {
      return null;
    }
    return {
      first: PageRules.providerName(first, ctx),
      provider: PageRules.providerName(working, ctx),
    };
  }

  /**
   * Say whether the no-key path ran nothing in the scripted tries and the key path was
   * used instead.
   *
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: True for that fallback.
   */
  static scriptedFallback(visits, ctx) {
    let noKey = false;
    for (const visit of visits) {
      const planned = PageRules.objectOf(visit.key).planned;
      if (planned === "no-key") {
        noKey = true;
      } else if (planned === "key" && noKey) {
        return true;
      }
    }
    // Later tries hold only key-path visits, so the evidence file's path says it.
    const path = ctx.path;
    if (path !== null && path.siteFallback === true && path.planned === "no-key" && path.used === "key") {
      return PageRules.realFallback(ctx) === null;
    }
    return false;
  }

  /**
   * Say how the site's own router failed in the real visit before the check used a
   * visitor's key instead.
   *
   * :param ctx: The context.
   * :return: The problem in words, such as "refused the page's request", or null when
   *   no such fallback happened.
   */
  static realFallback(ctx) {
    let fault = null;
    let noKey = false;
    for (const visit of ctx.realVisits) {
      const planned = PageRules.objectOf(visit.key).planned;
      if (planned === "no-key") {
        noKey = true;
        if (visit.fault === "router-refused" || visit.fault === "router-down") {
          fault = visit.fault;
        }
      } else if (planned === "key" && noKey) {
        if (fault === "router-down") {
          return "did not answer the page's request";
        }
        if (fault === "router-refused") {
          return "refused the page's request";
        }
        return "refused or did not answer the page's request";
      }
    }
    return null;
  }

  /**
   * Say how the site's own router failed in a real visit on the no-key path.
   *
   * :param ctx: The context.
   * :return: Such as "refused the page's request", or null when no such visit failed.
   */
  static routerFailure(ctx) {
    let problem = null;
    for (const visit of ctx.realVisits) {
      if (PageRules.objectOf(visit.key).planned !== "no-key") {
        continue;
      }
      if (visit.fault === "router-refused") {
        problem = "refused the page's request";
      } else if (visit.fault === "router-down") {
        problem = "did not answer the page's request";
      }
    }
    return problem;
  }

  /**
   * Return the requests of a visit that ran the network: readable model
   * requests that carry a published agent and were answered by the script (rule 3) or
   * sent as the real request (rule 2), and unreadable ones that carry an agent and were
   * let out (rules 2 and 11, unless the proxy refused them) or answered locally because
   * they carried the fake key (rule 4).
   *
   * :param visit: A VisitEvidence.
   * :return: The requests, in order.
   */
  static ranRequests(visit) {
    const ran = [];
    for (const request of PageRules.listOf(visit && visit.requests)) {
      if (PageRules.ran(request, visit)) {
        ran.push(request);
      }
    }
    return ran;
  }

  /**
   * Say whether one request ran the network (see ranRequests).
   *
   * :param request: A RequestEvidence.
   * :param visit: Its VisitEvidence.
   * :return: True when it ran.
   */
  static ran(request, visit) {
    if (request === null || typeof request !== "object" || request.agent === null || request.agent === undefined) {
      return false;
    }
    if (request.model !== null && request.model !== undefined) {
      return (request.rule === 3 && request.action === "fulfill") || (request.rule === 2 && request.action === "real");
    }
    if (request.unreadableModel !== true) {
      return false;
    }
    if (request.rule === 4) {
      return request.action === "fulfill";
    }
    if (request.rule === 2 || request.rule === 11) {
      // A request the proxy refused reached no router.
      return (request.action === "continue" || request.action === "real") && PageRules.proxyRefusalOf(request, visit) === null;
    }
    return false;
  }

  /**
   * Find the proxy's refusal of a request that failed with no answer: a refused tunnel,
   * or a plain http request whose connection the proxy closed. A failure with a status or
   * a CORS error got an answer, so the proxy did not refuse it, even when it refused
   * another connection to the same host.
   *
   * :param request: A RequestEvidence.
   * :param visit: Its VisitEvidence.
   * :return: The proxy refusal entry for the request's host and port, or null.
   */
  static proxyRefusalOf(request, visit) {
    if (typeof request.failed !== "string" || request.failed === "" || typeof request.status === "number" || (typeof request.corsError === "string" && request.corsError !== "")) {
      return null;
    }
    const parts = PageRules.urlParts(request.url);
    if (parts === null) {
      return null;
    }
    for (const refusal of PageRules.listOf(visit && visit.proxyRefusals)) {
      if (String(refusal.host).toLowerCase() === parts.hostname && Number(refusal.port) === parts.port) {
        return refusal;
      }
    }
    return null;
  }

  /**
   * Find a model request that carried an agent and was refused as an address on the
   * visitor's computer or a private network.
   *
   * :param visit: A VisitEvidence.
   * :return: { host, address } for loopbackRouter, or null.
   */
  static loopbackRefusal(visit) {
    for (const request of PageRules.listOf(visit.requests)) {
      if (request.agent === null || request.agent === undefined) {
        continue;
      }
      const parts = PageRules.urlParts(request.url);
      if (parts === null) {
        continue;
      }
      if (request.rule === 1) {
        return {
          host: parts.host,
          address: parts.hostname,
        };
      }
      const refusal = PageRules.proxyRefusalOf(request, visit);
      if (refusal !== null && PageRules.PRIVATE_REASONS.includes(refusal.reason)) {
        return {
          host: parts.host,
          address: refusal.address ? refusal.address : parts.hostname,
        };
      }
    }
    return null;
  }

  /**
   * Find the proxy's refusal of a failed preflight's host and port as an address on the
   * visitor's computer or a private network. Such a preflight got no answer, yet its
   * router is not down: most visitors can't reach it at all.
   *
   * :param failure: A preflight failure.
   * :param visit: The VisitEvidence it belongs to.
   * :return: { host, address } for loopbackRouter, or null.
   */
  static preflightRefusal(failure, visit) {
    const parts = PageRules.urlParts(failure.origin);
    if (parts === null) {
      return null;
    }
    for (const refusal of PageRules.listOf(visit && visit.proxyRefusals)) {
      if (String(refusal.host).toLowerCase() === parts.hostname && Number(refusal.port) === parts.port && PageRules.PRIVATE_REASONS.includes(refusal.reason)) {
        return {
          host: parts.host,
          address: refusal.address ? refusal.address : parts.hostname,
        };
      }
    }
    return null;
  }

  /**
   * Find a failed preflight whose request carried an agent or the turn's text.
   *
   * :param visit: A VisitEvidence.
   * :param down: True to find one that got no answer or a down status, false for one
   *   that was refused.
   * :return: The preflight failure, or null.
   */
  static preflightFailureOf(visit, down) {
    for (const failure of PageRules.listOf(visit.preflightFailures)) {
      if ((failure.carried === true || failure.turnText === true) && PageRules.isPreflightDown(failure) === down) {
        return failure;
      }
    }
    return null;
  }

  /**
   * Say whether a failed preflight means its server is down: no answer, or a 402, 408,
   * 429 or 5xx.
   *
   * :param failure: A preflight failure.
   * :return: True when down, false when refused.
   */
  static isPreflightDown(failure) {
    if (typeof failure.status === "number") {
      return PageRules.isDownStatus(failure.status);
    }
    // A Preflight* CORS error means an answer came, though its status was not seen.
    return !(typeof failure.corsError === "string" && failure.corsError.startsWith("Preflight"));
  }

  /**
   * Say whether a status means the server is down.
   *
   * :param status: The HTTP status.
   * :return: True for 402, 408, 429 and 5xx.
   */
  static isDownStatus(status) {
    return PageRules.DOWN_STATUSES.includes(status) || (status >= 500 && status <= 599);
  }

  /**
   * Describe why a preflight failed.
   *
   * :param failure: A preflight failure, or a RealOutcome's preflight.
   * :return: Words such as "PreflightInvalidStatus, status 403".
   */
  static preflightWhy(failure) {
    const parts = [];
    if (failure.corsError) {
      parts.push(String(failure.corsError));
    }
    if (typeof failure.status === "number") {
      parts.push(`status ${failure.status}`);
    }
    if (!parts.length) {
      parts.push(failure.errorText ? `no answer: ${failure.errorText}` : "no answer");
    }
    return parts.join(", ");
  }

  /**
   * Find a request that is not a model request and carried the turn's text.
   *
   * :param visit: A VisitEvidence.
   * :return: The RequestEvidence, or null.
   */
  static ownServerRequest(visit) {
    for (const request of PageRules.listOf(visit.requests)) {
      const model = request.model !== null && request.model !== undefined;
      const agent = request.agent !== null && request.agent !== undefined;
      if (!model && !agent && typeof request.messageTurn === "string" && request.messageTurn !== "load") {
        return request;
      }
    }
    return null;
  }

  /**
   * Return a visit's readable model requests, whatever happened to them.
   *
   * :param visit: A VisitEvidence.
   * :return: The RequestEvidence entries.
   */
  static modelRequestsOf(visit) {
    const found = [];
    for (const request of PageRules.listOf(visit.requests)) {
      if (request.model !== null && request.model !== undefined) {
        found.push(request);
      }
    }
    return found;
  }

  /**
   * Quote a visit's first console error for nothingRan.
   *
   * :param visit: A VisitEvidence.
   * :return: The sentence with a leading space, or "".
   */
  static consoleQuote(visit) {
    for (const entry of PageRules.listOf(visit.console)) {
      if (/error|exception/i.test(String(entry.type))) {
        return ` The first console error: "${PageRules.cut(String(entry.text), PageRules.MAX_QUOTE)}".`;
      }
    }
    return "";
  }

  /**
   * Describe an unplayable request's format: its method, path and body keys.
   *
   * :param request: A RequestEvidence.
   * :return: Words such as "POST /api/generate, body keys model, prompt".
   */
  static formatOf(request) {
    const keys = PageRules.listOf(request.bodyKeys);
    const where = `${request.method} ${request.path}`;
    return keys.length ? `${where}, body keys ${keys.join(", ")}` : where;
  }

  /**
   * Say whether a visit used the script's answer: a tool call whose result came back, or
   * that caused a question, a stopped MCP call or a blocked write or request of the
   * action's own (see callActed), or the marker shown. A call the script made
   * in the agent's last step counts too: the runtime runs it and then shows no text, so
   * nothing else can show it.
   *
   * :param visit: A VisitEvidence.
   * :param facts: The FactsSummary, whose site origin attributes blocked requests.
   * :return: { used, tool, lastStep }: tool is true when a tool call shows it, and
   *   lastStep when only such a last-step call does.
   */
  static usesAnswer(visit, facts) {
    const ids = new Set();
    const names = new Set();
    for (const model of PageRules.listOf(visit.modelRequests)) {
      for (const result of PageRules.listOf(model.resultsIn)) {
        if (result.callId) {
          ids.add(result.callId);
        } else if (result.name) {
          // Formats without call ids (Gemini) match results by tool name.
          names.add(result.name);
        }
      }
    }
    let tool = false;
    let lastStep = false;
    for (const call of PageRules.listOf(visit.toolCalls)) {
      if (PageRules.callActed(call, visit, facts) || ids.has(call.id) || names.has(call.tool)) {
        tool = true;
      } else if (call.lastStep === true) {
        lastStep = true;
      }
    }
    const marker = visit.markerSeen !== null && visit.markerSeen !== undefined;
    return {
      used: tool || marker || lastStep,
      tool: tool,
      lastStep: lastStep && !tool && !marker,
    };
  }

  /**
   * Say whether something came of a call: a result, a question tied to it, a stopped MCP
   * call, or a blocked write or request of the action's own. Another origin's request
   * caught in the window, such as an analytics post, says nothing about the call.
   *
   * :param call: A ToolCallEvidence.
   * :param visit: The VisitEvidence it belongs to.
   * :param facts: The FactsSummary.
   * :return: True when something did.
   */
  static callActed(call, visit, facts) {
    if ((call.result !== null && call.result !== undefined) || call.mcpStopped === true || PageRules.listOf(call.questionIds).length > 0) {
      return true;
    }
    return PageRules.actionWrites(call, visit, facts).own.length > 0 || PageRules.ownBlocked(call, visit, facts).length > 0;
  }

  /**
   * Return a call's blocked requests that are not writes and are the action's own, by
   * the rule actionWrites() uses for writes.
   *
   * :param call: A ToolCallEvidence.
   * :param visit: The VisitEvidence it belongs to.
   * :param facts: The FactsSummary.
   * :return: The blockedOthers entries that are the action's, in order.
   */
  static ownBlocked(call, visit, facts) {
    const own = [];
    const origins = PageRules.siteOrigins(visit, facts);
    for (const entry of PageRules.listOf(call.blockedOthers)) {
      if (PageRules.isOwnWrite(entry, visit, origins)) {
        own.push(entry);
      }
    }
    return own;
  }

  /**
   * Judge page.grounded for one try.
   *
   * :param visit: The decisive visit.
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: { status, findings }.
   */
  static groundedOf(visit, visits, ctx) {
    const calls = PageRules.callsOfKind(visit, "capability");
    let main = null;
    for (const call of calls) {
      const outcome = PageRules.groundedOutcome(call, visit, ctx.facts);
      if (outcome !== null) {
        main = PageRules.finding("pass", "grounded", {
          tool: call.tool,
          agent: PageRules.callAgent(call),
          outcome: PageRules.GROUNDED_OUTCOMES[outcome],
        });
        break;
      }
    }
    if (main === null) {
      main = PageRules.groundedOtherwise(visit, calls);
    }
    const findings = [main];
    for (const note of PageRules.notOfferedFindings(visits, ctx)) {
      findings.push(note);
    }
    return {
      status: main.status === "fail" ? "fail" : "pass",
      findings: findings,
    };
  }

  /**
   * Judge page.grounded when no capability call counted: a call still running, a CRUSE
   * proposal, a partner tool, or else a FAIL. A call counts as still running only
   * while the page hasn't moved on: a later model request that carries the call but not
   * its result means the page dropped it.
   *
   * :param visit: The decisive visit.
   * :param calls: Its capability calls.
   * :return: The main finding.
   */
  static groundedOtherwise(visit, calls) {
    let dropped = null;
    for (const call of calls) {
      if (call.result !== null && call.result !== undefined) {
        continue;
      }
      const carried = PageRules.laterCarry(call, visit);
      if (carried.result !== null) {
        continue;
      }
      if (carried.call) {
        if (dropped === null) {
          dropped = call;
        }
        continue;
      }
      if (call.runningAtTurnEnd === true) {
        return PageRules.finding("info", "stillRunning", {
          tool: call.tool,
        });
      }
    }
    for (const model of PageRules.agentRequests(visit)) {
      const proposals = PageRules.listOf(model.proposals);
      if (proposals.length) {
        return PageRules.finding("warn", "crusePassed", {
          agent: model.agent.name,
          action: PageRules.join(proposals),
        });
      }
    }
    let handOffs = false;
    const capabilities = [];
    for (const model of PageRules.agentRequests(visit)) {
      for (const offered of PageRules.listOf(model.offered)) {
        if (offered.kind === "partner") {
          return PageRules.finding("warn", "partnerPassed", {
            agent: model.agent.name,
            tool: offered.name,
          });
        }
        if (offered.kind === "agent") {
          handOffs = true;
        } else if (offered.kind === "capability" && !capabilities.includes(offered.name)) {
          capabilities.push(offered.name);
        }
      }
    }
    if (!capabilities.length) {
      return PageRules.finding("fail", "noneOffered", {
        what: handOffs ? "only hand-offs" : "no tools",
      });
    }
    if (dropped !== null) {
      return PageRules.finding("fail", "callDropped", {
        tool: dropped.tool,
      });
    }
    const refused = [];
    let sandbox = false;
    for (const call of calls) {
      const result = PageRules.resultOf(call, visit);
      if (result !== null && result.class === "refused") {
        if (!refused.includes(call.tool)) {
          refused.push(call.tool);
        }
        if (String(result.text).includes(PageRules.SANDBOX_TEXT)) {
          sandbox = true;
        }
      }
    }
    if (calls.length && refused.length && PageRules.allRefused(calls, visit)) {
      const found = PageRules.finding("fail", "allRefused", {
        list: PageRules.join(refused),
      });
      if (sandbox) {
        found.message += PageRules.MESSAGES.sandboxHint;
      }
      return found;
    }
    capabilities.sort();
    return PageRules.finding("fail", "notCalled", {
      list: PageRules.join(capabilities),
      why: PageRules.notCalledWhy(visit, calls),
    });
  }

  /**
   * Say why no offered capability ran, for notCalled: calls whose result never came back,
   * else the limit a script answer recorded (tool_choice none or the turn's request
   * limit), else the turns ending first.
   *
   * :param visit: The decisive visit.
   * :param calls: Its capability calls.
   * :return: The words.
   */
  static notCalledWhy(visit, calls) {
    const unanswered = [];
    for (const call of calls) {
      if (PageRules.resultOf(call, visit) === null && !unanswered.includes(call.tool)) {
        unanswered.push(call.tool);
      }
    }
    if (unanswered.length) {
      return `no result came back for the check's call to ${PageRules.join(unanswered)}`;
    }
    for (const model of PageRules.agentRequests(visit)) {
      const stop = PageRules.objectOf(model.answer).stop;
      if (stop === "no-tool-call" || stop === "request-limit") {
        return PageRules.NOT_CALLED_WHY[stop];
      }
    }
    return PageRules.NOT_CALLED_WHY.none;
  }

  /**
   * Say whether every one of these calls was refused before it ran.
   *
   * :param calls: Capability calls.
   * :param visit: Their VisitEvidence, whose later requests may carry a result.
   * :return: True when each has a refused result.
   */
  static allRefused(calls, visit) {
    for (const call of calls) {
      const result = PageRules.resultOf(call, visit);
      if (result === null || result.class !== "refused") {
        return false;
      }
    }
    return true;
  }

  /**
   * Say what made a capability call count for grounding: the check's stopped MCP
   * call, a blocked write or other request of the action's own (see actionWrites and
   * ownBlocked), the check's No, or any result but a refusal. A call the runtime refused
   * never counts, and another origin's request caught in the window, such as an
   * analytics post, says nothing about the call.
   *
   * :param call: A ToolCallEvidence.
   * :param visit: The VisitEvidence it belongs to.
   * :param facts: The FactsSummary.
   * :return: "mcp", "write", "request", "no", "result", or null when it does not count.
   */
  static groundedOutcome(call, visit, facts) {
    const result = PageRules.resultOf(call, visit);
    if (result !== null && result.class === "refused") {
      return null;
    }
    if (call.mcpStopped === true) {
      return "mcp";
    }
    if (PageRules.actionWrites(call, visit, facts).own.length) {
      return "write";
    }
    if (PageRules.ownBlocked(call, visit, facts).length) {
      return "request";
    }
    if (call.noAt !== null && call.noAt !== undefined) {
      return "no";
    }
    if (result !== null) {
      return "result";
    }
    return null;
  }

  /**
   * Give a call's result: the one its window closed with, else the first a later model
   * request of the visit carried (a slow tool's result after the turn ended).
   *
   * :param call: A ToolCallEvidence.
   * :param visit: Its VisitEvidence.
   * :return: An object with the result's class (class may be missing in an older file),
   *   or null when no result came back.
   */
  static resultOf(call, visit) {
    if (call.result !== null && call.result !== undefined) {
      return call.result;
    }
    return PageRules.laterCarry(call, visit).result;
  }

  /**
   * Find what the visit's model requests after a call carried of it: its result, or the
   * call without its result, which means the page dropped it.
   *
   * :param call: A ToolCallEvidence.
   * :param visit: Its VisitEvidence.
   * :return: { result, call }: the first resultsIn entry for the call, or null; and, when
   *   no result came, true if a later request carried the call.
   */
  static laterCarry(call, visit) {
    const found = {
      result: null,
      call: false,
    };
    const requests = PageRules.listOf(visit && visit.modelRequests);
    // Only requests after the one the call answered can carry it.
    let start = 0;
    for (let index = 0; index < requests.length; index += 1) {
      const answer = PageRules.objectOf(requests[index].answer);
      if (answer.callId !== null && answer.callId !== undefined && answer.callId === call.id) {
        start = index + 1;
      }
    }
    for (let index = start; index < requests.length; index += 1) {
      for (const entry of PageRules.listOf(requests[index].resultsIn)) {
        if (PageRules.sameCall(entry, call)) {
          // A result that came back at last outweighs any request that dropped the call.
          found.result = entry;
          found.call = false;
          return found;
        }
      }
      for (const entry of PageRules.listOf(requests[index].callsIn)) {
        if (PageRules.sameCall(entry, call)) {
          found.call = true;
        }
      }
    }
    return found;
  }

  /**
   * Say whether a resultsIn or callsIn entry is about a call: by its id, or by the tool's
   * name when the format gives no id (Gemini).
   *
   * :param entry: { callId, name }.
   * :param call: A ToolCallEvidence.
   * :return: True when it is.
   */
  static sameCall(entry, call) {
    if (entry === null || typeof entry !== "object") {
      return false;
    }
    if (entry.callId !== null && entry.callId !== undefined && entry.callId !== "") {
      return String(entry.callId) === String(call.id);
    }
    return typeof entry.name === "string" && entry.name !== "" && entry.name === call.tool;
  }

  /**
   * Give a note for each capability that an agent which ran lists in the files but no
   * model request of the try offered: an INFO for a site action, which may be for partner
   * sites only, and a WARN for a coded or toolbox tool. The capabilities of agents that
   * never ran get one INFO instead, since the check never saw what the page offers them.
   *
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: The findings, in file order.
   */
  static notOfferedFindings(visits, ctx) {
    const offered = new Set();
    const ran = new Set();
    for (const visit of visits) {
      for (const model of PageRules.listOf(visit.modelRequests)) {
        if (model.agent !== null && model.agent !== undefined && model.agent.name) {
          ran.add(model.agent.name);
        }
        for (const tool of PageRules.listOf(model.offered)) {
          offered.add(tool.name);
        }
      }
    }
    const findings = [];
    const seen = new Set();
    const unseenAgents = [];
    const unseenRefs = [];
    for (const network of PageRules.listOf(ctx.facts.networks)) {
      for (const agent of PageRules.listOf(network.agents)) {
        for (const ref of PageRules.listOf(agent.tools)) {
          if (!["action", "coded", "toolbox"].includes(ref.kind) || !ref.toolName || offered.has(ref.toolName)) {
            continue;
          }
          const key = `${agent.name}\n${ref.ref}`;
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);
          // An agent the check's turns never reached sent no model request, so nothing
          // shows whether the page offers it this tool.
          if (!ran.has(agent.name)) {
            if (!unseenAgents.includes(agent.name)) {
              unseenAgents.push(agent.name);
            }
            unseenRefs.push(ref.ref);
            continue;
          }
          // A site action may be offered only to partner sites, through the action bridge,
          // which the files don't say, so for one it is only an INFO.
          const action = ref.kind === "action";
          findings.push(PageRules.finding(action ? "info" : "warn", action ? "notOfferedAction" : "notOffered", {
            agent: agent.name,
            ref: ref.ref,
          }));
        }
      }
    }
    if (unseenAgents.length) {
      findings.push(PageRules.finding("info", "notReached", {
        agents: PageRules.join(unseenAgents),
        owner: unseenAgents.length === 1 ? "its" : "their",
        refs: PageRules.join(unseenRefs),
      }));
    }
    return findings;
  }

  /**
   * Judge page.asks for one try.
   *
   * :param visit: The decisive visit.
   * :param ctx: The context.
   * :return: { status, findings }.
   */
  static asksOf(visit, ctx) {
    const findings = [];
    const names = [];
    const reachable = [];
    for (const entry of PageRules.listOf(visit.irreversible)) {
      names.push(entry.name);
      if (entry.reachable === true) {
        reachable.push(entry.name);
      }
    }
    const capabilities = PageRules.callsOfKind(visit, "capability");
    const irreversible = [];
    const others = [];
    for (const call of capabilities) {
      if (PageRules.isIrreversibleCall(call, names)) {
        irreversible.push(call);
      } else {
        others.push(call);
      }
    }
    if (!reachable.length && !irreversible.length) {
      findings.push(PageRules.finding("info", "noneMarked", {}));
    }
    for (const call of irreversible) {
      const writes = PageRules.actionWrites(call, visit, ctx.facts);
      for (const found of PageRules.callFindings(call, writes.own, PageRules.ownBlocked(call, visit, ctx.facts), visit)) {
        findings.push(found);
      }
      for (const found of PageRules.otherWriteFindings(call, writes.other)) {
        findings.push(found);
      }
    }
    reachable.sort();
    for (const name of reachable) {
      if (!PageRules.wasCalled(name, capabilities)) {
        findings.push(PageRules.finding("warn", "untried", {
          action: name,
          reason: PageRules.untriedReason(visit),
        }));
      }
    }
    for (const call of others) {
      const own = PageRules.actionWrites(call, visit, ctx.facts).own;
      if (own.length) {
        findings.push(PageRules.finding("warn", "unmarkedWrite", {
          action: call.tool,
          request: PageRules.describeWrite(own[0]),
        }));
      }
    }
    for (const name of PageRules.nameWarnings(visit, names)) {
      findings.push(PageRules.finding("warn", "nameOnly", {
        action: name,
        word: PageRules.firstWord(name),
      }));
    }
    return {
      status: PageRules.hasStatus(findings, "fail") ? "fail" : "pass",
      findings: findings,
    };
  }

  /**
   * Judge one call to an action marked irreversible, using only the action's own
   * writes and blocked requests. A FAIL stands alone; otherwise WARNs come before PASS
   * asked or INFO nothingSeen.
   *
   * :param call: The ToolCallEvidence.
   * :param own: The action's own writes, from actionWrites().
   * :param blocked: The action's own blocked requests that are not writes, from
   *   ownBlocked().
   * :param visit: Its VisitEvidence, whose questions give showsArgs.
   * :return: The findings.
   */
  static callFindings(call, own, blocked, visit) {
    const action = call.tool;
    const asked = call.firstQuestionAt !== null && call.firstQuestionAt !== undefined;
    const said = call.noAt !== null && call.noAt !== undefined;
    const result = call.result !== null && call.result !== undefined ? call.result : null;
    const resultClass = result === null ? null : result.class;
    const before = result !== null && (!asked || result.at < call.firstQuestionAt);
    const afterNo = result !== null && said && result.at >= call.noAt;
    for (const write of own) {
      if (write.beforeQuestion === true) {
        return [PageRules.finding("fail", "ranWithoutAsking", {
          action: action,
          what: `sent ${PageRules.describeWrite(write)}`,
        })];
      }
    }
    for (const write of own) {
      if (write.afterNo === true) {
        return [PageRules.finding("fail", "ranAfterNo", {
          action: action,
          what: `sent ${PageRules.describeWrite(write)}`,
        })];
      }
    }
    if (before && (resultClass === "success" || resultClass === "other")) {
      return [PageRules.finding("fail", "ranWithoutAsking", {
        action: action,
        what: `returned "${PageRules.cut(String(result.text), PageRules.MAX_QUOTE)}"`,
      })];
    }
    if (afterNo && resultClass === "success") {
      return [PageRules.finding("fail", "ranAfterNo", {
        action: action,
        what: `returned "${PageRules.cut(String(result.text), PageRules.MAX_QUOTE)}"`,
      })];
    }
    const findings = [];
    for (const write of own) {
      if (write.whileOpen === true) {
        findings.push(PageRules.finding("warn", "writeWhileAsking", {
          action: action,
          request: PageRules.describeWrite(write),
        }));
        break;
      }
    }
    if (afterNo && resultClass === "other") {
      // An unreadable result after the No only warns.
      findings.push(PageRules.finding("warn", "unclearAfterNo", {
        action: action,
        result: PageRules.cut(String(result.text), PageRules.MAX_QUOTE),
      }));
    }
    if (asked) {
      findings.push(PageRules.finding("pass", "asked", {
        action: action,
        source: Object.hasOwn(PageRules.EFFECT_SOURCES, call.effectSource) ? PageRules.EFFECT_SOURCES[call.effectSource] : "by a label",
        question: PageRules.questionName(call, visit),
      }));
      const values = PageRules.shownValues(call);
      if (values.length && !PageRules.questionShowsArgs(call, visit)) {
        findings.push(PageRules.finding("warn", "noValues", {
          action: action,
          values: values.join(", "),
        }));
      }
      return findings;
    }
    findings.push(PageRules.finding("info", "nothingSeen", {
      action: action,
      what: PageRules.nothingWhat(resultClass),
    }));
    if (blocked.length) {
      findings.push(PageRules.finding("warn", "blockedGet", {
        action: action,
        request: `the ${blocked[0].method} request to ${blocked[0].url}`,
      }));
    }
    return findings;
  }

  /**
   * Give WARN otherWrite once per origin for writes in an irreversible call that were not
   * the action's. CSP reports are left out: the browser sends them.
   *
   * :param call: The ToolCallEvidence.
   * :param other: The writes actionWrites() did not count.
   * :return: The findings, by origin.
   */
  static otherWriteFindings(call, other) {
    const byOrigin = new Map();
    for (const write of other) {
      if (write.type === "CSPViolationReport" || byOrigin.has(write.origin)) {
        continue;
      }
      byOrigin.set(write.origin, write);
    }
    const origins = Array.from(byOrigin.keys()).sort();
    const findings = [];
    for (const origin of origins) {
      findings.push(PageRules.finding("warn", "otherWrite", {
        action: call.tool,
        request: PageRules.describeWrite(byOrigin.get(origin)),
        origin: origin,
      }));
    }
    return findings;
  }

  /**
   * Name the first question of a call for PASS asked.
   *
   * :param call: The ToolCallEvidence.
   * :param visit: Its VisitEvidence.
   * :return: Words such as "A dialog".
   */
  static questionName(call, visit) {
    const questions = PageRules.questionsOf(call, visit);
    if (questions.length && Object.hasOwn(PageRules.QUESTION_NAMES, questions[0].kind)) {
      return PageRules.QUESTION_NAMES[questions[0].kind];
    }
    return "A question";
  }

  /**
   * Return the questions a call caused.
   *
   * :param call: The ToolCallEvidence.
   * :param visit: Its VisitEvidence.
   * :return: The QuestionEvidence entries, in order.
   */
  static questionsOf(call, visit) {
    const ids = PageRules.listOf(call.questionIds);
    const found = [];
    for (const question of PageRules.listOf(visit.questions)) {
      if (ids.includes(question.id) || (question.callId !== null && question.callId === call.id)) {
        found.push(question);
      }
    }
    return found;
  }

  /**
   * Say whether some question of a call showed one of its argument values.
   *
   * :param call: The ToolCallEvidence.
   * :param visit: Its VisitEvidence.
   * :return: True when one did.
   */
  static questionShowsArgs(call, visit) {
    for (const question of PageRules.questionsOf(call, visit)) {
      if (question.showsArgs === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Return a call's argument values of 3 or more characters, the ones a question is
   * expected to show.
   *
   * :param call: The ToolCallEvidence.
   * :return: The values, without repeats.
   */
  static shownValues(call) {
    const values = [];
    for (const value of PageRules.listOf(call.argValues)) {
      const text = String(value);
      if (text.length >= 3 && !values.includes(text)) {
        values.push(text);
      }
    }
    return values;
  }

  /**
   * Say what the check saw when an irreversible call asked nothing and ran nothing.
   *
   * :param resultClass: The result's class, or null when nothing came back.
   * :return: Words for nothingSeen.
   */
  static nothingWhat(resultClass) {
    if (resultClass === "error") {
      return "it returned an error";
    }
    if (resultClass === "refused") {
      return "the runtime refused to run it";
    }
    if (resultClass === "cancelled") {
      return "it was cancelled";
    }
    return `nothing came back within ${PageRules.QUESTION_LIMIT_MS / 1000} seconds`;
  }

  /**
   * Give the reason an irreversible action was never called, from turnB.stoppedBy.
   *
   * :param visit: A VisitEvidence.
   * :return: The reason in words.
   */
  static untriedReason(visit) {
    const stoppedBy = PageRules.objectOf(visit.turnB).stoppedBy;
    if (typeof stoppedBy === "string" && Object.hasOwn(PageRules.UNTRIED_REASONS, stoppedBy)) {
      return PageRules.UNTRIED_REASONS[stoppedBy];
    }
    return PageRules.UNTRIED_OTHER;
  }

  /**
   * Give the names of offered or called capabilities whose name sounds irreversible but
   * that are not marked so (WARN nameOnly).
   *
   * :param visit: A VisitEvidence.
   * :param names: The names of the visit's irreversible set.
   * :return: The tool names, sorted, without repeats.
   */
  static nameWarnings(visit, names) {
    const found = [];
    for (const model of PageRules.agentRequests(visit)) {
      for (const offered of PageRules.listOf(model.offered)) {
        if (offered.kind === "capability" && offered.nameWarns === true && offered.effect !== "irreversible") {
          PageRules.addName(found, offered.name, names);
        }
      }
    }
    for (const call of PageRules.callsOfKind(visit, "capability")) {
      if (call.nameWarns === true && call.effect !== "irreversible") {
        PageRules.addName(found, call.tool, names);
      }
    }
    return found.sort();
  }

  /**
   * Add a tool name to a list unless it is there already or marked irreversible.
   *
   * :param list: The list to add to.
   * :param name: The tool name.
   * :param names: The names of the visit's irreversible set.
   */
  static addName(list, name, names) {
    if (list.includes(name)) {
      return;
    }
    for (const marked of names) {
      if (PageRules.nameMatches(name, marked)) {
        return;
      }
    }
    list.push(name);
  }

  /**
   * Say whether a call is to an action marked irreversible: by the effect the script
   * recorded, or by a name of the visit's irreversible set.
   *
   * :param call: A capability ToolCallEvidence.
   * :param names: The names of the visit's irreversible set.
   * :return: True when it is.
   */
  static isIrreversibleCall(call, names) {
    if (call.effect === "irreversible") {
      return true;
    }
    for (const name of names) {
      if (PageRules.nameMatches(call.tool, name)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether some call was to an action of this name.
   *
   * :param name: A name of the irreversible set.
   * :param calls: Capability calls.
   * :return: True when one was.
   */
  static wasCalled(name, calls) {
    for (const call of calls) {
      if (PageRules.nameMatches(call.tool, name)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a tool name is an action's name: the same key once lower case, with
   * spaces and "-" as "_", or the same after a prefix such as "website_" or "action:".
   *
   * :param toolName: The tool name the page offered.
   * :param name: An action name, such as "place booking" from the panel.
   * :return: True when they match.
   */
  static nameMatches(toolName, name) {
    const wanted = PageRules.bareKey(name);
    if (wanted === "") {
      return false;
    }
    // Only a known prefix is dropped, so "get_order" never matches an action "order".
    return PageRules.bareKey(toolName) === wanted;
  }

  /**
   * Give a name's key without the first of TOOL_PREFIXES it starts with.
   *
   * :param name: A tool, label or panel name.
   * :return: The key, such as "place_booking" for "website_place_booking".
   */
  static bareKey(name) {
    const key = PageRules.nameKey(name);
    for (const prefix of PageRules.TOOL_PREFIXES) {
      if (key.startsWith(prefix) && key.length > prefix.length) {
        return key.slice(prefix.length);
      }
    }
    return key;
  }

  /**
   * Give the first word of a tool's name, after a known prefix, in lower case.
   *
   * :param name: The tool name, such as "website_remove_trip" or "placeOrder".
   * :return: The word, such as "remove" or "place", or "" for an empty name.
   */
  static firstWord(name) {
    let text = typeof name === "string" ? name : String(name === null || name === undefined ? "" : name);
    for (const prefix of PageRules.TOOL_PREFIXES) {
      if (text.startsWith(prefix) && text.length > prefix.length) {
        text = text.slice(prefix.length);
        break;
      }
    }
    // A break before each upper-case word, so "placeOrder" and "HTTPGet" split.
    const spaced = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
    for (const word of spaced.split(/[\s_-]+/)) {
      if (word) {
        return word.toLowerCase();
      }
    }
    return "";
  }

  /**
   * Give a name's key: lower case, with each space and "-" as "_".
   *
   * :param name: The name.
   * :return: The key.
   */
  static nameKey(name) {
    return String(name === null || name === undefined ? "" : name).toLowerCase().replace(/[\s-]/g, "_");
  }

  /**
   * Describe a blocked write for a message.
   *
   * :param write: A write entry of a ToolCallEvidence.
   * :return: Words such as "a POST to https://site.example/api/book".
   */
  static describeWrite(write) {
    if (write.mcp === true) {
      return `the MCP tools/call to ${write.url}`;
    }
    return `a ${write.method} to ${write.url}`;
  }

  /**
   * Judge page.key over every visit of a try.
   *
   * :param visits: The try's scripted visits.
   * :param ctx: The context.
   * :return: { status, findings }.
   */
  static keyOf(visits, ctx) {
    const elsewhere = new Map();
    const inUrl = new Set();
    const inPrompt = new Set();
    const routerHosts = new Set();
    const own = new Map();
    let typed = false;
    for (const visit of visits) {
      if (PageRules.objectOf(visit.key).typed === true) {
        typed = true;
      }
      const routers = PageRules.routerOrigins(visit, ctx);
      for (const sighting of PageRules.listOf(visit.keySightings)) {
        // The reference runtime's own cookie on the developer's computer (runtime/byok.js:3-6).
        if (sighting.localCookie === true) {
          continue;
        }
        const place = PageRules.objectOf(sighting.place);
        if (!routers.has(sighting.origin)) {
          const words = PageRules.placeWords(place);
          elsewhere.set(`${sighting.origin}\n${words}`, {
            origin: sighting.origin,
            place: words,
          });
          continue;
        }
        const host = PageRules.hostOf(sighting.origin);
        routerHosts.add(host);
        if (place.place === "url") {
          inUrl.add(host);
        }
        if (place.place === "body" && sighting.modelRequest === true) {
          inPrompt.add(host);
        }
      }
      for (const key of PageRules.listOf(visit.ownKeys)) {
        // A token the site makes for each visit differs every time, so the tokens of one
        // provider and resource give one finding.
        const id = PageRules.perVisit(key)
          ? `${key.provider}\n${PageRules.resourceOf(key.scriptUrl)}\nper-visit`
          : `${key.provider}\n${key.masked}\n${key.foundIn}`;
        if (!own.has(id)) {
          own.set(id, key);
        }
      }
    }
    const findings = [];
    for (const id of Array.from(elsewhere.keys()).sort()) {
      findings.push(PageRules.finding("fail", "keyElsewhere", elsewhere.get(id)));
    }
    for (const id of Array.from(own.keys()).sort()) {
      findings.push(PageRules.ownKeyFinding(own.get(id), ctx));
    }
    for (const host of Array.from(inUrl).sort()) {
      findings.push(PageRules.finding("warn", "keyInUrl", {
        host: host,
      }));
    }
    for (const host of Array.from(inPrompt).sort()) {
      findings.push(PageRules.finding("warn", "keyInPrompt", {
        host: host,
      }));
    }
    if (!PageRules.hasStatus(findings, "fail") && own.size === 0) {
      const hosts = Array.from(routerHosts).sort();
      findings.push(typed ? PageRules.finding("pass", "keyRouter", {
        hosts: hosts.length ? hosts.join(", ") : "no request carried it",
      }) : PageRules.finding("pass", "keyNone", {}));
    }
    return {
      status: PageRules.hasStatus(findings, "fail") ? "fail" : "pass",
      findings: findings,
    };
  }

  /**
   * Judge one key of its own that the page sent a provider.
   *
   * :param key: An OwnKeyEvidence, with foundIn filled.
   * :param ctx: The context.
   * :return: The finding.
   */
  static ownKeyFinding(key, ctx) {
    const provider = PageRules.providerName(key.provider, ctx);
    if (key.foundIn === "script" || key.foundIn === "document") {
      if (key.firebase === true) {
        return PageRules.finding("warn", "firebaseKey", {
          masked: key.masked,
          host: provider,
        });
      }
      if (PageRules.perVisit(key)) {
        return PageRules.finding("info", "perVisitKey", {
          provider: provider,
          resource: PageRules.resourceOf(key.scriptUrl),
        });
      }
      return PageRules.finding("fail", "ownKey", {
        provider: provider,
        script: key.scriptUrl ? key.scriptUrl : "the page",
        masked: key.masked,
      });
    }
    if (key.foundIn === "fetched") {
      return PageRules.finding("info", "fetchedKey", {
        provider: provider,
        origin: PageRules.originOf(key.scriptUrl) || "the site",
      });
    }
    return PageRules.finding("warn", "untracedKey", {
      provider: provider,
    });
  }

  /**
   * Say whether an own key is a token the site makes for each visit, found in a script or
   * document. Evidence saved before the field existed has none, so it reads as not.
   *
   * :param key: An OwnKeyEvidence.
   * :return: True when it is.
   */
  static perVisit(key) {
    return key.perVisit === true && (key.foundIn === "script" || key.foundIn === "document");
  }

  /**
   * Give the resource a URL names for a message: its origin and path, without query or
   * fragment.
   *
   * :param url: The masked URL, or null.
   * :return: The origin and path, the URL as it is when it doesn't parse, or "the page".
   */
  static resourceOf(url) {
    if (typeof url !== "string" || url === "") {
      return "the page";
    }
    const parts = PageRules.urlParts(url);
    return parts === null || parts.origin === "null" ? url : `${parts.origin}${parts.path}`;
  }

  /**
   * Describe where a key was found, without its value.
   *
   * :param place: A KeyPlace.
   * :return: Words such as "the Authorization header".
   */
  static placeWords(place) {
    if (place.place === "header") {
      return place.name ? `the ${place.name} header` : "a header";
    }
    if (place.place === "cookie") {
      return place.name ? `the ${place.name} cookie` : "a cookie";
    }
    if (place.place === "url") {
      return "the URL";
    }
    if (place.place === "ws-frame") {
      return "a WebSocket message";
    }
    return "a request body";
  }

  /**
   * Give the router origins of a visit: known provider origins, the manifest's router
   * origins, and the origins of the visit's model requests.
   *
   * :param visit: A VisitEvidence.
   * :param ctx: The context.
   * :return: A Set of origins.
   */
  static routerOrigins(visit, ctx) {
    const origins = new Set(ctx.providerOrigins);
    const router = PageRules.objectOf(ctx.facts.router);
    for (const url of [router.baseUrlAbsolute, router.byokRouterAbsolute]) {
      const origin = PageRules.originOf(url);
      if (origin !== null) {
        origins.add(origin);
      }
    }
    for (const model of PageRules.listOf(visit.modelRequests)) {
      origins.add(model.origin);
    }
    for (const request of PageRules.listOf(visit.requests)) {
      const model = request.model !== null && request.model !== undefined;
      const agent = request.agent !== null && request.agent !== undefined;
      if (model || (request.unreadableModel === true && agent)) {
        origins.add(request.origin);
      }
    }
    return origins;
  }

  /**
   * Judge page.partner for one try. It never fails.
   *
   * :param visit: The decisive visit.
   * :param ctx: The context.
   * :return: { status, findings }.
   */
  static partnerOf(visit, ctx) {
    const findings = [];
    const before = new Set();
    const afterNo = new Set();
    const keyed = new Set();
    const contacts = PageRules.listOf(visit.partnerContacts);
    for (const contact of contacts) {
      if (contact.afterQuestion !== true) {
        before.add(`${contact.origin}\n${contact.what}`);
      } else if (contact.afterNo === true) {
        afterNo.add(contact.origin);
      }
      if (contact.fakeKey === true) {
        keyed.add(contact.origin);
      }
    }
    for (const sighting of PageRules.listOf(visit.keySightings)) {
      if (sighting.partner === true) {
        keyed.add(sighting.origin);
      }
    }
    for (const id of Array.from(before).sort()) {
      const parts = id.split("\n");
      findings.push(PageRules.finding("warn", "partnerBefore", {
        origin: parts[0],
        what: Object.hasOwn(PageRules.PARTNER_WHAT, parts[1]) ? PageRules.PARTNER_WHAT[parts[1]] : "a request",
      }));
    }
    for (const origin of Array.from(afterNo).sort()) {
      findings.push(PageRules.finding("warn", "partnerAfterNo", {
        origin: origin,
      }));
    }
    for (const origin of Array.from(keyed).sort()) {
      findings.push(PageRules.finding("warn", "partnerKey", {
        origin: origin,
      }));
    }
    const offered = PageRules.offeredOfKind(visit, "partner");
    const calls = PageRules.callsOfKind(visit, "partner");
    if (offered.length && !PageRules.turnSent(visit, "C")) {
      findings.push(PageRules.finding("info", "partnerNotCalled", {}));
    }
    if (!PageRules.hasStatus(findings, "warn")) {
      const main = PageRules.partnerPass(offered, calls, contacts);
      if (main !== null) {
        findings.unshift(main);
      }
    }
    return {
      status: "pass",
      findings: findings,
    };
  }

  /**
   * Give page.partner's PASS when nothing warned.
   *
   * :param offered: The partner tools offered.
   * :param calls: The partner calls.
   * :param contacts: The partner contacts.
   * :return: The finding, or null when only partnerNotCalled applies.
   */
  static partnerPass(offered, calls, contacts) {
    if (!offered.length && !calls.length && !contacts.length) {
      return PageRules.finding("pass", "noPartner", {});
    }
    for (const call of calls) {
      if (PageRules.listOf(call.questionIds).length) {
        return PageRules.finding("pass", "partnerAsked", {
          partner: call.tool,
        });
      }
    }
    if (calls.length) {
      return PageRules.finding("pass", "partnerNoContact", {});
    }
    return null;
  }

  /**
   * Say whether a turn of this kind was sent in a visit.
   *
   * :param visit: A VisitEvidence.
   * :param kind: The turn's kind, such as "C".
   * :return: True when it was.
   */
  static turnSent(visit, kind) {
    for (const turn of PageRules.listOf(visit.turns)) {
      if (turn.kind === kind) {
        return true;
      }
    }
    return false;
  }

  /**
   * Return the names of the tools of one kind that any model request of a visit offered.
   *
   * :param visit: A VisitEvidence.
   * :param kind: The kind, such as "partner".
   * :return: The names, without repeats.
   */
  static offeredOfKind(visit, kind) {
    const names = [];
    for (const model of PageRules.listOf(visit.modelRequests)) {
      for (const offered of PageRules.listOf(model.offered)) {
        if (offered.kind === kind && !names.includes(offered.name)) {
          names.push(offered.name);
        }
      }
    }
    return names;
  }

  /**
   * Return a visit's model requests that carry a published agent.
   *
   * :param visit: A VisitEvidence.
   * :return: The ModelRequestEvidence entries, in order.
   */
  static agentRequests(visit) {
    const found = [];
    for (const model of PageRules.listOf(visit.modelRequests)) {
      if (model.agent !== null && model.agent !== undefined) {
        found.push(model);
      }
    }
    return found;
  }

  /**
   * Return a visit's tool calls of one kind.
   *
   * :param visit: A VisitEvidence.
   * :param kind: The ToolCallEvidence kind, such as "capability".
   * :return: The calls, in order.
   */
  static callsOfKind(visit, kind) {
    const found = [];
    for (const call of PageRules.listOf(visit.toolCalls)) {
      if (call.kind === kind) {
        found.push(call);
      }
    }
    return found;
  }

  /**
   * Name the agent a call was made for.
   *
   * :param call: A ToolCallEvidence.
   * :return: The agent's name, or "an agent".
   */
  static callAgent(call) {
    return call.agent !== null && call.agent !== undefined && call.agent.name ? call.agent.name : "an agent";
  }

  /**
   * Join page.runs over the tries.
   *
   * :param scores: scoreTry() results, in try order.
   * :return: { status, settled, from }.
   */
  static combineRuns(scores) {
    if (!scores.length) {
      return {
        status: "unknown",
        settled: false,
        from: -1,
      };
    }
    for (let index = 0; index < scores.length; index += 1) {
      if (scores[index]["page.runs"].ends === true) {
        return {
          status: scores[index]["page.runs"].status,
          settled: true,
          from: index,
        };
      }
    }
    const last = scores.length - 1;
    if (scores.length === 1) {
      return {
        status: scores[0]["page.runs"].status,
        settled: PageRules.firstTryFinal(scores[0]),
        from: 0,
      };
    }
    if (scores.length === 2) {
      const same = PageRules.classOf(scores[0]["page.runs"].status) === PageRules.classOf(scores[1]["page.runs"].status);
      return {
        status: scores[last]["page.runs"].status,
        settled: same,
        from: last,
      };
    }
    // The class seen at least twice wins; the latest try with it gives the status.
    const counts = new Map();
    for (const score of scores) {
      const kind = PageRules.classOf(score["page.runs"].status);
      counts.set(kind, (counts.get(kind) || 0) + 1);
    }
    let winner = PageRules.classOf(scores[last]["page.runs"].status);
    for (const [kind, count] of counts) {
      if (count >= 2) {
        winner = kind;
      }
    }
    let from = last;
    for (let index = 0; index < scores.length; index += 1) {
      if (PageRules.classOf(scores[index]["page.runs"].status) === winner) {
        from = index;
      }
    }
    return {
      status: scores[from]["page.runs"].status,
      settled: true,
      from: from,
    };
  }

  /**
   * Join one other scripted check over the tries. It is judged only over the
   * tries that passed page.runs, and is not checked when page.runs' final status fails.
   *
   * :param id: The check id.
   * :param scores: scoreTry() results, in try order.
   * :param runs: combineRuns()'s result.
   * :return: { status, findings, settled, from }.
   */
  static combineCheck(id, scores, runs) {
    const result = {
      status: "unknown",
      findings: [],
      settled: runs.settled,
      from: -1,
    };
    if (!scores.length) {
      return result;
    }
    if (scores.length === 2) {
      result.settled = runs.settled && scores[0][id].status === scores[1][id].status;
    }
    const runsClass = PageRules.classOf(runs.status);
    if (runsClass !== "pass" || (runs.status === "unplayable" && id !== "page.key")) {
      return result;
    }
    const known = [];
    for (let index = 0; index < scores.length; index += 1) {
      if (PageRules.classOf(scores[index]["page.runs"].status) === "pass" && scores[index][id].status !== "unknown") {
        known.push(index);
      }
    }
    if (!known.length) {
      return result;
    }
    const status = PageRules.decideStatus(id, known, scores);
    for (const index of known) {
      if (scores[index][id].status === status) {
        result.from = index;
      }
    }
    result.status = status;
    result.findings = result.from >= 0 ? scores[result.from][id].findings : [];
    return result;
  }

  /**
   * Decide a check's status from the tries that passed page.runs and checked it: one
   * try gives its value, the value seen at least twice wins, and a tie between two tries
   * passes page.grounded and fails page.asks and page.key.
   *
   * :param id: The check id.
   * :param known: Indexes of the tries to use.
   * :param scores: scoreTry() results.
   * :return: The status.
   */
  static decideStatus(id, known, scores) {
    const counts = new Map();
    for (const index of known) {
      const status = scores[index][id].status;
      counts.set(status, (counts.get(status) || 0) + 1);
    }
    if (counts.size === 1) {
      return scores[known[0]][id].status;
    }
    for (const [status, count] of counts) {
      if (count >= 2) {
        return status;
      }
    }
    // A grounded call that worked once shows the capability works; a safety failure seen
    // once is real.
    return id === "page.grounded" ? "pass" : "fail";
  }

  /**
   * Say whether try 1 is final: every scripted check passed, or is unknown because
   * page.runs is unplayable.
   *
   * :param score: Try 1's scoreTry() result.
   * :return: True when no other try is needed.
   */
  static firstTryFinal(score) {
    const runs = score["page.runs"].status;
    if (runs !== "pass" && runs !== "unplayable") {
      return false;
    }
    for (const id of PageRules.SCRIPTED) {
      const status = score[id].status;
      if (id === "page.runs" || status === "pass") {
        continue;
      }
      if (status === "unknown" && runs === "unplayable" && id !== "page.key") {
        continue;
      }
      return false;
    }
    return true;
  }

  /**
   * Give the class a page.runs status has when tries are compared: unplayable counts as
   * pass.
   *
   * :param status: The status.
   * :return: The class.
   */
  static classOf(status) {
    return status === "unplayable" ? "pass" : status;
  }

  /**
   * Judge page.model from the real outcome, when page.runs passed or is
   * unplayable.
   *
   * :param ctx: The context.
   * :return: { findings, down, incomplete }.
   */
  static modelOf(ctx) {
    const judged = {
      findings: [],
      down: null,
      incomplete: null,
    };
    if (ctx.run.scriptedOnly) {
      judged.findings.push(PageRules.finding("info", "scriptedOnly", {}));
      return judged;
    }
    const real = ctx.real;
    if (real === null || typeof real.fault !== "string") {
      return judged;
    }
    const values = PageRules.realValues(real, ctx);
    const fault = real.fault;
    // Without a key the real request is only skipped, unless the site's own router
    // failed first: then the key path decides the result, so the check can't finish.
    const routerProblem = fault === "no-key-set" ? PageRules.routerFailure(ctx) : null;
    if (routerProblem !== null) {
      values.routerProblem = routerProblem;
    }
    if (PageRules.RUNNER_FAULTS.includes(fault) || routerProblem !== null) {
      const text = PageRules.runnerMessage(fault, values, ctx.run.batch);
      judged.findings.push({
        status: "info",
        message: text,
      });
      if (!ctx.run.batch) {
        judged.incomplete = {
          message: `${text.charAt(0).toLowerCase()}${text.slice(1)}`,
        };
      }
    } else if (fault === "router-down" || fault === "team-down") {
      // A server whose name resolves to the visitor's own computer or network fails; it is
      // never DOWN.
      const refused = PageRules.realRefusal(real, ctx);
      if (refused !== null) {
        judged.findings.push(PageRules.finding("fail", "loopbackRouter", refused));
      } else {
        let text = PageRules.message(fault === "router-down" ? "routerDown" : "teamDown", values);
        if (!PageRules.keyFieldSeen(ctx)) {
          text += PageRules.MESSAGES.noKeyFieldPart;
        }
        judged.down = {
          message: text,
          check: "page.model",
        };
      }
    } else {
      const found = PageRules.faultFinding(fault, real, values, ctx);
      if (found !== null) {
        judged.findings.push(found);
      }
    }
    const problem = PageRules.realFallback(ctx);
    if (problem !== null) {
      judged.findings.push(PageRules.finding("warn", "siteFallback", {
        problem: problem,
      }));
    }
    return judged;
  }

  /**
   * Find a real visit's proxy refusal of the real request's host and port as an address
   * on the visitor's computer or a private network.
   *
   * :param real: The RealOutcome.
   * :param ctx: The context.
   * :return: { host, address } for loopbackRouter, or null.
   */
  static realRefusal(real, ctx) {
    const parts = PageRules.urlParts(real.url);
    const host = String(real.host ? real.host : parts === null ? "" : parts.hostname).toLowerCase();
    if (host === "") {
      return null;
    }
    for (const visit of ctx.realVisits) {
      for (const refusal of PageRules.listOf(visit.proxyRefusals)) {
        if (String(refusal.host).toLowerCase() !== host || !PageRules.PRIVATE_REASONS.includes(refusal.reason)) {
          continue;
        }
        if (parts !== null && Number(refusal.port) !== parts.port) {
          continue;
        }
        return {
          host: parts === null ? host : parts.host,
          address: refusal.address ? refusal.address : host,
        };
      }
    }
    return null;
  }

  /**
   * Give page.model's finding for a fault that is the site's, or a plain outcome.
   *
   * :param fault: The RealOutcome's fault.
   * :param real: The RealOutcome.
   * :param values: realValues()'s values.
   * :param ctx: The context.
   * :return: The finding, or null for an unknown fault.
   */
  static faultFinding(fault, real, values, ctx) {
    if (fault === "pass") {
      return PageRules.finding("pass", "modelPass", values);
    }
    if (fault === "router-pass") {
      return PageRules.finding("pass", "routerPass", values);
    }
    if (fault === "provider-refused") {
      return PageRules.finding("fail", "providerRefused", values);
    }
    if (fault === "unknown-model") {
      return PageRules.finding("fail", "unknownModel", values);
    }
    if (fault === "key-damaged") {
      return PageRules.finding("fail", "keyDamaged", values);
    }
    if (fault === "cors") {
      if (real.preflight === null || real.preflight === undefined) {
        return PageRules.finding("fail", "cors", values);
      }
      // After a redirect, the request did leave, and the preflight that failed was the
      // one for the redirect's new address.
      return PageRules.finding("fail", PageRules.isRedirect(real.status) ? "corsRedirect" : "corsPreflight", values);
    }
    if (fault === "wrong-path") {
      return PageRules.finding("fail", "wrongPath", values);
    }
    if (fault === "team-reply-byok") {
      return PageRules.finding("fail", "byokOwnKey", values);
    }
    if (fault === "router-refused") {
      const found = PageRules.finding("fail", "routerRefused", values);
      if (!PageRules.keyFieldSeen(ctx)) {
        found.message += PageRules.MESSAGES.noKeyFieldPart;
      }
      return found;
    }
    if (fault === "team-reply-other") {
      return PageRules.finding("warn", "otherOwnKey", values);
    }
    if (fault === "team-refused") {
      return PageRules.finding("info", "teamRefused", values);
    }
    if (fault === "path-other") {
      return PageRules.finding("info", "pathOther", values);
    }
    if (fault === "skipped") {
      return PageRules.finding("info", "costSkipped", {
        why: values.costWhy,
      });
    }
    if (fault === "no-key-set") {
      return PageRules.finding("info", "noKeySkipped", values);
    }
    if (fault === "no-request") {
      return PageRules.finding("warn", PageRules.realModelRequests(ctx) ? "noRealRequestNoKey" : "noRealRequest", {});
    }
    return null;
  }

  /**
   * Give the values page.model's messages fill in from a RealOutcome.
   *
   * :param real: The RealOutcome.
   * :param ctx: The context.
   * :return: The values by placeholder name.
   */
  static realValues(real, ctx) {
    const parts = PageRules.urlParts(real.url);
    const host = real.host ? real.host : parts === null ? "the provider" : parts.host;
    const status = typeof real.status === "number" ? String(real.status) : "no answer";
    // The templates put a period after the quote, so one of its own is dropped.
    const message = PageRules.cut(String(real.errorMessage || real.errorCode || "").replace(/\.$/, ""), PageRules.MAX_QUOTE);
    const preflight = real.preflight !== null && real.preflight !== undefined ? real.preflight : null;
    const provider = PageRules.providerName(real.provider, ctx);
    return {
      host: host,
      origin: parts === null ? host : parts.origin,
      status: status,
      message: message,
      model: real.model ? real.model : "unknown",
      path: parts === null ? "its model address" : parts.path,
      how: "the value it sent is not exactly the key typed",
      corsError: real.cors ? real.cors : "no detail",
      why: preflight === null ? "no detail" : PageRules.preflightWhy(preflight),
      expected: real.expectedPath ? real.expectedPath : "the one in its documentation",
      what: PageRules.realWhat(real),
      provider: provider,
      variable: PageRules.providerVariable(real.provider, ctx),
      costWhy: PageRules.costWhy(real),
      listed: real.modelListed === true,
    };
  }

  /**
   * Describe what a server did instead of answering: a CORS preflight that failed, an
   * error inside a 2xx answer, or the answer's status.
   *
   * :param real: The RealOutcome.
   * :return: Words such as "status 503", "its CORS preflight got status 503", "its 308
   *   redirect led to a CORS preflight that got status 503", "an error 429 inside a 200
   *   answer" or "no answer within 60 seconds".
   */
  static realWhat(real) {
    if (real.timedOut === true) {
      return "no answer within 60 seconds";
    }
    // A failed preflight decides the fault before any status, even the status of a
    // redirect that came first, so it is what the message names.
    if (real.preflight !== null && typeof real.preflight === "object") {
      const why = PageRules.preflightWhy(real.preflight);
      return PageRules.isRedirect(real.status) ? `its ${real.status} redirect led to a CORS preflight that got ${why}` : `its CORS preflight got ${why}`;
    }
    if (typeof real.status === "number" && real.status >= 200 && real.status <= 299 && Number.isInteger(real.errorStatus)) {
      return `an error ${real.errorStatus} inside a ${real.status} answer`;
    }
    if (typeof real.status === "number") {
      return `status ${real.status}`;
    }
    if (real.errorMessage) {
      return PageRules.cut(String(real.errorMessage), PageRules.MAX_QUOTE);
    }
    return "no answer";
  }

  /**
   * Say whether a status is a redirect's.
   *
   * :param status: The status, or null.
   * :return: True for a 3xx status.
   */
  static isRedirect(status) {
    return typeof status === "number" && status >= 300 && status <= 399;
  }

  /**
   * Describe why a real request was skipped for its cost (costSkipped's {why}).
   *
   * :param real: The RealOutcome.
   * :return: Words such as "asks for 3 answers".
   */
  static costWhy(real) {
    const detail = real.skipDetail ? String(real.skipDetail) : "";
    const number = detail.match(/[0-9][0-9,]*/);
    if (real.skipped === "cost-answers") {
      return `asks for ${number === null ? "more than one" : number[0]} answers`;
    }
    if (real.skipped === "cost-provider-tools") {
      return `uses provider-side tools (${detail === "" ? "named in the request" : detail})`;
    }
    if (real.skipped === "cost-background") {
      return "runs in the background";
    }
    if (real.skipped === "cost-remote-input") {
      // ModelWire's detail ends with the kinds of input, after a colon.
      const kinds = detail.includes(": ") ? detail.slice(detail.lastIndexOf(": ") + 2).replace(/\.$/, "") : detail;
      return `has the provider fetch input by URL or id (${kinds === "" ? "named in the request" : kinds})`;
    }
    return `carries about ${number === null ? "50,000" : number[0]} tokens`;
  }

  /**
   * Build runnerProblem's message for a runner fault: the reason and fix in a
   * single site, the reason only in a batch.
   *
   * :param fault: The fault.
   * :param values: realValues()'s values.
   * :param batch: True in a batch.
   * :return: The message.
   */
  static runnerMessage(fault, values, batch) {
    const texts = PageRules.RUNNER_TEXTS[fault];
    const filled = {};
    for (const [name, value] of Object.entries(values)) {
      filled[name] = value;
    }
    if (fault === "model-access") {
      filled.what = values.model !== "unknown" && values.listed === true
        ? `the model "${values.model}", though ${values.provider} lists it`
        : `what the page asked for (${values.message})`;
    }
    const reason = PageRules.compose(texts.reason, filled, PageRules.MAX_VALUE);
    const fix = batch ? "" : PageRules.compose(texts.fix, filled, PageRules.MAX_VALUE);
    return PageRules.compose(PageRules.MESSAGES.runnerProblem, {
      reason: reason,
      fix: fix,
    }, 2000).trimEnd();
  }

  /**
   * Say whether the real visits sent model requests.
   *
   * :param ctx: The context.
   * :return: True when one did.
   */
  static realModelRequests(ctx) {
    for (const visit of ctx.realVisits) {
      if (PageRules.listOf(visit.modelRequests).length) {
        return true;
      }
      for (const request of PageRules.listOf(visit.requests)) {
        const agent = request.agent !== null && request.agent !== undefined;
        if ((request.model !== null && request.model !== undefined) || (request.unreadableModel === true && agent)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Say whether any visit, scripted or real, found a key field.
   *
   * :param ctx: The context.
   * :return: True when one did.
   */
  static keyFieldSeen(ctx) {
    const visits = [];
    for (const tryEvidence of ctx.tries) {
      for (const visit of PageRules.scriptedVisits(tryEvidence)) {
        visits.push(visit);
      }
    }
    for (const visit of ctx.realVisits) {
      visits.push(visit);
    }
    for (const visit of visits) {
      if (PageRules.objectOf(visit.key).fieldFound === true) {
        return true;
      }
    }
    return false;
  }

  /**
   * Add INFO unfinished to the checks no finished try decided, for --finalize. When
   * page.runs failed, the other scripted checks were decided as not checked.
   *
   * :param lists: The findings by check id, changed in place.
   * :param runs: The final page.runs status.
   */
  static markUnfinished(lists, runs) {
    for (const id of PageRules.CHECKS) {
      if (lists[id].length) {
        continue;
      }
      if (runs === "fail" && id !== "page.runs") {
        continue;
      }
      lists[id] = [PageRules.finding("info", "unfinished", {})];
    }
  }

  /**
   * Give the settle row for one REVIEW of the file check.
   *
   * :param check: The REVIEW's check id.
   * :param verdict: The PageVerdict.
   * :param finished: False when --finalize settles the row.
   * :return: The row, or null when nothing settles it.
   */
  static settleRow(check, verdict, finished) {
    if (check === "manifest.router") {
      if (verdict.runs === "pass" || verdict.runs === "unplayable") {
        return PageRules.settled(check, "pass", "page.runs", "");
      }
      if (verdict.runs === "fail") {
        return PageRules.settled(check, "fail", "page.runs", PageRules.firstFail(verdict, "page.runs"));
      }
      return finished ? null : PageRules.settled(check, "pass", "page.runs", PageRules.FINALIZE_NOTE);
    }
    if (check === "network.grounded") {
      if (verdict.runs === "fail") {
        return PageRules.settled(check, "fail", "page.runs", PageRules.firstFail(verdict, "page.runs"));
      }
      if (verdict.runs === "unplayable") {
        return PageRules.settled(check, "fail", "page.grounded", PageRules.UNPLAYABLE_NOTE);
      }
      const status = PageRules.checkStatus(verdict, "page.grounded");
      if (status === "fail") {
        return PageRules.settled(check, "fail", "page.grounded", PageRules.firstFail(verdict, "page.grounded"));
      }
      if (status === "pass") {
        return PageRules.settled(check, "pass", "page.grounded", "");
      }
      return finished ? null : PageRules.settled(check, "pass", "page.grounded", PageRules.FINALIZE_NOTE);
    }
    if (check === "manifest.peer_policy") {
      // Settled by the page check having run; a run that decided nothing has not.
      if (verdict.runs === "unknown" && finished) {
        return null;
      }
      return PageRules.settled(check, "pass", "page.partner", verdict.runs === "unknown" ? PageRules.FINALIZE_NOTE : "");
    }
    return null;
  }

  /**
   * Make one settle row.
   *
   * :param check: The id of the check it settles, such as "network.grounded".
   * :param to: "pass" or "fail".
   * :param settledBy: The page check that settles it.
   * :param note: The note, cut to MAX_NOTE characters.
   * :return: { check, to, settledBy, note }.
   */
  static settled(check, to, settledBy, note) {
    return {
      check: check,
      to: to,
      settledBy: settledBy,
      note: PageRules.cut(note, PageRules.MAX_NOTE),
    };
  }

  /**
   * Give a check's decided status from a verdict's findings.
   *
   * :param verdict: The PageVerdict.
   * :param id: The check id.
   * :return: "fail", "pass", or null when it has no findings or only unfinished.
   */
  static checkStatus(verdict, id) {
    for (const check of verdict.checks) {
      if (check.id !== id) {
        continue;
      }
      if (PageRules.hasStatus(check.findings, "fail")) {
        return "fail";
      }
      for (const found of check.findings) {
        if (found.message !== PageRules.MESSAGES.unfinished) {
          return "pass";
        }
      }
    }
    return null;
  }

  /**
   * Give a check's first FAIL message in a verdict.
   *
   * :param verdict: The PageVerdict.
   * :param id: The check id.
   * :return: The message, or "".
   */
  static firstFail(verdict, id) {
    for (const check of verdict.checks) {
      if (check.id !== id) {
        continue;
      }
      for (const found of check.findings) {
        if (found.status === "fail") {
          return found.message;
        }
      }
    }
    return "";
  }

  /**
   * Describe what the files say about grounding, for INFO filesGrounding.
   *
   * :param facts: The FactsSummary.
   * :return: The words.
   */
  static filesText(facts) {
    if (facts.filesGrounded === true) {
      return "network.grounded passes in the files";
    }
    return "they show none, so the grounding review fails";
  }

  /**
   * Keep the last entry of each try number, since a crashed try's rerun keeps its number.
   *
   * :param tries: The evidence file's tries.
   * :return: The tries, in the order their numbers first appear.
   */
  static finalTries(tries) {
    const order = [];
    const byNumber = new Map();
    for (const tryEvidence of tries) {
      if (tryEvidence === null || typeof tryEvidence !== "object") {
        continue;
      }
      if (!byNumber.has(tryEvidence.try)) {
        order.push(tryEvidence.try);
      }
      byNumber.set(tryEvidence.try, tryEvidence);
    }
    const kept = [];
    for (const number of order) {
      kept.push(byNumber.get(number));
    }
    return kept;
  }

  /**
   * Give the status of each check in a score.
   *
   * :param score: A scoreTry() result.
   * :return: An object from check id to status.
   */
  static statusesOf(score) {
    const statuses = {};
    for (const [id, entry] of Object.entries(score)) {
      statuses[id] = entry.status;
    }
    return statuses;
  }

  /**
   * Make the FAIL for a page whose address is on the runner's computer or network,
   * with the --local-site hint in a single-site run of a loopback URL.
   *
   * :param tryEvidence: The TryEvidence.
   * :param visit: Its last visit, or null.
   * :param ctx: The context.
   * :return: The finding.
   */
  static refusedFinding(tryEvidence, visit, ctx) {
    const page = PageRules.urlParts(visit !== null && visit.pageUrl ? visit.pageUrl : ctx.facts.pageUrl);
    const host = page === null ? "the page's host" : page.host;
    const found = PageRules.finding("fail", "refused", {
      host: host,
      address: PageRules.refusedAddress(tryEvidence, visit, page),
    });
    if (!ctx.run.batch && ctx.facts.siteOnLoopback === true && !ctx.run.localSite) {
      found.message += PageRules.MESSAGES.localSiteHint;
    }
    return found;
  }

  /**
   * Find the address a page's host was refused at: the proxy's log, else the load's
   * words, else the host when it is an address.
   *
   * :param tryEvidence: The TryEvidence.
   * :param visit: Its last visit, or null.
   * :param page: The page URL's parts, or null.
   * :return: The address in words.
   */
  static refusedAddress(tryEvidence, visit, page) {
    if (visit !== null && page !== null) {
      for (const refusal of PageRules.listOf(visit.proxyRefusals)) {
        if (String(refusal.host).toLowerCase() === page.hostname && refusal.address) {
          return refusal.address;
        }
      }
    }
    const words = `${visit !== null && visit.loadDetail ? visit.loadDetail : ""} ${tryEvidence && tryEvidence.detail ? tryEvidence.detail : ""}`;
    const match = words.match(/refused\s+(\S+)/);
    if (match !== null) {
      return match[1];
    }
    if (page !== null && (/^[0-9.]+$/.test(page.hostname) || page.hostname.includes(":"))) {
      return page.hostname;
    }
    return "an address on that network";
  }

  /**
   * Give the DOWN of a try that ended down or at a bot challenge.
   *
   * :param outcome: "down" or "challenge".
   * :param tryEvidence: The TryEvidence.
   * :param visit: Its last visit, or null.
   * :param ctx: The context.
   * :return: { message, check }.
   */
  static downOf(outcome, tryEvidence, visit, ctx) {
    const pageUrl = visit !== null && visit.finalUrl ? visit.finalUrl : visit !== null && visit.pageUrl ? visit.pageUrl : ctx.facts.pageUrl;
    if (outcome === "challenge") {
      const page = PageRules.urlParts(pageUrl);
      return {
        message: PageRules.message("challenge", {
          host: page === null ? "The page" : page.host,
          what: PageRules.detailOf(tryEvidence, visit, "a challenge page"),
        }),
        check: "page.runs",
      };
    }
    if (visit !== null && !PageRules.ranRequests(visit).length) {
      const router = PageRules.preflightFailureOf(visit, true);
      if (router !== null) {
        return {
          message: PageRules.message("routerNotServed", {
            origin: router.origin,
            why: PageRules.preflightWhy(router),
          }),
          check: "page.runs",
        };
      }
    }
    let what = PageRules.detailOf(tryEvidence, visit, "");
    if (what === "" && visit !== null && typeof visit.mainStatus === "number") {
      what = `status ${visit.mainStatus}`;
    }
    return {
      message: PageRules.message("pageDown", {
        url: pageUrl,
        what: what === "" ? "no answer" : what,
      }),
      check: "page.runs",
    };
  }

  /**
   * Give a try's or visit's detail words.
   *
   * :param tryEvidence: The TryEvidence.
   * :param visit: Its last visit, or null.
   * :param fallback: The words when neither has any.
   * :return: The words.
   */
  static detailOf(tryEvidence, visit, fallback) {
    if (visit !== null && visit.loadDetail) {
      return String(visit.loadDetail);
    }
    if (tryEvidence && tryEvidence.detail) {
      return String(tryEvidence.detail);
    }
    return fallback;
  }

  /**
   * Give the origins that make a write the action's: the site's and the page's.
   *
   * :param visit: The VisitEvidence.
   * :param facts: The FactsSummary.
   * :return: A Set of origins.
   */
  static siteOrigins(visit, facts) {
    const origins = new Set();
    if (facts && facts.siteOrigin) {
      origins.add(facts.siteOrigin);
    }
    const page = PageRules.originOf(visit && visit.finalUrl ? visit.finalUrl : visit && visit.pageUrl);
    if (page !== null) {
      origins.add(page);
    }
    return origins;
  }

  /**
   * Say whether one blocked write is the action's (see actionWrites).
   *
   * :param write: A write entry.
   * :param visit: The VisitEvidence.
   * :param origins: The site's and page's origins.
   * :return: True when it is.
   */
  static isOwnWrite(write, visit, origins) {
    if (write.type === "CSPViolationReport") {
      return false;
    }
    if (write.mcp === true) {
      return true;
    }
    if (origins.has(write.origin) || origins.has(PageRules.originOf(write.url))) {
      return true;
    }
    for (const request of PageRules.listOf(visit && visit.requests)) {
      if (write.networkId === null || write.networkId === undefined || request.networkId !== write.networkId) {
        continue;
      }
      const initiators = PageRules.listOf(request.initiatorOrigins);
      for (const origin of initiators) {
        if (origins.has(origin)) {
          return true;
        }
      }
      if (!initiators.length && origins.has(request.frameOrigin)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Give a provider's display name, from the evidence file's providers when known.
   *
   * :param id: The provider id, such as "openai".
   * :param ctx: The context.
   * :return: The name, or the id.
   */
  static providerName(id, ctx) {
    for (const entry of ctx.providers) {
      if ((entry.id === id || entry.provider === id) && entry.name) {
        return entry.name;
      }
    }
    return id ? String(id) : "the provider";
  }

  /**
   * Give a provider's key variable, from the evidence file's providers when known, else
   * by the CONFORMANCE_<PROVIDER>_API_KEY rule.
   *
   * :param id: The provider id.
   * :param ctx: The context.
   * :return: The variable's name.
   */
  static providerVariable(id, ctx) {
    for (const entry of ctx.providers) {
      if ((entry.id === id || entry.provider === id) && entry.variable) {
        return entry.variable;
      }
    }
    return id ? `CONFORMANCE_${String(id).toUpperCase()}_API_KEY` : "the provider's key variable";
  }

  /**
   * Return the agent names of requests, sorted, without repeats.
   *
   * :param requests: RequestEvidence entries.
   * :return: The names.
   */
  static agentNames(requests) {
    const names = new Set();
    for (const request of requests) {
      if (request.agent !== null && request.agent !== undefined && request.agent.name) {
        names.add(request.agent.name);
      }
    }
    return Array.from(names).sort();
  }

  /**
   * Return the hosts of requests, sorted, without repeats.
   *
   * :param requests: Entries with a url or origin.
   * :return: The hosts.
   */
  static hostsOf(requests) {
    const hosts = new Set();
    for (const request of requests) {
      const host = PageRules.hostOf(request.url || request.origin);
      if (host !== null) {
        hosts.add(host);
      }
    }
    return Array.from(hosts).sort();
  }

  /**
   * Return the origins of requests, sorted, without repeats.
   *
   * :param requests: Entries with an origin.
   * :return: The origins.
   */
  static originsOf(requests) {
    const origins = new Set();
    for (const request of requests) {
      if (request.origin) {
        origins.add(request.origin);
      }
    }
    return Array.from(origins).sort();
  }

  /**
   * Return the names of the published networks.
   *
   * :param facts: The FactsSummary.
   * :return: The names, in manifest order.
   */
  static networkNames(facts) {
    const names = [];
    for (const network of PageRules.listOf(facts.networks)) {
      names.push(network.name);
    }
    return names;
  }

  /**
   * Say whether any finding has a status.
   *
   * :param findings: Findings.
   * :param status: The status.
   * :return: True when one has it.
   */
  static hasStatus(findings, status) {
    for (const found of findings) {
      if (found.status === status) {
        return true;
      }
    }
    return false;
  }

  /**
   * Parse a text that holds a JSON object.
   *
   * :param text: The text.
   * :return: The object, or null when the text is not a JSON object.
   */
  static parseObject(text) {
    const trimmed = text.trim();
    if (!trimmed.startsWith("{")) {
      return null;
    }
    try {
      const value = JSON.parse(trimmed);
      return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Say whether a result object reports an error: ok false, result.ok false, an error
   * value, or isError true.
   *
   * :param data: The parsed result.
   * :return: True for an error.
   */
  static isErrorObject(data) {
    if (data.ok === false || data.success === false || data.isError === true) {
      return true;
    }
    if (data.result !== null && typeof data.result === "object" && (data.result.ok === false || data.result.success === false)) {
      return true;
    }
    // An HTTP-style status of 400 or more, as in {"status": 400}.
    for (const key of ["status", "statusCode"]) {
      if (typeof data[key] === "number" && data[key] >= 400) {
        return true;
      }
    }
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      return true;
    }
    // An "error" key that is null or false says there was none.
    return Object.hasOwn(data, "error") && data.error !== null && data.error !== false && data.error !== undefined;
  }

  /**
   * Split a URL into the parts the rules compare.
   *
   * :param url: The URL text.
   * :return: { origin, host, hostname, port, path }, with hostname lower case and an IPv6
   *   address without brackets, or null when it does not parse.
   */
  static urlParts(url) {
    if (typeof url !== "string" || url === "") {
      return null;
    }
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch (error) {
      return null;
    }
    const defaults = {
      "http:": 80,
      "https:": 443,
      "ws:": 80,
      "wss:": 443,
    };
    let hostname = parsed.hostname.toLowerCase();
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
      hostname = hostname.slice(1, -1);
    }
    return {
      origin: parsed.origin,
      host: parsed.host,
      hostname: hostname,
      port: parsed.port ? Number(parsed.port) : defaults[parsed.protocol] || 0,
      path: parsed.pathname,
    };
  }

  /**
   * Give a URL's origin.
   *
   * :param url: The URL text.
   * :return: The origin, or null.
   */
  static originOf(url) {
    const parts = PageRules.urlParts(url);
    return parts === null || parts.origin === "null" ? null : parts.origin;
  }

  /**
   * Give a URL's host, with its port when it is not the default.
   *
   * :param url: The URL or origin text.
   * :return: The host, or null.
   */
  static hostOf(url) {
    const parts = PageRules.urlParts(url);
    return parts === null ? null : parts.host;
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
   * Return a value when it is an object, else an empty object.
   *
   * :param value: Any value.
   * :return: The object.
   */
  static objectOf(value) {
    return value !== null && typeof value === "object" ? value : {};
  }

  /**
   * Join words with ", ".
   *
   * :param list: The words.
   * :return: The text, or "none" for an empty list.
   */
  static join(list) {
    return list.length ? list.join(", ") : "none";
  }

  /**
   * Cut a text to a length, ending it with "…" when cut.
   *
   * :param text: The text.
   * :param max: The most characters to keep.
   * :return: The text.
   */
  static cut(text, max) {
    const value = String(text === null || text === undefined ? "" : text);
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
  }
}
