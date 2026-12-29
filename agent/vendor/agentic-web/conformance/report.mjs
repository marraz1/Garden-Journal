// Collects the findings of one site check and prints them.

import { Criteria } from "./criteria.mjs";
import { PublicFetch } from "./public_fetch.mjs";
import { SecretScan } from "./secret_scan.mjs";

/**
 * Holds the findings for one site and works out its result.
 *
 * Each finding belongs to one check and has a status: "fail", "review", "warn",
 * "pass" or "info". addDown() records a file the host did not serve, with the checks
 * that file could still change. A site FAILs when a check fails in a way no such file
 * can change. Otherwise it is DOWN when a file was not served, since its result is not
 * settled. Otherwise it FAILs when any check fails, is INCOMPLETE when the page check
 * could not finish for the runner's own reasons, needs REVIEW when nothing fails but a
 * check could not be decided from the public files, and else PASSes. addPage() adds the
 * page check's findings and settles the file check's REVIEWs: each becomes PASS or FAIL
 * and says which page check settled it.
 *
 * That result is the check's own state, which decides whether the page check runs and
 * what a batch does next. A report shows only PASS or FAIL (verdict()): PASS when the
 * files and the page meet the criteria, and FAIL otherwise. A PASS whose real model
 * request was skipped says so. A FAIL with no failed check means the check couldn't
 * finish; its line says why and what to do, and retry() is true.
 *
 * It also lists the files read. Each one is named by the URL requested, so the list
 * matches the places a message says were tried, and any redirects are shown. Messages
 * and URLs are shown with any API key masked, so reports can be shared. Each control
 * character in them is written as an escape such as \u001b, so a site's text cannot
 * send escape codes to a terminal or add lines to a report.
 */
export class Report {
  /**
   * Statuses from worst to least severe. A check's status is its worst finding.
   */
  static SEVERITY = ["fail", "review", "warn", "pass", "info"];

  /**
   * The label printed for each status.
   */
  static LABELS = {
    fail: "FAIL",
    review: "REVIEW",
    warn: "WARN",
    pass: "PASS",
    info: "INFO",
  };

  /**
   * The words added inside a Read line's brackets for a file that used an answer from the
   * second client. They follow a ";", since that answer may be any hop's, not the last.
   */
  static SECOND_CLIENT = "; used a second client after a 403";

  /**
   * Control characters: C0 (U+0000 to U+001F), DEL and C1 (U+0080 to U+009F). A terminal
   * reads some of them as commands, such as the escape that starts a code to clear the
   * screen.
   */
  static CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

  /**
   * The control characters JSON.stringify leaves as they are: DEL and C1. It writes the
   * others as escapes itself.
   */
  static JSON_CONTROL = /[\u007f-\u009f]/g;

  /**
   * The most characters of a page check's note added to a settled finding.
   */
  static NOTE_LIMIT = 300;

  /**
   * How the page check drove the page, in the words of the page check's header line.
   */
  static DRIVERS = {
    reference: "the reference layout",
    marks: "data-agent-check marks",
    generic: "the generic search",
  };

  /**
   * The faults of the real request that make page.model, not page.runs, the check whose
   * router was not served.
   */
  static MODEL_DOWN_FAULTS = [
    "router-down",
    "team-down",
  ];

  /**
   * The faults of the real request that come from the check's side, as in
   * PageRules.RUNNER_FAULTS. A batch gives them only an INFO, so the site can still PASS.
   */
  static RUNNER_FAULTS = [
    "key-refused",
    "key-revoked",
    "model-access",
    "model-list-unread",
    "cap-refused",
    "redirect",
    "provider-trouble",
    "credit",
    "request-limit",
  ];

  /**
   * Start an empty report.
   *
   * :param url: The URL that was checked.
   */
  constructor(url) {
    this.url = url;
    this.findings = [];
    // Every file fetched for this report, as PublicFetch.get() returns it.
    this.files = [];
    // The files the host did not serve, in the order they were added. Each has its
    // finding and open: the checks that file could still change, or null for any check.
    this.downs = [];
    // What the page check did, set by addPage(). Null when no page check was tried.
    this.page = null;
    // { message } when the page check could not finish for the runner's own reasons.
    this.incomplete = null;
    // When the check started, so a saved result says when it was made.
    this.checkedAt = new Date().toISOString();
  }

  /**
   * Add one finding. The message is kept as shown() shows it.
   *
   * :param check: The check's id from Criteria.
   * :param status: "fail", "review", "warn", "pass" or "info".
   * :param message: What was found, in one or two sentences.
   * :raises Error: When the check or status is unknown.
   */
  add(check, status, message) {
    if (!Report.isCheck(check)) {
      throw new Error(`Unknown check: ${check}`);
    }
    if (!Report.SEVERITY.includes(status)) {
      throw new Error(`Unknown status: ${status}`);
    }
    this.findings.push({
      check: check,
      status: status,
      message: Report.shown(message),
    });
  }

  /**
   * Return text as every output shows it: with any API key masked, and with each control
   * character written as an escape such as \u001b.
   *
   * :param text: The text, which may hold a site's text.
   * :return: The text to show.
   */
  static shown(text) {
    return SecretScan.maskText(text).replaceAll(Report.CONTROL, Report.escape);
  }

  /**
   * Write one character as an escape, as JSON writes it, such as \u001b.
   *
   * :param char: The character.
   * :return: The escape.
   */
  static escape(char) {
    return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
  }

  /**
   * Return a value as indented JSON text with no control character left as it is.
   * JSON.stringify writes C0 characters as escapes, and this writes DEL and C1 the same
   * way, so the text still parses back to the same value.
   *
   * :param value: The value.
   * :return: The JSON text.
   */
  static json(value) {
    return JSON.stringify(value, null, 2).replaceAll(Report.JSON_CONTROL, Report.escape);
  }

  /**
   * Say whether a check id is one of the checks in Criteria.
   *
   * :param id: The check's id.
   * :return: True when Criteria lists it.
   */
  static isCheck(id) {
    for (const check of Criteria.CHECKS) {
      if (check.id === id) {
        return true;
      }
    }
    return false;
  }

  /**
   * Add a failed finding that says the host did not serve a file the check needs. The
   * site is DOWN unless a check fails in a way that file cannot change.
   *
   * :param check: The check's id from Criteria.
   * :param message: Which file was not served, and why.
   * :param open: The ids of the checks the file could still change, or null when it could
   *   change any check, as a manifest that was never found can.
   */
  addDown(check, message, open) {
    this.add(check, "fail", message);
    this.downs.push({
      finding: this.findings[this.findings.length - 1],
      open: open,
    });
  }

  /**
   * Add the page check's result: its findings, a page or router that was not served, the
   * file check's REVIEWs it settles, and what it saw. A page check that did not run or
   * stopped with an error adds nothing and settles no REVIEW, since an error means the
   * check or the machine is broken, not the site.
   *
   * :param result: A PageResult from PageCheck: ran, notRun, notRunDetail, verdict,
   *   evidence, page and error.
   */
  addPage(result) {
    if (!result.ran) {
      this.page = {
        ran: false,
        notRun: result.notRun,
        notRunDetail: typeof result.notRunDetail === "string" && result.notRunDetail ? result.notRunDetail : null,
      };
      return;
    }
    this.page = Report.pageFacts(result);
    const verdict = result.verdict || null;
    if (this.page.error !== null || verdict === null) {
      return;
    }
    for (const check of verdict.checks) {
      for (const finding of check.findings) {
        this.add(check.id, finding.status, finding.message);
      }
    }
    const down = verdict.down || null;
    if (down !== null) {
      this.addDown(Report.downCheck(result, down), down.message, Report.pageChecks());
    }
    // A page that was not served settles nothing, since the site is DOWN anyway.
    if (down === null) {
      for (const row of verdict.settle) {
        this.settle(row.check, row.to, row.settledBy, row.note);
      }
    }
    const incomplete = verdict.incomplete || null;
    this.incomplete = incomplete === null ? null : {
      message: Report.shown(incomplete.message),
    };
  }

  /**
   * Collect what the page check saw, for the header line and the JSON report. Text is
   * kept as it came; lines() and toJson() show it with any key masked.
   *
   * :param result: A PageResult whose ran is true.
   * :return: ran, url, chrome, driver, path, provider, model, format, tries (each with
   *   try, outcome and ms), realRequest (made, status and fault), scriptedOnly (true for
   *   a run with --scripted-only) and error (message and finishedTries, or null).
   */
  static pageFacts(result) {
    const evidence = result.evidence || null;
    const page = result.page || null;
    const real = evidence !== null && evidence.real ? evidence.real : null;
    const path = evidence !== null && evidence.path ? evidence.path : null;
    const run = evidence !== null && evidence.run ? evidence.run : null;
    const tries = [];
    if (evidence !== null && Array.isArray(evidence.tries)) {
      for (const one of evidence.tries) {
        tries.push({
          try: one.try,
          outcome: one.outcome,
          ms: one.ms,
        });
      }
    }
    // The page's own facts come first; a result without them still has its evidence.
    let source = {
      url: null,
      chrome: null,
      driver: null,
    };
    if (page !== null) {
      source = page;
    } else if (evidence !== null) {
      source = {
        url: evidence.pageUrl,
        chrome: evidence.chrome,
        driver: evidence.driver,
      };
    }
    const error = result.error || null;
    return {
      ran: true,
      url: Report.valueOf(source.url),
      chrome: Report.valueOf(source.chrome),
      driver: Report.valueOf(source.driver),
      path: path !== null ? Report.valueOf(path.used) : null,
      provider: path !== null ? Report.valueOf(path.provider) : null,
      model: real !== null ? Report.valueOf(real.model) : null,
      format: real !== null ? Report.valueOf(real.format) : null,
      tries: tries,
      realRequest: {
        made: real !== null && real.made === true,
        status: real !== null ? Report.valueOf(real.status) : null,
        fault: real !== null ? Report.valueOf(real.fault) : null,
      },
      scriptedOnly: run !== null && run.scriptedOnly === true,
      error: error === null ? null : {
        message: String(error.message),
        finishedTries: Report.valueOf(error.finishedTries),
      },
    };
  }

  /**
   * Return a value, or null when it is missing.
   *
   * :param value: Any value.
   * :return: The value, or null for undefined.
   */
  static valueOf(value) {
    return value === undefined ? null : value;
  }

  /**
   * Name the check that gets the finding for a page or router that was not served.
   *
   * :param result: A PageResult whose verdict has down set.
   * :param down: The verdict's down: message, and check when the verdict names one.
   * :return: The page check down names; else "page.model" when the real request's router
   *   or the team's server did not answer, and "page.runs" otherwise.
   */
  static downCheck(result, down) {
    if (Criteria.isPage(down.check) && Report.isCheck(down.check)) {
      return down.check;
    }
    const evidence = result.evidence || null;
    const fault = evidence !== null && evidence.real ? evidence.real.fault : null;
    return Report.MODEL_DOWN_FAULTS.includes(fault) ? "page.model" : "page.runs";
  }

  /**
   * List the ids of the page checks, which a page that was not served leaves open.
   *
   * :return: The ids, in report order.
   */
  static pageChecks() {
    const ids = [];
    for (const check of Criteria.CHECKS) {
      if (Criteria.isPage(check.id)) {
        ids.push(check.id);
      }
    }
    return ids;
  }

  /**
   * Settle a check's REVIEW findings with the page check's result. Each becomes the new
   * status, keeps its text and says which page check settled it, with the note.
   *
   * :param check: The check's id from Criteria, such as "network.grounded".
   * :param to: The new status, "pass" or "fail".
   * :param settledBy: The page check that settles it, such as "page.grounded".
   * :param note: The reason, such as page.runs's first FAIL message, or "" for none. It is
   *   cut to NOTE_LIMIT characters.
   * :raises Error: When the check or status is unknown.
   */
  settle(check, to, settledBy, note) {
    if (!Report.isCheck(check)) {
      throw new Error(`Unknown check: ${check}`);
    }
    if (!Report.SEVERITY.includes(to)) {
      throw new Error(`Unknown status: ${to}`);
    }
    for (const finding of this.findings) {
      if (finding.check !== check || finding.status !== "review") {
        continue;
      }
      finding.status = to;
      finding.message = Report.shown(`${finding.message} Settled by the page check: ${Criteria.label(settledBy)} ${Report.LABELS[to]}.${Report.noteText(note)}`);
      finding.settledBy = settledBy;
    }
  }

  /**
   * Write a note to add after a sentence, cut to NOTE_LIMIT characters.
   *
   * :param note: The note, or "", null or undefined for none.
   * :return: The note after a space, ending in "…" when it was cut, or "" for none.
   */
  static noteText(note) {
    if (typeof note !== "string" || !note.trim()) {
      return "";
    }
    // Cut by code points, so a character outside the BMP is never split in two.
    const chars = Array.from(note.trim());
    if (chars.length <= Report.NOTE_LIMIT) {
      return ` ${chars.join("")}`;
    }
    return ` ${chars.slice(0, Report.NOTE_LIMIT - 1).join("")}…`;
  }

  /**
   * Change one finding's status and add a note to its message.
   *
   * :param finding: A finding of this report.
   * :param status: The new status.
   * :param note: The sentence to add, such as "Another network of this site is grounded,
   *   and one is enough (§6).", or "" for none.
   * :raises Error: When the status is unknown.
   */
  restate(finding, status, note) {
    if (!Report.SEVERITY.includes(status)) {
      throw new Error(`Unknown status: ${status}`);
    }
    finding.status = status;
    const added = typeof note === "string" && note.trim() ? ` ${note.trim()}` : "";
    finding.message = Report.shown(`${finding.message}${added}`);
  }

  /**
   * Say whether a finding says that the host did not serve a file.
   *
   * :param finding: A finding of this report.
   * :return: True for a finding added by addDown().
   */
  isDownFinding(finding) {
    for (const down of this.downs) {
      if (down.finding === finding) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a file the host did not serve could still change a check.
   *
   * :param check: The check's id.
   * :return: True when some file that was not served leaves the check open.
   */
  leftOpen(check) {
    for (const down of this.downs) {
      if (down.open === null || down.open.includes(check)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Return the failed findings that no file the host did not serve could change, in
   * report order.
   *
   * :return: The findings.
   */
  settledFailures() {
    const settled = [];
    for (const check of Criteria.CHECKS) {
      if (this.leftOpen(check.id)) {
        continue;
      }
      for (const finding of this.findingsOf(check.id)) {
        if (finding.status === "fail" && !this.isDownFinding(finding)) {
          settled.push(finding);
        }
      }
    }
    return settled;
  }

  /**
   * Return the checks that fail with a finding other than one that says a file was not served.
   *
   * :return: The check ids, in report order.
   */
  otherFailures() {
    const ids = [];
    for (const check of Criteria.CHECKS) {
      for (const finding of this.findingsOf(check.id)) {
        if (finding.status === "fail" && !this.isDownFinding(finding)) {
          ids.push(check.id);
          break;
        }
      }
    }
    return ids;
  }

  /**
   * Return a check's status: its worst finding.
   *
   * :param check: The check's id.
   * :return: The status, or null when the check has no findings.
   */
  statusOf(check) {
    let worst = null;
    for (const finding of this.findings) {
      if (finding.check !== check) {
        continue;
      }
      if (worst === null || Report.SEVERITY.indexOf(finding.status) < Report.SEVERITY.indexOf(worst)) {
        worst = finding.status;
      }
    }
    return worst;
  }

  /**
   * Return the messages of one check, in the order they were added.
   *
   * :param check: The check's id.
   * :return: The findings of that check.
   */
  findingsOf(check) {
    const found = [];
    for (const finding of this.findings) {
      if (finding.check === check) {
        found.push(finding);
      }
    }
    return found;
  }

  /**
   * Return the ids of the checks whose status is the given one.
   *
   * :param status: The status to look for.
   * :return: The check ids, in report order.
   */
  checksWith(status) {
    const ids = [];
    for (const check of Criteria.CHECKS) {
      if (this.statusOf(check.id) === status) {
        ids.push(check.id);
      }
    }
    return ids;
  }

  /**
   * Work out the site's result.
   *
   * :return: "DOWN", "FAIL", "INCOMPLETE", "REVIEW" or "PASS".
   */
  result() {
    if (this.downs.length && !this.settledFailures().length) {
      return "DOWN";
    }
    if (this.checksWith("fail").length) {
      return "FAIL";
    }
    if (this.incomplete !== null) {
      return "INCOMPLETE";
    }
    if (this.checksWith("review").length) {
      return "REVIEW";
    }
    return "PASS";
  }

  /**
   * Give the result a report shows: PASS when the files and the page meet the Stage 1
   * criteria, else FAIL. A check that couldn't finish FAILs too, since judging gives only
   * these two results; summary() says why.
   *
   * :return: "PASS" or "FAIL".
   */
  verdict() {
    return this.result() === "PASS" && this.pageRan() ? "PASS" : "FAIL";
  }

  /**
   * Say why the page check skipped the real model request, which the key allows.
   *
   * :return: "--scripted-only", "no key was set", or null when the request was not
   *   skipped for either reason.
   */
  realSkipped() {
    if (!this.pageRan()) {
      return null;
    }
    if (this.page.scriptedOnly === true) {
      return "--scripted-only";
    }
    return this.page.realRequest.fault === "no-key-set" ? "no key was set" : null;
  }

  /**
   * Say which problem on the check's side kept the real request from confirming the page.
   * Only a batch PASSes with one; a single site's run can't finish then.
   *
   * :return: The fault, such as "request-limit", or null when there was none.
   */
  realUnconfirmed() {
    if (!this.pageRan() || this.page.scriptedOnly === true) {
      return null;
    }
    const fault = this.page.realRequest.fault;
    return Report.RUNNER_FAULTS.includes(fault) ? fault : null;
  }

  /**
   * Say whether a FAIL means the check couldn't finish: no check failed, but the site
   * didn't answer, the real request couldn't be made, or the page check didn't settle
   * the result. Another run can then give another result.
   *
   * :return: True for a FAIL with no failed check.
   */
  retry() {
    return this.verdict() === "FAIL" && this.result() !== "FAIL";
  }

  /**
   * Return the first message of the worst check, for one-line summaries. A DOWN site gives
   * its first file not served, a site that fails anyway its first settled failure, and an
   * INCOMPLETE site what the page check could not finish.
   *
   * :return: The message, or "" when the site passes.
   */
  firstProblem() {
    const result = this.result();
    if (result === "DOWN") {
      return this.downs[0].finding.message;
    }
    if (result === "FAIL" && this.downs.length) {
      return this.settledFailures()[0].message;
    }
    if (result === "INCOMPLETE") {
      return this.incomplete.message;
    }
    for (const status of ["fail", "review"]) {
      for (const check of Criteria.CHECKS) {
        for (const finding of this.findingsOf(check.id)) {
          if (finding.status === status) {
            return finding.message;
          }
        }
      }
    }
    return "";
  }

  /**
   * Render the report as text lines.
   *
   * :return: The lines.
   */
  lines() {
    const lines = [
      Report.shown(`Conformance check, published files: ${this.url}`),
    ];
    for (const file of this.files) {
      const second = file.secondClient === true ? Report.SECOND_CLIENT : "";
      // A URL can carry a key in its query, and the ending can quote a header the host
      // sent, so each Read line goes through shown().
      lines.push(Report.shown(`Read: ${file.requested} (${PublicFetch.describe(file)}${second})`));
    }
    lines.push("");
    const notRun = [];
    const pageRan = this.pageRan();
    let pageLineShown = false;
    for (const check of Criteria.CHECKS) {
      const page = Criteria.isPage(check.id);
      const status = this.statusOf(check.id);
      if (status === null) {
        // A page check that did not run is not "not checked": the page line says why.
        if (!page || pageRan) {
          notRun.push(check.id);
        }
        continue;
      }
      if (page && !pageLineShown) {
        lines.push("");
        lines.push(this.pageLine());
        pageLineShown = true;
      }
      lines.push(`${Report.LABELS[status].padEnd(7)} ${check.code} ${check.id}: ${check.title} (${check.spec})`);
      for (const finding of this.findingsOf(check.id)) {
        // Show each finding's own status when it differs from the check's.
        const mark = finding.status === status ? "" : `${Report.LABELS[finding.status]}: `;
        lines.push(`          ${mark}${finding.message}`);
      }
      // A failed check links to the spec sentences it tests, so a team can read the rule.
      const rule = Criteria.ruleUrl(check.id);
      if (status === "fail" && rule !== null) {
        lines.push(`          Spec rule: ${rule}`);
      }
    }
    if (!pageLineShown) {
      lines.push("");
      lines.push(this.pageLine());
    }
    if (notRun.length) {
      lines.push("");
      lines.push(`Not checked: ${Criteria.labels(notRun)}`);
    }
    lines.push("");
    lines.push(this.summary());
    return lines;
  }

  /**
   * Say whether the page check ran to its end, so its checks settle the result.
   *
   * :return: True when addPage() got a result that ran and did not stop with an error.
   */
  pageRan() {
    return this.page !== null && this.page.ran === true && this.page.error === null;
  }

  /**
   * Say whether the page check ran but stopped with an error.
   *
   * :return: True when addPage() got a result that ran and has an error.
   */
  pageStopped() {
    return this.page !== null && this.page.ran === true && this.page.error !== null;
  }

  /**
   * Return the line that starts the page check's part of the text report.
   *
   * :return: Such as "Page check: https://site.example/ (Chrome/158.0.8127.108, the
   *   reference layout)", or a line that says the page check did not run, and why.
   */
  pageLine() {
    if (this.pageStopped()) {
      const message = this.page.error.message.replace(/\s+/g, " ").trim().replace(/\.+$/, "");
      return Report.shown(`Page check: stopped with an error, so it settled nothing (${message}).`);
    }
    if (!this.pageRan()) {
      return this.notRunLine();
    }
    const parts = [];
    if (this.page.chrome !== null) {
      parts.push(this.page.chrome);
    }
    if (Object.hasOwn(Report.DRIVERS, String(this.page.driver))) {
      parts.push(Report.DRIVERS[this.page.driver]);
    }
    const how = parts.length ? ` (${parts.join(", ")})` : "";
    // A result always names its page; this keeps the line readable if one does not.
    const url = this.page.url === null ? "the page" : this.page.url;
    return Report.shown(`Page check: ${url}${how}`);
  }

  /**
   * Say that the page check did not run, and why.
   *
   * :return: The line, such as "Page check: not run (--files-only).".
   */
  notRunLine() {
    const reason = this.page === null ? null : this.page.notRun;
    if (reason === "files-only") {
      return "Page check: not run (--files-only).";
    }
    if (reason === "no-chrome") {
      return "Page check: not run. Chrome or Chromium was not found. Install it, or give its path with --chrome <path> or the CHROME variable.";
    }
    if (reason === "no-key" && this.page.notRunDetail !== null) {
      return Report.shown(`Page check: not run, since ${this.page.notRunDetail}.`);
    }
    if (reason !== null && reason !== "layer1-result") {
      const detail = this.page.notRunDetail === null ? "" : ` ${this.page.notRunDetail}`;
      return Report.shown(`Page check: not run.${detail}`);
    }
    // The page check runs only for a site whose files pass or need review.
    const result = this.result();
    if (result === "DOWN") {
      return "Page check: not run, since the host did not serve a file the check needs.";
    }
    if (result === "FAIL" || reason === "layer1-result") {
      return "Page check: not run, since the files fail.";
    }
    return "Page check: not run. This run checked only the published files.";
  }

  /**
   * Say in a few words why the page check did not run, for the result line.
   *
   * :return: Such as "--files-only" or "no Chrome or Chromium was found".
   */
  notRunReason() {
    if (this.page === null) {
      return "this run checked only the files";
    }
    if (this.page.notRun === "files-only") {
      return "--files-only";
    }
    if (this.page.notRun === "no-chrome") {
      return "no Chrome or Chromium was found";
    }
    if (this.page.notRun === "layer1-result") {
      return "the files did not pass";
    }
    if (this.page.notRun === "no-network") {
      return "the file check loaded no network";
    }
    return this.page.notRunDetail === null ? "it was not started" : Report.shown(this.page.notRunDetail);
  }

  /**
   * Say whether a file not served belongs to the page check: the page, a file it needs,
   * or its model router.
   *
   * :return: True when a page check has a finding added by addDown().
   */
  pageDown() {
    for (const down of this.downs) {
      if (Criteria.isPage(down.finding.check)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say what lets the page check run, for the result line.
   *
   * :return: Such as " Run the check without --files-only.", or "" when the line has
   *   nothing to add.
   */
  notRunFix() {
    if (this.page !== null && this.page.notRun === "files-only") {
      return " Run the check without --files-only.";
    }
    if (this.page !== null && this.page.notRun === "no-chrome") {
      return " Install Chrome or Chromium, or give its path with --chrome.";
    }
    if (this.page !== null && this.page.notRun === "no-key") {
      return " Fix the key, or unset it to skip the real request.";
    }
    return "";
  }

  /**
   * Return the result line: PASS, or FAIL with the failing checks, or FAIL with why the
   * check couldn't finish and what to do.
   *
   * :return: The line, such as "Result: FAIL (M2 manifest.cors, N2 network.cors)".
   */
  summary() {
    const result = this.result();
    const stopped = "The page check stopped with an error, which is a problem in the check, not in your site. Run the check again, and report it if it happens again.";
    if (result === "DOWN") {
      const failing = this.otherFailures();
      const named = failing.length ? ` Checks that fail so far: ${Criteria.labels(failing)}.` : "";
      const what = this.pageDown() ? "The site did not serve its page, a file the page needs, or its model router" : "The host did not serve a file the check needs";
      return `Result: FAIL. ${what}, so the check couldn't finish.${named} Run the check again later. A site that still doesn't answer at judging fails.`;
    }
    if (result === "FAIL") {
      const unserved = this.downs.length ? ". The host also did not serve a file the check needs, so run the check again once it does." : "";
      return `Result: FAIL (${Criteria.labels(this.checksWith("fail"))})${unserved}`;
    }
    if (result === "INCOMPLETE") {
      return `Result: FAIL. Nothing failed, but ${this.incomplete.message}`;
    }
    if (result === "REVIEW") {
      const ids = Criteria.labels(this.checksWith("review"));
      if (this.pageRan()) {
        return `Result: FAIL. Nothing failed, but the page check did not settle: ${ids}. Run the check again.`;
      }
      if (this.pageStopped()) {
        return `Result: FAIL. Nothing failed in the files, but the page check that settles ${ids} didn't finish. ${stopped}`;
      }
      return `Result: FAIL. Nothing failed in the files, but the page check that settles ${ids} didn't run (${this.notRunReason()}).${this.notRunFix()}`;
    }
    // The key is optional, so a PASS may come without the real request; the line says so.
    const skipped = this.realSkipped();
    if (skipped !== null) {
      return `Result: PASS. The files and the page meet the Stage 1 criteria. The check skipped the real model request (${skipped}), so it didn't confirm that a real model accepts the page's requests.`;
    }
    const unconfirmed = this.realUnconfirmed();
    if (unconfirmed !== null) {
      return `Result: PASS. The files and the page meet the Stage 1 criteria. The check's real model request hit a problem on the check's side (${unconfirmed}), so it didn't confirm that a real model accepts the page's requests.`;
    }
    if (this.pageRan()) {
      return "Result: PASS. The files and the page meet the Stage 1 criteria.";
    }
    // Stage 1 needs the page too, so files that pass alone don't make a PASS.
    if (this.pageStopped()) {
      return `Result: FAIL. The files meet the Stage 1 criteria, but the page check didn't finish, so this doesn't say whether the page runs the network (§3, §6). ${stopped}`;
    }
    return `Result: FAIL. The files meet the Stage 1 criteria, but the page check didn't run (${this.notRunReason()}), so this doesn't say whether the page runs the network (§3, §6).${this.notRunFix()}`;
  }

  /**
   * Return the report as plain JSON data, with each URL and error as shown() shows it.
   *
   * :return: The url, check_version (Criteria.VERSION), checked_at (when the check
   *   started, as an ISO time), result (PASS or FAIL, see verdict()), retry (see retry()), summary
   *   (the result line), checks with their findings and rule_url (see Criteria.ruleUrl),
   *   the files read, and page. A finding
   *   the page check settled has settled_by. Each file has url (the final URL),
   *   requested, redirects (each hop's url and status), status, error and second_client
   *   (true when it used an answer from the second client). page is what the page check
   *   did (see pageJson), or null when no page check was tried.
   */
  toJson() {
    const checks = [];
    for (const check of Criteria.CHECKS) {
      const status = this.statusOf(check.id);
      if (status === null) {
        continue;
      }
      const messages = [];
      for (const finding of this.findingsOf(check.id)) {
        const item = {
          status: finding.status,
          message: finding.message,
        };
        if (typeof finding.settledBy === "string") {
          item.settled_by = Report.shown(finding.settledBy);
        }
        messages.push(item);
      }
      checks.push({
        id: check.id,
        code: check.code,
        title: check.title,
        spec: check.spec,
        basis: check.basis,
        rule_url: Criteria.ruleUrl(check.id),
        status: status,
        findings: messages,
      });
    }
    const files = [];
    for (const file of this.files) {
      files.push({
        url: Report.shown(file.url),
        requested: Report.shown(file.requested),
        redirects: Report.maskedRedirects(file),
        status: file.status,
        error: file.error === null ? null : Report.shown(file.error),
        second_client: file.secondClient === true,
      });
    }
    return {
      url: Report.shown(this.url),
      check_version: Criteria.VERSION,
      checked_at: this.checkedAt,
      result: this.verdict(),
      retry: this.retry(),
      summary: this.summary(),
      checks: checks,
      files: files,
      page: this.pageJson(),
    };
  }

  /**
   * Return what the page check did as plain JSON data, with text as shown() shows it.
   *
   * :return: null when no page check was tried; { ran: false, not_run, not_run_detail }
   *   when it did not run; else ran, url, chrome, driver, path, provider, model, format,
   *   tries (each with try, outcome and ms), real_request (made, status and fault) and
   *   error (message and finished_tries, or null).
   */
  pageJson() {
    const page = this.page;
    if (page === null) {
      return null;
    }
    if (!page.ran) {
      return {
        ran: false,
        not_run: Report.shownOrNull(page.notRun),
        not_run_detail: Report.shownOrNull(page.notRunDetail),
      };
    }
    const tries = [];
    for (const one of page.tries) {
      tries.push({
        try: one.try,
        outcome: Report.shownOrNull(one.outcome),
        ms: one.ms,
      });
    }
    return {
      ran: true,
      url: Report.shownOrNull(page.url),
      chrome: Report.shownOrNull(page.chrome),
      driver: Report.shownOrNull(page.driver),
      path: Report.shownOrNull(page.path),
      provider: Report.shownOrNull(page.provider),
      model: Report.shownOrNull(page.model),
      format: Report.shownOrNull(page.format),
      tries: tries,
      real_request: {
        made: page.realRequest.made,
        status: page.realRequest.status,
        fault: Report.shownOrNull(page.realRequest.fault),
      },
      error: page.error === null ? null : {
        message: Report.shown(page.error.message),
        finished_tries: page.error.finishedTries,
      },
    };
  }

  /**
   * Return text as shown() shows it, keeping null as null.
   *
   * :param value: The text, or null.
   * :return: The text to show, or null.
   */
  static shownOrNull(value) {
    return value === null || value === undefined ? null : Report.shown(value);
  }

  /**
   * Copy a file's redirect hops as plain data, with each URL as it was read. A snapshot
   * of the files read uses it, so it keeps any key.
   *
   * :param file: A file from PublicFetch.get().
   * :return: The hops in order, each with url and status. It is empty when the file was
   *   not redirected.
   */
  static redirectsOf(file) {
    const hops = [];
    for (const hop of file.redirects) {
      hops.push({
        url: hop.url,
        status: hop.status,
      });
    }
    return hops;
  }

  /**
   * Copy a file's redirect hops for a report, with each URL as shown() shows it.
   *
   * :param file: A file from PublicFetch.get().
   * :return: The hops in order, each with url and status.
   */
  static maskedRedirects(file) {
    const hops = [];
    for (const hop of Report.redirectsOf(file)) {
      hops.push({
        url: Report.shown(hop.url),
        status: hop.status,
      });
    }
    return hops;
  }
}
