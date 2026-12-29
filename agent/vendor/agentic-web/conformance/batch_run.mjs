// Checks many sites, such as every Devpost submission, and writes one table of results.

import { existsSync, lstatSync } from "node:fs";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import timers from "node:timers/promises";
import { ChromeSession } from "./chrome_session.mjs";
import { Criteria } from "./criteria.mjs";
import { CsvTable } from "./csv_table.mjs";
import { KeyVault } from "./key_vault.mjs";
import { PageCheck } from "./page_check.mjs";
import { PageEvidence } from "./page_evidence.mjs";
import { PageRules } from "./page_rules.mjs";
import { RealExchange } from "./real_exchange.mjs";
import { Report } from "./report.mjs";
import { SavedFetch } from "./saved_fetch.mjs";
import { SiteCheck } from "./site_check.mjs";

/**
 * Runs the file check and the page check on every URL in a file and saves the results.
 *
 * The input is a CSV export, read from one column and an optional fallback column, or a
 * text file with one URL per line. Only the URLs and a label reach the output. The file
 * pass checks 6 sites at a time. The page pass checks Chrome and the keys it needs, then
 * runs 3 page checks at a time. The end steps run both parts of the check again on DOWN
 * rows, make the last real request for provider trouble, and retry ERROR rows once.
 *
 * results.csv and batch_state.json are rewritten after each row, so a stopped run can go
 * on with --resume. Before the run ends, every file it wrote is searched for the runner's
 * keys, and a file that holds one is deleted.
 */
export class BatchRun {
  /**
   * How many file checks to run at once.
   */
  static CONCURRENCY = 6;

  /**
   * How many page checks to run at once, each in its own Chrome.
   */
  static PAGE_CONCURRENCY = 3;

  /**
   * How long to wait before checking DOWN sites again, in milliseconds. Some hosts that
   * sleep when idle take about three minutes to wake.
   */
  static RETRY_DELAY_MS = 180000;

  /**
   * Hosts that hold code, videos or write-ups, not a site to check.
   */
  static SKIP_HOSTS = [
    "devpost.com",
    "github.com",
    "www.github.com",
    "youtube.com",
    "www.youtube.com",
    "youtu.be",
    "vimeo.com",
    "loom.com",
    "www.loom.com",
    "drive.google.com",
    "docs.google.com",
  ];

  /**
   * Hosting platforms whose own address is not a site. Their subdomains are sites, so
   * only these exact hosts are skipped.
   */
  static PLATFORM_HOSTS = [
    "vercel.app",
    "netlify.app",
    "pages.dev",
    "github.io",
    "onrender.com",
    "workers.dev",
    "web.app",
    "firebaseapp.com",
  ];

  /**
   * An http(s) URL inside free text.
   */
  static URL_PATTERN = /https?:\/\/[^\s,;"'<>]+/g;

  /**
   * The columns of results.csv.
   */
  static HEADER = [
    "row",
    "label",
    "url",
    "result",
    "failed_checks",
    "review_checks",
    "first_problem",
    "other_urls",
    "page_result",
    "real_request",
    "settled_reviews",
  ];

  /**
   * The results a row can have, in the order the last line counts them. A row whose page
   * check is still to come counts as PENDING, and one whose last try is due as INCOMPLETE,
   * whatever its file result.
   */
  static RESULTS = [
    "PASS",
    "REVIEW",
    "INCOMPLETE",
    "PENDING",
    "FAIL",
    "DOWN",
    "ERROR",
    "NO URL",
  ];

  /**
   * The file next to results.csv that keeps the run's options and each row's state.
   */
  static STATE_FILE = "batch_state.json";

  /**
   * The version of batch_state.json this class writes and reads.
   */
  static STATE_VERSION = 1;

  /**
   * The options a resumed run takes from batch_state.json.
   */
  static STATE_OPTIONS = [
    "origin",
    "scriptedOnly",
    "filesOnly",
    "parseTimeMs",
    "column",
    "fallbackColumn",
    "labelColumn",
  ];

  /**
   * The options a resumed or rerun batch keeps from batch_state.json unless its command
   * gives them again, each with its command-line flag, in the order the command shows them.
   */
  static CARRIED_OPTIONS = {
    timeoutMs: "--timeout",
    chrome: "--chrome",
    concurrency: "--concurrency",
    retryDelayMs: "--retry-delay",
  };

  /**
   * The characters a word of a printed command may hold without quotes.
   */
  static PLAIN_WORD = /^[A-Za-z0-9._/:@%+=,-]+$/;

  /**
   * The states a row in batch_state.json can be in.
   */
  static PAGE_STATES = [
    "pending",
    "done",
    "error",
    "down",
  ];

  /**
   * The endings of a row's file check reports.
   */
  static REPORT_ENDINGS = [
    ".txt",
    ".json",
    ".files.json",
  ];

  /**
   * The endings of a row's page check files: its evidence and its screenshot.
   */
  static PAGE_ENDINGS = [
    ".page.json",
    ".page.png",
  ];

  /**
   * Where an ERROR retry keeps the first attempt's evidence and screenshot while it runs,
   * in PAGE_ENDINGS' order. The retry puts them back when it finishes fewer tries.
   */
  static PREV_ENDINGS = [
    ".page.prev.json",
    ".page.prev.png",
  ];

  /**
   * The start of the FAIL message of a page that a rerun found down, when the row already
   * had its one DOWN re-check.
   */
  static RECHECK_USED = "The site was down when the check ran again after a fix to the check, and it already had its one second check in this judging run.";

  /**
   * The page results --reevaluate looks at again. An ERROR row waits for --finalize, and a
   * PENDING row has no final page result yet.
   */
  static REEVALUATED = [
    "PASS",
    "FAIL",
    "DOWN",
    "INCOMPLETE",
    "NOT RUN",
  ];

  /**
   * Store the options, the fetch to use, where to print and how to make a page check.
   *
   * :param options: batch (input file), out (output folder), column, fallbackColumn,
   *   labelColumn, origin, concurrency, timeoutMs, retryDelayMs, filesOnly, scriptedOnly,
   *   chrome, resume, rerun and rerunRows, and parseTimeMs (how long the HOCON parser may
   *   take on one network file, SiteCheck's default when not set). For tests only, which
   *   the command line never sets: localHttp (true to let the file check read http sites
   *   on this computer, as the page tests serve them) and keys (a KeyVault to use instead
   *   of one over process.env, such as one with a stand-in provider).
   * :param fetchImpl: The fetch function. The key check's control requests use it too.
   * :param print: A function that prints one line.
   * :param secondFetch: A second fetch function that asks again after a 403, or null.
   * :param pageFactory: A function (facts, options) that returns a page check, or null for
   *   a new PageCheck.
   */
  constructor(options, fetchImpl, print, secondFetch = null, pageFactory = null) {
    this.options = Object.assign({}, options);
    this.fetch = fetchImpl;
    this.secondFetch = secondFetch;
    this.print = print;
    this.pageFactory = typeof pageFactory === "function" ? pageFactory : BatchRun.pageCheck;
    // 0, or 2 once the run stopped or found a real key in a file it wrote.
    this.exitCode = 0;
    this.keys = null;
    // The Chrome the page checks use, once it was found and started.
    this.chrome = null;
    // True once Chrome and the keys were checked for page checks.
    this.ready = false;
    // One per input row: item, cells (its row in results.csv), report, facts and state.
    this.entries = [];
    this.csvPath = null;
    // True once the run's folder is known to hold its own results, so the last scan may
    // look at the files it writes there.
    this.ownsFolder = false;
    // Writes of results.csv and batch_state.json, one after another.
    this.saving = Promise.resolve();
    // The lines to print last when the run stopped, or null.
    this.stopLines = null;
    // Lines to print after the counts that don't stop the run, such as the command that
    // goes on.
    this.afterLines = [];
  }

  /**
   * Run the batch: the file pass (or, with --resume or --rerun, a replay of the pending
   * rows), the page pass and the end steps.
   *
   * :return: The count of each result in RESULTS, by name.
   * :raises Error: When the input cannot be read, a column is not in it, or results.csv
   *   cannot be written.
   */
  async run() {
    this.exitCode = 0;
    this.stopLines = null;
    this.afterLines = [];
    this.ownsFolder = false;
    this.keys = this.newKeys();
    let finished = false;
    try {
      await this.prepare();
      await this.persist();
      await this.pagePass();
      if (this.stopLines === null) {
        await this.endSteps();
      }
      finished = true;
      return this.counts();
    } finally {
      // The last scan runs on every way out: a normal end, a stop and a thrown error. It
      // comes before the last lines, so they can name a deleted file.
      await this.lastScan();
      if (finished) {
        this.printEnd();
      }
    }
  }

  /**
   * Give the runner's keys for one run: the tests' KeyVault when one was given, else one
   * over process.env.
   *
   * :return: The KeyVault.
   */
  newKeys() {
    const given = this.options.keys;
    return given !== null && typeof given === "object" ? given : new KeyVault(process.env);
  }

  /**
   * Make the file check of one row.
   *
   * :param url: The row's URL.
   * :param saved: A SavedFetch that replays the row's saved files, or null to read them
   *   from the network.
   * :return: The SiteCheck.
   */
  siteCheck(url, saved) {
    return new SiteCheck(url, {
      fetch: saved === null ? this.fetch : saved.fetch,
      secondFetch: saved === null ? this.secondFetch : saved.secondFetch,
      origin: this.options.origin,
      timeoutMs: this.options.timeoutMs,
      parseTimeMs: this.options.parseTimeMs,
      // A batch requests only https, not even http to this computer; only the page tests
      // set localHttp, for fixtures served on this computer.
      localHttp: this.options.localHttp === true,
    });
  }

  /**
   * Get every row ready for the page pass: a fresh run reads the input and runs the file
   * pass; a resumed run reads results.csv and batch_state.json and replays its pending
   * rows from their saved files.
   *
   * :raises Error: When a file cannot be read or does not fit.
   */
  async prepare() {
    const table = this.options.resume || this.options.rerun || null;
    if (table !== null) {
      await this.loadRun(table);
      if (this.options.rerun) {
        await this.applyRerun(this.options.rerunRows);
      }
      await this.pool(this.entriesIn("pending"), this.fileConcurrency(), this.replayOne.bind(this));
      return;
    }
    this.csvPath = path.join(this.options.out, "results.csv");
    // A new run would replace an earlier run's table and state, such as which rows had
    // their second check and how many requests used the runner's key.
    if (existsSync(this.csvPath) || existsSync(this.statePath())) {
      throw new Error(`${this.options.out} already holds an earlier batch's results. To go on with it, run: ${this.resumeCommand()}. Or give --out an empty folder.`);
    }
    const text = await readFile(this.options.batch, "utf8");
    const items = this.items(text);
    await mkdir(path.join(this.options.out, "sites"), {
      recursive: true,
    });
    this.ownsFolder = true;
    this.entries = [];
    for (const item of items) {
      this.entries.push(BatchRun.newEntry(item));
    }
    await this.pool(this.entries, this.fileConcurrency(), this.fileOne.bind(this));
  }

  /**
   * Make the record of one input row.
   *
   * :param item: The item from items().
   * :return: item, and cells, report, facts and state, all null until checked, and
   *   retrying, true only while the row's ERROR retry runs.
   */
  static newEntry(item) {
    return {
      item: item,
      cells: null,
      report: null,
      facts: null,
      state: null,
      retrying: false,
    };
  }

  /**
   * Check one row's files in the file pass and print its line.
   *
   * :param entry: The row's record.
   * :param index: The row's position, from 0.
   * :param total: How many rows there are.
   */
  async fileOne(entry, index, total) {
    const item = entry.item;
    if (!item.url) {
      this.print(Report.shown(`[${index + 1}/${total}] NO URL  row ${item.row} ${item.label}`));
      entry.cells = BatchRun.noUrlRow(item);
      return;
    }
    // Page files an earlier batch left in this folder are not this run's, so they must
    // not count toward this row's runner-key requests.
    await this.removeEndings(item, BatchRun.PAGE_ENDINGS.concat(BatchRun.PREV_ENDINGS));
    await this.checkFiles(entry, null);
    this.print(BatchRun.rowLine(`[${index + 1}/${total}]`, entry));
  }

  /**
   * Run the file check on one row, save its reports, and set its row and state. A row
   * whose files pass or need review waits for the page check; any other row is done,
   * DOWN or ERROR, and one still DOWN after its second check FAILs.
   *
   * :param entry: The row's record, changed in place.
   * :param saved: A SavedFetch that replays the row's saved files, or null to read them
   *   from the network and save them.
   */
  async checkFiles(entry, saved) {
    const item = entry.item;
    const previous = entry.state;
    try {
      const check = this.siteCheck(item.url, saved);
      const report = await check.run();
      const reason = this.notRunReason(report);
      const facts = reason === null ? check.facts() : null;
      let notRun = null;
      if (reason !== null || facts === null) {
        notRun = reason !== null ? PageCheck.notRun(reason, null) : PageCheck.notRun(PageCheck.NO_NETWORK, PageCheck.NO_NETWORK_TEXT);
        report.addPage(notRun);
        // A page result of an earlier pass does not belong to this file result.
        await this.removeEndings(item, BatchRun.PAGE_ENDINGS.concat(BatchRun.PREV_ENDINGS));
      }
      await this.save(item, report, saved === null);
      let page = "pending";
      if (notRun !== null) {
        page = report.result() === "DOWN" ? "down" : "done";
      }
      entry.report = report;
      entry.facts = facts;
      entry.state = BatchRun.stateFor(previous, page);
      entry.cells = BatchRun.rowOf(item, report, notRun, false);
      this.settleIfDown(entry, false);
    } catch (error) {
      // One site's error must not end the run, so its row says what went wrong.
      entry.report = null;
      entry.facts = null;
      entry.state = BatchRun.stateFor(previous, "error");
      entry.cells = BatchRun.errorRow(item, error);
      // An ERROR row has no reports, so remove any left by an earlier pass or by a save
      // that stopped partway.
      await this.removeSaved(item);
    }
  }

  /**
   * Say why a row's page check does not run, from its file check's report.
   *
   * :param report: The row's Report.
   * :return: "files-only", "layer1-result", or null when the page check runs.
   */
  notRunReason(report) {
    if (this.options.filesOnly) {
      return "files-only";
    }
    const result = report.result();
    return result === "PASS" || result === "REVIEW" ? null : "layer1-result";
  }

  /**
   * Make a row's state, keeping which end steps it already had and the runner-key
   * requests its page checks made.
   *
   * :param previous: Its state so far, or null.
   * :param page: "pending", "done", "error" or "down".
   * :return: page, lastTry (false), errorRetried, downRechecked, recheckUsed (true for a
   *   row --rerun set to pending after its DOWN re-check was used) and requests ({
   *   attempts, otherAttempts }, or null).
   */
  static stateFor(previous, page) {
    return {
      page: page,
      lastTry: false,
      errorRetried: previous !== null && previous.errorRetried === true,
      downRechecked: previous !== null && previous.downRechecked === true,
      recheckUsed: previous !== null && previous.recheckUsed === true,
      requests: previous !== null ? BatchRun.largestRequests([previous.requests]) : null,
    };
  }

  /**
   * Run the page pass over the rows that wait for the page check.
   */
  async pagePass() {
    await this.pagesFor(this.entriesIn("pending"));
  }

  /**
   * Run the page check on some rows, 3 at a time, once Chrome and the keys were checked.
   *
   * :param entries: The rows, each with its report and facts.
   */
  async pagesFor(entries) {
    if (!entries.length || !(await this.readyForPages())) {
      return;
    }
    await this.pool(entries, this.pageConcurrency(), this.pageOne.bind(this, "run", "page"));
  }

  /**
   * Check, once, that Chrome starts and that the keys the rows need work. A problem with
   * either stops the batch before its first page check.
   *
   * :return: True when page checks can run; false when the batch stopped.
   */
  async readyForPages() {
    if (this.ready) {
      return true;
    }
    // From here on, Ctrl+C still gets the last scan.
    ChromeSession.installCleanup(this.signalScan.bind(this));
    const problem = await this.chromeProblem();
    if (problem !== null) {
      this.stopLines = this.chromeStop(problem);
      return false;
    }
    const stop = await this.checkKeys();
    if (stop !== null) {
      this.stopLines = stop;
      return false;
    }
    this.ready = true;
    return true;
  }

  /**
   * Find Chrome and start it once, to check that it starts and is new enough.
   *
   * :return: Why the page check cannot use it, or null when it can. It also keeps the
   *   Chrome found for the page checks.
   */
  async chromeProblem() {
    const binary = ChromeSession.locate(this.options.chrome || null);
    if (binary === null) {
      // Snap's Chromium, found or asked for, is refused with the reason.
      const note = ChromeSession.findChrome(this.options.chrome || null).note;
      if (note !== null) {
        return note.replace(/\.$/, "");
      }
      return this.options.chrome ? `no Chrome at ${this.options.chrome}` : "no Chrome or Chromium was found";
    }
    let info = null;
    try {
      info = await ChromeSession.browserInfo(binary);
    } catch (error) {
      return SiteCheck.errorText(error);
    }
    const problem = ChromeSession.versionProblem(info);
    if (problem !== null) {
      return BatchRun.firstSentence(problem);
    }
    this.chrome = binary;
    return null;
  }

  /**
   * Build the lines that stop the batch for Chrome. The command goes on its own line, so
   * no sentence's period follows it.
   *
   * :param reason: Why Chrome can't be used, such as "no Chrome or Chromium was found".
   * :return: The lines.
   */
  chromeStop(reason) {
    return [
      Report.shown(`Stopped before the page pass: the page check needs Chrome or Chromium ${ChromeSession.MIN_MAJOR} or newer that starts on this computer (${reason}). Install it, then run this, with --chrome <path> if it is not in the usual place:`),
      Report.shown(`  ${this.resumeCommand()}`),
    ];
  }

  /**
   * Give the command that resumes this batch, as check_site's usage writes it. The command
   * line takes --resume alone, not with --batch.
   *
   * :return: Such as "node conformance/check_site.mjs --resume 'Stage 1/results.csv'".
   */
  resumeCommand() {
    return this.command([
      "--resume",
      this.csvPath,
    ]);
  }

  /**
   * Give a check_site command for this batch: the words given, then the batch's --timeout,
   * --chrome, --concurrency and --retry-delay when they were set, each word quoted the way
   * a shell needs it.
   *
   * :param words: The words after the script's name, such as ["--resume", <csv>].
   * :return: The command, starting "node conformance/check_site.mjs".
   */
  command(words) {
    const all = [
      "node",
      "conformance/check_site.mjs",
    ];
    for (const word of words) {
      all.push(BatchRun.shellWord(String(word)));
    }
    for (const name of Object.keys(BatchRun.CARRIED_OPTIONS)) {
      const value = this.options[name];
      if (value !== null && value !== undefined && value !== "") {
        all.push(BatchRun.CARRIED_OPTIONS[name]);
        all.push(BatchRun.shellWord(String(value)));
      }
    }
    return all.join(" ");
  }

  /**
   * Write one word of a printed command so a POSIX shell reads it back as it is: as it is
   * when it holds only plain characters, else in single quotes.
   *
   * :param text: The word, such as a path.
   * :return: The word, quoted when needed. A quote inside it is written as '\''.
   */
  static shellWord(text) {
    if (BatchRun.PLAIN_WORD.test(text)) {
      return text;
    }
    return `'${text.split("'").join("'\\''")}'`;
  }

  /**
   * Check the runner's keys before the page checks. A key a row needs that is set must
   * work, or the batch stops. A needed key that is not set only skips those rows' real
   * request, since the key is optional. A needed key whose test met provider trouble,
   * such as a 429, is kept with a line, since that says nothing about the key. Other keys
   * that are set are checked too, and only warn.
   *
   * :return: The lines that stop the batch, or null when no needed key is broken.
   */
  async checkKeys() {
    if (this.options.scriptedOnly) {
      this.print("Keys: not checked, since --scripted-only makes no real model request.");
      return null;
    }
    await this.lastTryFacts();
    const needs = this.keyNeeds();
    const rows = await RealExchange.preflight(this.keys, Array.from(needs.keys()), this.fetch);
    const problems = [];
    const working = [];
    for (const row of rows) {
      const count = needs.has(row.provider) ? needs.get(row.provider) : 0;
      if (row.ok) {
        working.push(this.providerName(row.provider));
      } else if (row.required && row.problem === RealExchange.NOT_SET) {
        this.print(this.masked(`Keys: ${row.variable} is not set, so ${BatchRun.rowsSkip(count)} the real model request.`));
      } else if (row.required && row.busy) {
        // A busy provider isn't a broken key: each real request retries provider trouble,
        // and the batch makes a last try at its end.
        this.print(this.masked(`Keys: ${row.variable} couldn't be tested just now: ${row.problem}. That is the provider being busy, not the key, so the batch goes on with it (${BatchRun.rowsNeed(count)}).`));
      } else if (row.required) {
        const name = row.variable === null ? row.provider : row.variable;
        problems.push(this.masked(`  ${name}: ${row.problem} (${BatchRun.rowsNeed(count)})`));
      } else {
        this.print(this.masked(BatchRun.keyWarning(row.variable, row.problem)));
      }
    }
    if (problems.length) {
      const lines = [
        "Stopped before the page pass. These keys are set but don't work:",
      ];
      for (const line of problems) {
        lines.push(line);
      }
      lines.push("Fix them, or unset them to skip the real request, then run:");
      lines.push(Report.shown(`  ${this.resumeCommand()}`));
      return lines;
    }
    this.print(this.masked(this.keysLine(working)));
    return null;
  }

  /**
   * Replay the saved files of each row whose last try is due but whose facts are not
   * known, as in a resumed run, so the key check counts the provider it needs.
   */
  async lastTryFacts() {
    for (const entry of this.entries) {
      if (entry.state !== null && entry.state.lastTry && entry.facts === null) {
        await this.freshReport(entry);
      }
    }
  }

  /**
   * Count the rows that need each provider's key, as KeyVault.neededKey() works it out,
   * for each row that waits for a page check or a last try.
   *
   * :return: A Map from provider id to how many rows need it.
   */
  keyNeeds() {
    const needs = new Map();
    for (const entry of this.entries) {
      if (entry.state === null || entry.facts === null) {
        continue;
      }
      if (entry.state.page !== "pending" && !entry.state.lastTry) {
        continue;
      }
      const need = this.keys.neededKey(entry.facts.router);
      if (need.need === "one") {
        needs.set(need.provider, (needs.has(need.provider) ? needs.get(need.provider) : 0) + 1);
      }
    }
    return needs;
  }

  /**
   * Build the line that says which keys work and which are not set.
   *
   * :param working: The names of the providers whose keys work.
   * :return: Such as "Keys: Otari and OpenAI work. Not set: Anthropic, Groq."
   */
  keysLine(working) {
    const notSet = [];
    for (const status of this.keys.status()) {
      if (!status.set && status.problem === null) {
        notSet.push(status.name);
      }
    }
    let text = "Keys: none work.";
    if (working.length === 1) {
      text = `Keys: ${working[0]} works.`;
    } else if (working.length > 1) {
      text = `Keys: ${SiteCheck.andList(working)} work.`;
    }
    if (notSet.length) {
      text += ` Not set: ${notSet.join(", ")}.`;
    }
    return text;
  }

  /**
   * Word a warning about a key that is set but fails, when no row needs it.
   *
   * :param variable: The key's variable, such as CONFORMANCE_GROQ_API_KEY.
   * :param problem: The problem, such as "refused (401: Invalid API key)".
   * :return: The warning line.
   */
  static keyWarning(variable, problem) {
    let verb = "";
    if (problem.startsWith("refused") || problem.startsWith("busy")) {
      verb = "was ";
    } else if (problem.startsWith("out of credit")) {
      verb = "is ";
    } else if (problem.startsWith("no answer")) {
      verb = "got ";
    }
    return `Warning: ${variable} ${verb}${problem}. No row needs it now.`;
  }

  /**
   * Say how many rows need a key.
   *
   * :param count: The number of rows.
   * :return: Such as "1 row needs it" or "12 rows need it".
   */
  static rowsNeed(count) {
    return count === 1 ? "1 row needs it" : `${count} rows need it`;
  }

  /**
   * Say how many rows skip the real request.
   *
   * :param count: How many rows.
   * :return: Such as "1 row skips" or "3 rows skip".
   */
  static rowsSkip(count) {
    return count === 1 ? "1 row skips" : `${count} rows skip`;
  }

  /**
   * Give a provider's name for a message.
   *
   * :param id: The provider id, such as "openai".
   * :return: Its name, such as "OpenAI", or the id when it is not a known provider.
   */
  providerName(id) {
    const entry = this.keys.provider(id);
    return entry === null ? String(id) : entry.name;
  }

  /**
   * Show text as the batch prints it: the runner's keys replaced, other keys masked and
   * control characters written as escapes.
   *
   * :param text: The text.
   * :return: The text to print.
   */
  masked(text) {
    return Report.shown(this.keys.mask(text));
  }

  /**
   * Run one page check, or a row's last try, and record what it found. A result that
   * stops the batch leaves the row as it was, so --resume runs it again.
   *
   * :param kind: "run" for a page check, "lastTry" for the end-of-batch real request.
   * :param label: The word in the printed line, such as "page".
   * :param entry: The row's record, with a report the page result was not added to yet.
   * :param index: The row's position in this pass, from 0.
   * :param total: How many rows the pass has.
   */
  async pageOne(kind, label, entry, index, total) {
    const options = this.pageOptions(entry.item);
    // Only an ERROR retry keeps the first attempt's files, since a row still in ERROR at
    // the end keeps what its finished tries showed.
    const keep = kind === "run" && entry.state !== null && entry.state.page === "error";
    if (kind === "run") {
      // A page check starts from nothing, so the evidence and screenshot of an earlier
      // run, such as one a stop cut short, must not outlive it. Its runner-key requests
      // still count toward the site's limit. A last try adds to the saved evidence.
      const counts = await this.setAside(entry.item, keep);
      if (entry.state !== null) {
        // The row's state keeps the highest count, since a later run that makes no real
        // visit, such as one that finds the page down, saves evidence that shows none.
        // It is saved before the check starts, so a stop or Ctrl+C can't lose it.
        entry.state.requests = BatchRun.largestRequests([entry.state.requests, counts]);
        await this.persist();
      }
      options.priorRequests = BatchRun.largestRequests([entry.state !== null ? entry.state.requests : counts]);
    }
    let result = null;
    try {
      const page = this.pageFactory(entry.facts, options);
      result = kind === "lastTry" ? await page.lastTry(options.evidenceFile) : await page.run();
    } catch (error) {
      result = BatchRun.pageError(error);
    }
    const prefix = `[${label} ${index + 1}/${total}]`;
    if (BatchRun.isObject(result.stop) || (result.ran !== true && result.notRun === "no-chrome")) {
      // The first stop names the reason; the rows still running finish. An ERROR retry
      // that stopped is still due, so --resume runs it.
      entry.retrying = false;
      if (this.stopLines === null) {
        this.stopLines = BatchRun.isObject(result.stop) ? this.stopText(result.stop) : this.chromeStop("no Chrome or Chromium was found");
      }
      this.print(Report.shown(`${prefix} STOPPED row ${entry.item.row} ${entry.item.label ? `${entry.item.label} ` : ""}${entry.item.url}`));
      return;
    }
    if (keep) {
      await this.settleAside(entry.item, result);
    }
    await this.applyPage(entry, result, kind === "lastTry");
    this.print(BatchRun.rowLine(prefix, entry));
  }

  /**
   * Clear a row's page files before its page check runs again, and count the runner-key
   * requests the earlier runs made. An ERROR retry first moves the evidence and screenshot
   * aside, unless an earlier retry that was cut short already did.
   *
   * :param item: The row's item.
   * :param keep: True for an ERROR retry.
   * :return: { attempts, otherAttempts } from the saved evidence, or null when it shows
   *   no real request.
   */
  async setAside(item, keep) {
    const stem = this.stem(item);
    const current = await BatchRun.readEvidence(`${stem}${BatchRun.PAGE_ENDINGS[0]}`);
    const earlier = await BatchRun.readEvidence(`${stem}${BatchRun.PREV_ENDINGS[0]}`);
    const counts = BatchRun.priorRequests([current, earlier]);
    let aside = false;
    for (const ending of BatchRun.PREV_ENDINGS) {
      aside = aside || existsSync(`${stem}${ending}`);
    }
    if (keep && !aside) {
      await this.moveEndings(item, BatchRun.PAGE_ENDINGS, BatchRun.PREV_ENDINGS);
    }
    await this.removeEndings(item, BatchRun.PAGE_ENDINGS);
    return counts;
  }

  /**
   * Settle the files an ERROR retry moved aside: put the first attempt's back when the
   * retry also stopped with an error and finished fewer tries, else delete them.
   *
   * :param item: The row's item.
   * :param result: The retry's PageResult.
   */
  async settleAside(item, result) {
    const earlier = await BatchRun.readEvidence(`${this.stem(item)}${BatchRun.PREV_ENDINGS[0]}`);
    const error = BatchRun.isObject(result.error) ? result.error : null;
    const finished = error !== null && Number.isInteger(error.finishedTries) ? error.finishedTries : 0;
    if (earlier !== null && error !== null && finished < PageCheck.finishedTries(earlier)) {
      await this.removeEndings(item, BatchRun.PAGE_ENDINGS);
      await this.moveEndings(item, BatchRun.PREV_ENDINGS, BatchRun.PAGE_ENDINGS);
      return;
    }
    await this.removeEndings(item, BatchRun.PREV_ENDINGS);
  }

  /**
   * Count the runner-key requests and the other real requests some saved evidence shows,
   * taking the largest of each.
   *
   * :param evidences: EvidenceFiles, or null for one that is not there.
   * :return: { attempts, otherAttempts }, or null when none shows a real request.
   */
  static priorRequests(evidences) {
    const counts = [];
    for (const evidence of evidences) {
      counts.push(evidence !== null && BatchRun.isObject(evidence) ? evidence.real : null);
    }
    return BatchRun.largestRequests(counts);
  }

  /**
   * Take the largest of some request counts, each count on its own.
   *
   * :param counts: Objects with attempts and otherAttempts, or anything else, which counts
   *   as none.
   * :return: { attempts, otherAttempts }, a new object, or null when none shows a request.
   */
  static largestRequests(counts) {
    let attempts = 0;
    let otherAttempts = 0;
    for (const count of counts) {
      if (!BatchRun.isObject(count)) {
        continue;
      }
      if (Number.isInteger(count.attempts)) {
        attempts = Math.max(attempts, count.attempts);
      }
      if (Number.isInteger(count.otherAttempts)) {
        otherAttempts = Math.max(otherAttempts, count.otherAttempts);
      }
    }
    if (attempts === 0 && otherAttempts === 0) {
      return null;
    }
    return {
      attempts: attempts,
      otherAttempts: otherAttempts,
    };
  }

  /**
   * Add a page result to a row's report, set its row and state, and save it all.
   *
   * :param entry: The row's record.
   * :param result: The PageResult.
   * :param afterLastTry: True when the result is the row's last try, which never asks
   *   for another.
   */
  async applyPage(entry, result, afterLastTry) {
    const report = entry.report;
    report.addPage(result);
    const failed = BatchRun.isObject(result.error);
    // A last try that stopped with an error is still due: its retry is another last try,
    // never a new page check, which would send the runner's key more times than allowed.
    const lastTry = failed ? afterLastTry : !afterLastTry && BatchRun.isObject(result.pending) && result.pending.lastTry === true;
    entry.state.lastTry = lastTry;
    // An ERROR retry counts as done only once its result is applied, even another ERROR.
    if (entry.retrying) {
      entry.state.errorRetried = true;
      entry.retrying = false;
    }
    entry.state.page = "done";
    if (failed) {
      entry.state.page = "error";
    } else if (report.result() === "DOWN") {
      entry.state.page = "down";
    }
    entry.cells = BatchRun.rowOf(entry.item, report, result, lastTry);
    this.settleIfDown(entry, true);
    await this.save(entry.item, report, false);
    await this.saveEvidence(entry.item, result);
    await this.persist();
  }

  /**
   * Give the options of one row's page check.
   *
   * :param item: The row's item.
   * :return: The options for the page factory. priorRequests is null here; pageOne sets
   *   it for a page check that follows an earlier one in the same judging run.
   */
  pageOptions(item) {
    const stem = this.stem(item);
    return {
      chrome: this.chrome,
      localSite: false,
      showBrowser: false,
      scriptedOnly: this.options.scriptedOnly === true,
      keys: this.keys,
      batch: true,
      evidenceFile: `${stem}.page.json`,
      screenshotDir: path.dirname(stem),
      print: null,
      priorRequests: null,
    };
  }

  /**
   * Make a new page check, the default page factory.
   *
   * :param facts: The site's SiteFacts.
   * :param options: The page check's options.
   * :return: The PageCheck.
   */
  static pageCheck(facts, options) {
    return new PageCheck(facts, options);
  }

  /**
   * Build the result of a page check that threw, which is an ERROR.
   *
   * :param error: What it threw.
   * :return: A PageResult that ran and has an error.
   */
  static pageError(error) {
    return {
      ran: true,
      notRun: null,
      notRunDetail: null,
      verdict: null,
      evidence: null,
      page: null,
      stop: null,
      error: {
        message: SiteCheck.errorText(error),
        finishedTries: 0,
      },
      pending: {
        lastTry: false,
        downRecheck: false,
      },
    };
  }

  /**
   * Build the lines that stop the batch for a key. The command goes on its own line, so
   * no sentence's period follows it.
   *
   * :param stop: The PageResult's stop: reason ("credit" or "key"), provider and variable.
   * :return: The lines.
   */
  stopText(stop) {
    const what = stop.reason === "credit" ? "ran out of credit" : "was refused";
    return [
      this.masked(`Stopped: the ${this.providerName(stop.provider)} key in ${stop.variable} ${what}. Fix it, then run:`),
      this.masked(`  ${this.resumeCommand()}`),
    ];
  }

  /**
   * Run the end steps in order: both parts of the check again on DOWN rows, the last
   * tries, and the ERROR rows once more. A retried row whose provider had trouble gets its
   * last try too, a last try that stopped with an error gets its one more run there, and a
   * row that turns DOWN at its ERROR retry or its last try still gets its one DOWN
   * re-check.
   */
  async endSteps() {
    await this.recheckDown();
    if (this.stopLines === null) {
      await this.lastTries();
    }
    if (this.stopLines === null) {
      await this.retryErrors();
    }
    if (this.stopLines === null) {
      await this.recheckDown();
    }
    if (this.stopLines === null) {
      await this.lastTries();
    }
    if (this.stopLines === null) {
      await this.recheckDown();
    }
  }

  /**
   * Wait, then run both parts of the check on the DOWN rows once more; a row still DOWN
   * then FAILs (see settleDown). The first check wakes a host that sleeps when idle, so the
   * second can find it awake.
   */
  async recheckDown() {
    const due = [];
    for (const entry of this.entriesIn("down")) {
      if (!entry.state.downRechecked) {
        due.push(entry);
      }
    }
    if (!due.length) {
      return;
    }
    const delayMs = this.retryDelay();
    this.print(BatchRun.retryLine(due.length, delayMs));
    if (delayMs > 0) {
      await this.pause(delayMs);
    }
    for (const entry of due) {
      entry.state.downRechecked = true;
    }
    await this.pool(due, this.fileConcurrency(), this.recheckOne.bind(this));
    await this.persist();
    await this.pagesFor(BatchRun.pendingOf(due));
  }

  /**
   * Check one row's files again from the network and print its line.
   *
   * :param entry: The row's record.
   * :param index: The row's position in this pass, from 0.
   * :param total: How many rows the pass has.
   */
  async recheckOne(entry, index, total) {
    await this.checkFiles(entry, null);
    this.print(BatchRun.rowLine(`[${index + 1}/${total}]`, entry));
  }

  /**
   * Make the last real request for each row whose provider had trouble, with facts from
   * a replay of its saved files.
   */
  async lastTries() {
    const due = [];
    for (const entry of this.entries) {
      if (entry.state !== null && entry.state.lastTry) {
        due.push(entry);
      }
    }
    if (!due.length || !(await this.readyForPages())) {
      return;
    }
    this.print(`Making the last real request for ${due.length} row${due.length === 1 ? "" : "s"} whose model provider had trouble.`);
    await this.pool(due, this.pageConcurrency(), this.lastTryOne.bind(this));
  }

  /**
   * Make one row's last try.
   *
   * :param entry: The row's record.
   * :param index: The row's position in this pass, from 0.
   * :param total: How many rows the pass has.
   */
  async lastTryOne(entry, index, total) {
    if (await this.freshReport(entry)) {
      await this.pageOne("lastTry", "last try", entry, index, total);
    }
  }

  /**
   * Run each ERROR row once more: a row whose file check stopped gets both parts of the
   * check again, and a row whose page check stopped gets its page check again. A row whose
   * last try stopped is left to the next last-try pass.
   */
  async retryErrors() {
    const due = [];
    for (const entry of this.entriesIn("error")) {
      if (!entry.state.errorRetried && !entry.state.lastTry) {
        due.push(entry);
      }
    }
    if (!due.length) {
      return;
    }
    this.print(`Checking ${due.length} ERROR row${due.length === 1 ? "" : "s"} once more, since an error comes from the check or this computer, not the site.`);
    const files = [];
    const pages = [];
    for (const entry of due) {
      if (entry.cells[8] === "ERROR") {
        // A stop or Ctrl+C can cut a page check short, so the retry counts once its
        // result is applied (see applyPage), and --resume runs it again until then.
        entry.retrying = true;
        pages.push(entry);
      } else {
        entry.state.errorRetried = true;
        files.push(entry);
      }
    }
    await this.pool(files, this.fileConcurrency(), this.recheckOne.bind(this));
    const pending = BatchRun.pendingOf(files);
    for (const entry of pages) {
      if (await this.freshReport(entry)) {
        pending.push(entry);
      }
    }
    await this.persist();
    await this.pagesFor(pending);
  }

  /**
   * Replay a row's saved files to get a file check report the page result was not added
   * to yet, and the facts. A row whose replay fails, or no longer passes, gets that result.
   *
   * :param entry: The row's record; report and facts are set here.
   * :return: True when the page check can run on the row.
   */
  async freshReport(entry) {
    try {
      const saved = await SavedFetch.forRow(this.stem(entry.item));
      const check = this.siteCheck(entry.item.url, saved);
      entry.report = await check.run();
      entry.facts = this.notRunReason(entry.report) === null ? check.facts() : null;
    } catch (error) {
      entry.report = null;
      entry.facts = null;
      entry.state = BatchRun.stateFor(entry.state, "error");
      entry.cells = BatchRun.errorRow(entry.item, error);
      if (entry.retrying) {
        // The retry's result is this ERROR, so the row had its retry.
        entry.state.errorRetried = true;
        entry.retrying = false;
      }
      await this.persist();
      return false;
    }
    if (entry.facts !== null) {
      return true;
    }
    // The saved files no longer give a result the page check runs for.
    const reason = this.notRunReason(entry.report);
    await this.applyPage(entry, PageCheck.notRun(reason === null ? PageCheck.NO_NETWORK : reason, reason === null ? PageCheck.NO_NETWORK_TEXT : null), true);
    return false;
  }

  /**
   * Pick the rows that wait for a page check.
   *
   * :param entries: Rows.
   * :return: Those whose state is pending, in order.
   */
  static pendingOf(entries) {
    const pending = [];
    for (const entry of entries) {
      if (entry.state !== null && entry.state.page === "pending") {
        pending.push(entry);
      }
    }
    return pending;
  }

  /**
   * List the rows in one state.
   *
   * :param page: "pending", "done", "error" or "down".
   * :return: The rows, in order.
   */
  entriesIn(page) {
    const found = [];
    for (const entry of this.entries) {
      if (entry.state !== null && entry.state.page === page) {
        found.push(entry);
      }
    }
    return found;
  }

  /**
   * Check a fix to how evidence becomes findings (--reevaluate): turn each row's saved
   * evidence into findings again, and rewrite the rows whose result changed.
   *
   * :param csvPath: The batch's results.csv.
   * :return: The count of each result in RESULTS, by name.
   * :raises Error: When results.csv or batch_state.json cannot be read.
   */
  async reevaluate(csvPath) {
    return this.settleAgain(csvPath, false);
  }

  /**
   * Settle the rows still in ERROR for good (--finalize), only when Stage 1 results are
   * due: checks a finished try decided keep that result, the others take the file
   * result with an INFO, and a REVIEW no try settled passes.
   *
   * :param csvPath: The batch's results.csv.
   * :return: The count of each result in RESULTS, by name.
   * :raises Error: When results.csv or batch_state.json cannot be read.
   */
  async finalize(csvPath) {
    return this.settleAgain(csvPath, true);
  }

  /**
   * Work out the rows' page results again from their saved files and evidence, with no
   * network, no Chrome and no real key.
   *
   * :param csvPath: The batch's results.csv.
   * :param finalize: True for --finalize, false for --reevaluate.
   * :return: The count of each result in RESULTS, by name.
   * :raises Error: When results.csv or batch_state.json cannot be read.
   */
  async settleAgain(csvPath, finalize) {
    this.exitCode = 0;
    this.stopLines = null;
    this.afterLines = [];
    this.ownsFolder = false;
    this.keys = this.newKeys();
    let finished = false;
    try {
      await this.loadRun(csvPath);
      const changed = [];
      const skipped = [];
      const pending = [];
      const crashed = [];
      for (const entry of this.entries) {
        const outcome = await this.settleRow(entry, finalize);
        if (outcome === "changed") {
          changed.push(entry.item.row);
        } else if (outcome === "skipped") {
          skipped.push(entry.item.row);
        } else if (outcome === "pending") {
          pending.push(entry.item.row);
        } else if (outcome === "file-error") {
          crashed.push(entry.item.row);
        }
      }
      await this.persist();
      // A row that couldn't be read was not looked at, so "nothing changed" would be wrong.
      if (!changed.length && !skipped.length && !pending.length) {
        this.print(finalize ? "No page check is in ERROR, so nothing was settled." : "No result changed.");
      }
      if (pending.length) {
        this.afterLines.push("Run the page check on the rows now PENDING with:");
        this.afterLines.push(Report.shown(`  ${this.resumeCommand()}`));
      }
      if (crashed.length) {
        this.afterLines.push("Once the check is fixed, check the rows whose file check stopped with an error again with:");
        this.afterLines.push(Report.shown(`  ${this.command(["--rerun", crashed.join(","), this.csvPath])}`));
      }
      finished = true;
      return this.counts();
    } finally {
      await this.lastScan();
      if (finished) {
        this.printEnd();
      }
    }
  }

  /**
   * Work out one row's page result again: --reevaluate rewrites the row only when its
   * result changed, and sets a row whose file result now lets the page check run back to
   * PENDING; --finalize rewrites every row whose page check is still in ERROR. A row whose
   * saved files can't be read is named and left as it is.
   *
   * :param entry: The row's record.
   * :param finalize: True for --finalize.
   * :return: "changed", "pending", "skipped" (a saved file can't be read), "file-error"
   *   (--finalize: the row's file check stopped with an error) or "same".
   */
  async settleRow(entry, finalize) {
    const page = entry.cells[8];
    const mode = finalize ? "finalize" : "reevaluate";
    if (entry.state === null) {
      return "same";
    }
    if (page === "NOT RUN" && entry.cells[3] === "ERROR") {
      // A file check that stopped with an error left no file result: --finalize has
      // nothing to fall back on, and --reevaluate nothing to work out again.
      if (!finalize) {
        return "same";
      }
      const damaged = await this.damagedSnapshot(entry.item);
      if (damaged !== null) {
        // A resumed run could not read its saved files, so it made the row ERROR.
        this.print(BatchRun.rowNote(mode, entry.item, `stays ERROR, since ${damaged}. ${BatchRun.deleteFirst(entry.item.row)}`));
        return "skipped";
      }
      this.print(BatchRun.rowNote(mode, entry.item, "stays ERROR, since its file check stopped with an error."));
      return "file-error";
    }
    if (finalize ? page !== "ERROR" : !BatchRun.REEVALUATED.includes(page)) {
      return "same";
    }
    const unread = finalize ? "stays ERROR" : "skipped";
    const stem = this.stem(entry.item);
    let saved = null;
    try {
      saved = await SavedFetch.forRow(stem);
    } catch (error) {
      let words = `${unread}, since ${BatchRun.unreadable(`${stem}.files.json`, error)}.`;
      if (finalize && !(error !== null && typeof error === "object" && error.code === "ENOENT")) {
        words = `${words} ${BatchRun.deleteFirst(entry.item.row)}`;
      }
      this.print(BatchRun.rowNote(mode, entry.item, words));
      return "skipped";
    }
    const check = this.siteCheck(entry.item.url, saved);
    let report = null;
    try {
      report = await check.run();
    } catch (error) {
      // One row whose replay stops must not end the pass before the table is saved.
      this.print(BatchRun.rowNote(mode, entry.item, `${unread}, since checking its saved files again stopped with an error (${SiteCheck.errorText(error)}).`));
      return "skipped";
    }
    let result = null;
    if (page === "NOT RUN") {
      const reason = this.notRunReason(report);
      const facts = reason === null ? check.facts() : null;
      if (facts !== null) {
        return this.needsPageCheck(entry, report);
      }
      result = reason !== null ? PageCheck.notRun(reason, null) : PageCheck.notRun(PageCheck.NO_NETWORK, PageCheck.NO_NETWORK_TEXT);
    } else {
      const loaded = await this.savedEvidence(entry, check, finalize);
      if (loaded.problem !== null) {
        this.print(BatchRun.rowNote(mode, entry.item, `${unread}, since ${loaded.problem}.`));
        return "skipped";
      }
      result = BatchRun.savedResult(loaded.evidence, PageRules.evaluate(loaded.evidence, {
        finalize: finalize,
      }));
    }
    report.addPage(result);
    let cells = BatchRun.rowOf(entry.item, report, result, !finalize && entry.state.lastTry);
    if (entry.state.downRechecked && cells[3] === "DOWN") {
      cells = this.settleDown(cells, page !== "NOT RUN" && entry.state.recheckUsed === true);
    }
    if (!finalize && cells[3] === entry.cells[3]) {
      return "same";
    }
    const item = entry.item;
    this.print(BatchRun.rowNote(mode, item, `${entry.cells[3]} -> ${cells[3]}`));
    entry.cells = cells;
    entry.report = report;
    if (finalize) {
      entry.state.page = report.result() === "DOWN" ? "down" : "done";
      // --finalize settles the row for good, so no last try is due after it.
      entry.state.lastTry = false;
    }
    await this.save(item, report, false);
    return "changed";
  }

  /**
   * Give the words --finalize ends a row's line with when the row's saved files are there
   * but can't be read: --rerun reads them again, so the file must go first.
   *
   * :param row: The row's number.
   * :return: The words.
   */
  static deleteFirst(row) {
    return `Delete that file, then run --rerun ${row} to check the row again.`;
  }

  /**
   * Say why a row's saved files can't be read when they are there. A file check that
   * stopped with an error leaves none.
   *
   * :param item: The row's item.
   * :return: Words such as "<file> can't be read (Unexpected end of JSON input)", or null
   *   when the file is not there or reads.
   */
  async damagedSnapshot(item) {
    const stem = this.stem(item);
    try {
      await SavedFetch.forRow(stem);
    } catch (error) {
      if (error !== null && typeof error === "object" && error.code === "ENOENT") {
        return null;
      }
      return BatchRun.unreadable(`${stem}.files.json`, error);
    }
    return null;
  }

  /**
   * Set a row with no page check whose replayed file result now lets the page check run
   * back to PENDING, so --resume checks its page.
   *
   * :param entry: The row's record.
   * :param report: The replay's report, with no page result.
   * :return: "pending".
   */
  async needsPageCheck(entry, report) {
    const item = entry.item;
    this.print(BatchRun.rowNote("reevaluate", item, `${entry.cells[3]} -> PENDING (needs a page check)`));
    entry.report = report;
    entry.state = BatchRun.stateFor(entry.state, "pending");
    entry.cells = BatchRun.rowOf(item, report, null, false);
    await this.save(item, report, false);
    return "pending";
  }

  /**
   * Read the evidence that decides a row's page result again: its .page.json, and for
   * --finalize the first attempt's evidence an ERROR retry set aside, when that one
   * finished more tries.
   *
   * :param entry: The row's record.
   * :param check: The SiteCheck that replayed the row's files.
   * :param finalize: True for --finalize, which treats a missing .page.json as a page
   *   check that finished no try.
   * :return: { evidence, absent, problem }: the EvidenceFile, or null with problem saying
   *   which file can't be read and why, as loadEvidence() gives them.
   */
  async savedEvidence(entry, check, finalize) {
    const stem = this.stem(entry.item);
    const loaded = await BatchRun.loadEvidence(`${stem}${BatchRun.PAGE_ENDINGS[0]}`);
    if (!finalize || (loaded.problem !== null && !loaded.absent)) {
      return loaded;
    }
    let evidence = loaded.evidence;
    const earlier = await BatchRun.readEvidence(`${stem}${BatchRun.PREV_ENDINGS[0]}`);
    if (earlier !== null && (evidence === null || PageCheck.finishedTries(earlier) > PageCheck.finishedTries(evidence))) {
      evidence = earlier;
    }
    if (evidence === null) {
      // A page check that stopped before it saved anything finished no try.
      evidence = this.emptyEvidence(check.facts(), entry.item);
    }
    return {
      evidence: evidence,
      absent: false,
      problem: null,
    };
  }

  /**
   * Read a saved evidence file and say why it can't be used, if it can't.
   *
   * :param file: Its path.
   * :return: { evidence, absent, problem }: the EvidenceFile or null; absent, true when
   *   the file is not there; and problem, null or the words for a message.
   */
  static async loadEvidence(file) {
    let text = "";
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      return {
        evidence: null,
        absent: error !== null && typeof error === "object" && error.code === "ENOENT",
        problem: BatchRun.unreadable(file, error),
      };
    }
    let evidence = null;
    try {
      evidence = JSON.parse(text);
    } catch (error) {
      return {
        evidence: null,
        absent: false,
        problem: BatchRun.unreadable(file, error),
      };
    }
    return {
      evidence: BatchRun.isObject(evidence) ? evidence : null,
      absent: false,
      problem: BatchRun.isObject(evidence) ? null : `${file} is not an evidence file`,
    };
  }

  /**
   * Read a saved evidence file.
   *
   * :param file: Its path.
   * :return: The EvidenceFile, or null when it is not there or is not JSON.
   */
  static async readEvidence(file) {
    return (await BatchRun.loadEvidence(file)).evidence;
  }

  /**
   * Say why a saved file can't be used.
   *
   * :param file: The file's path.
   * :param error: What reading or parsing it threw.
   * :return: Words such as "<file> is not there" or "<file> can't be read (Unexpected end
   *   of JSON input)".
   */
  static unreadable(file, error) {
    if (error !== null && typeof error === "object" && error.code === "ENOENT") {
      return `${file} is not there`;
    }
    // A file system error's message repeats the path, so its code says it shorter.
    const code = error !== null && typeof error === "object" && typeof error.code === "string" ? error.code : null;
    return `${file} can't be read (${code !== null ? code : SiteCheck.errorText(error)})`;
  }

  /**
   * Build a line --reevaluate, --finalize or a resumed run prints about one row.
   *
   * :param mode: Such as "reevaluate".
   * :param item: The row's item.
   * :param text: What happened to the row.
   * :return: The line, with any key masked.
   */
  static rowNote(mode, item, text) {
    return Report.shown(`[${mode}] row ${item.row} ${item.label ? `${item.label} ` : ""}${item.url}: ${text}`);
  }

  /**
   * Build the evidence of a page check that finished no try, for --finalize.
   *
   * :param facts: The row's SiteFacts, or null.
   * :param item: The row's item.
   * :return: An EvidenceFile with no tries and no real request.
   */
  emptyEvidence(facts, item) {
    const given = facts === null ? {} : facts;
    return {
      version: PageEvidence.VERSION,
      url: typeof given.url === "string" ? given.url : item.url,
      pageUrl: typeof given.pageUrl === "string" ? given.pageUrl : null,
      chrome: null,
      run: {
        batch: true,
        localSite: false,
        scriptedOnly: this.options.scriptedOnly === true,
      },
      driver: null,
      facts: PageEvidence.summary(facts),
      providerOrigins: this.keys.providerOrigins(),
      path: null,
      tries: [],
      real: null,
      realVisits: [],
      scripts: [],
      verdict: null,
    };
  }

  /**
   * Build a PageResult from saved evidence and a verdict worked out from it.
   *
   * :param evidence: The EvidenceFile.
   * :param verdict: The PageVerdict.
   * :return: The PageResult.
   */
  static savedResult(evidence, verdict) {
    return {
      ran: true,
      notRun: null,
      notRunDetail: null,
      verdict: verdict,
      evidence: evidence,
      page: {
        url: typeof evidence.pageUrl === "string" ? evidence.pageUrl : null,
        chrome: typeof evidence.chrome === "string" ? evidence.chrome : null,
        driver: typeof evidence.driver === "string" ? evidence.driver : null,
      },
      stop: null,
      error: null,
      pending: {
        lastTry: false,
        downRecheck: false,
      },
    };
  }

  /**
   * Read a batch's results.csv and batch_state.json, take the run's options from the state,
   * and rebuild each row's record.
   *
   * :param csvPath: The batch's results.csv.
   * :raises Error: When a file cannot be read or is not one this class wrote.
   */
  async loadRun(csvPath) {
    this.csvPath = csvPath;
    this.options.out = path.dirname(csvPath);
    let text = "";
    try {
      text = await readFile(csvPath, "utf8");
    } catch (error) {
      throw new Error(`Can't read ${csvPath}: ${SiteCheck.errorText(error)}.`);
    }
    const table = CsvTable.parse(text);
    if (!table.length || table[0].join(",") !== BatchRun.HEADER.join(",")) {
      throw new Error(`${csvPath} does not have the columns of the results.csv this check writes.`);
    }
    const state = await this.readState();
    this.applyState(state);
    this.entries = [];
    for (let index = 1; index < table.length; index += 1) {
      const cells = BatchRun.fullRow(table[index]);
      const row = Number(cells[0]);
      const saved = Object.hasOwn(state.rows, String(row)) && BatchRun.isObject(state.rows[String(row)]) ? state.rows[String(row)] : null;
      this.entries.push({
        item: {
          row: row,
          label: cells[1],
          // results.csv shows a URL with any key masked, so the state keeps such a URL as given.
          url: saved !== null && typeof saved.url === "string" ? saved.url : cells[2],
          others: BatchRun.splitUrls(cells[7]),
        },
        cells: cells,
        report: null,
        facts: null,
        state: saved === null ? null : BatchRun.readRowState(saved),
        retrying: false,
      });
    }
    // Both files are this check's, so the folder holds the run's own results.
    this.ownsFolder = true;
  }

  /**
   * Read batch_state.json next to results.csv.
   *
   * :return: The state: version, options and rows.
   * :raises Error: When it cannot be read or is not a state this class wrote.
   */
  async readState() {
    const file = this.statePath();
    let state = null;
    try {
      state = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      throw new Error(`Can't read ${file}, which a resumed batch needs: ${SiteCheck.errorText(error)}.`);
    }
    if (!BatchRun.isObject(state) || state.version !== BatchRun.STATE_VERSION || !BatchRun.isObject(state.options) || !BatchRun.isObject(state.rows)) {
      throw new Error(`${file} is not a batch state this check can read.`);
    }
    return state;
  }

  /**
   * Take the run's options from its state, so a resumed run checks the way it started.
   * --timeout, --chrome, --concurrency and --retry-delay come from the state only when
   * the command did not give them again.
   *
   * :param state: The state from readState().
   */
  applyState(state) {
    for (const name of BatchRun.STATE_OPTIONS) {
      const value = state.options[name];
      this.options[name] = value === undefined ? null : value;
    }
    this.options.scriptedOnly = state.options.scriptedOnly === true;
    this.options.filesOnly = state.options.filesOnly === true;
    for (const name of Object.keys(BatchRun.CARRIED_OPTIONS)) {
      const given = this.options[name];
      if (given === null || given === undefined) {
        this.options[name] = BatchRun.carriedValue(name, state.options[name]);
      }
    }
  }

  /**
   * Read one kept option from batch_state.json, as the command line would take it.
   *
   * :param name: The option's key, such as "timeoutMs".
   * :param value: The value kept, or undefined.
   * :return: The value, or null when it is not one the option takes.
   */
  static carriedValue(name, value) {
    if (name === "chrome") {
      return typeof value === "string" && value !== "" ? value : null;
    }
    if (!Number.isInteger(value)) {
      return null;
    }
    // --retry-delay takes 0; the others take only a positive number.
    const lowest = name === "retryDelayMs" ? 0 : 1;
    return value >= lowest ? value : null;
  }

  /**
   * Read one row's state from batch_state.json.
   *
   * :param saved: The row's entry in the state's rows.
   * :return: page, lastTry, errorRetried, downRechecked, recheckUsed and requests, as
   *   stateFor() gives them.
   */
  static readRowState(saved) {
    return {
      page: BatchRun.PAGE_STATES.includes(saved.page) ? saved.page : "done",
      lastTry: saved.lastTry === true,
      errorRetried: saved.errorRetried === true,
      downRechecked: saved.downRechecked === true,
      recheckUsed: saved.recheckUsed === true,
      requests: BatchRun.largestRequests([saved.requests]),
    };
  }

  /**
   * Set the rows --rerun names to pending and clear their page results. Each row keeps its
   * DOWN re-check, so a site DOWN at both judging checks gets no third one.
   *
   * :param rows: "all" (every row in the page pass, plus every ERROR row), or the row
   *   numbers.
   * :raises Error: When a row number is not a row with a site.
   */
  async applyRerun(rows) {
    const chosen = [];
    for (const entry of this.entries) {
      if (entry.state === null) {
        continue;
      }
      const all = entry.cells[8] !== "NOT RUN" || entry.cells[3] === "ERROR";
      if (rows === "all" ? all : rows.includes(entry.item.row)) {
        chosen.push(entry);
      }
    }
    if (rows !== "all") {
      for (const row of rows) {
        if (!BatchRun.hasRow(chosen, row)) {
          throw new Error(`Row ${row} is not a row with a site in ${this.csvPath}.`);
        }
      }
    }
    for (const entry of chosen) {
      // A rerun is a new page check with a new count of runner-key requests. A page it
      // finds down FAILs at once when the row already had its DOWN re-check, and the
      // message must not call that a second check.
      entry.state = BatchRun.stateFor({
        errorRetried: false,
        downRechecked: entry.state.downRechecked,
        recheckUsed: entry.state.downRechecked,
        requests: null,
      }, "pending");
      await this.removeEndings(entry.item, BatchRun.PAGE_ENDINGS.concat(BatchRun.PREV_ENDINGS));
    }
  }

  /**
   * Say whether some rows include one row number.
   *
   * :param entries: Rows.
   * :param row: The row number.
   * :return: True when one of them has it.
   */
  static hasRow(entries, row) {
    for (const entry of entries) {
      if (entry.item.row === row) {
        return true;
      }
    }
    return false;
  }

  /**
   * Replay a pending row's file check from its saved files, or check it from the network
   * when it has none, such as a row whose file check stopped with an error. Saved files
   * that can't be read make the row ERROR for this run, since a new request would not give
   * the result the judging run saw; deleting the file lets --rerun check it from the
   * network.
   *
   * :param entry: The row's record.
   */
  async replayOne(entry) {
    const stem = this.stem(entry.item);
    let saved = null;
    try {
      saved = await SavedFetch.forRow(stem);
    } catch (error) {
      if (error === null || typeof error !== "object" || error.code !== "ENOENT") {
        const problem = BatchRun.unreadable(`${stem}.files.json`, error);
        entry.report = null;
        entry.facts = null;
        entry.state = BatchRun.stateFor(entry.state, "error");
        // The end steps' ERROR retry would read the site again, so the row counts as
        // retried.
        entry.state.errorRetried = true;
        entry.cells = BatchRun.errorRow(entry.item, new Error(problem));
        this.print(BatchRun.rowNote(this.options.rerun ? "rerun" : "resume", entry.item, `ERROR, since ${problem}. It is not read from the network in its place; delete that file, then run --rerun ${entry.item.row} to do that.`));
        return;
      }
      saved = null;
    }
    await this.checkFiles(entry, saved);
  }

  /**
   * Make a row from results.csv as long as the header, so every cell can be read, with
   * each cell as it was before CsvTable guarded it against running as a formula.
   *
   * :param cells: The cells as read.
   * :return: The cells, with "" added for any missing at the end.
   */
  static fullRow(cells) {
    const row = [];
    for (const cell of cells) {
      row.push(CsvTable.plain(cell));
    }
    while (row.length < BatchRun.HEADER.length) {
      row.push("");
    }
    return row;
  }

  /**
   * Split a cell of URLs separated by spaces.
   *
   * :param cell: The cell.
   * :return: The URLs.
   */
  static splitUrls(cell) {
    const urls = [];
    for (const part of String(cell).split(" ")) {
      if (part) {
        urls.push(part);
      }
    }
    return urls;
  }

  /**
   * Return the path of batch_state.json, next to results.csv.
   *
   * :return: The path.
   */
  statePath() {
    return path.join(path.dirname(this.csvPath), BatchRun.STATE_FILE);
  }

  /**
   * Write results.csv and batch_state.json, after any write still going. A write that
   * failed rejects only its own caller, so the next one still writes.
   *
   * :raises Error: When a file cannot be written.
   */
  async persist() {
    this.saving = this.saving.catch(BatchRun.ignore).then(this.writeRun.bind(this));
    await this.saving;
  }

  /**
   * Do nothing with an error that its own caller already got.
   *
   * :param error: The error.
   */
  static ignore(error) {
  }

  /**
   * Write results.csv and batch_state.json as they are now.
   */
  async writeRun() {
    await BatchRun.writeTable(this.csvPath, this.rows());
    await BatchRun.writeAtomic(this.statePath(), `${Report.json(this.stateJson())}\n`);
  }

  /**
   * Build batch_state.json: the run's options and each row's state.
   *
   * :return: version, options and rows (by row number).
   */
  stateJson() {
    const options = {};
    for (const name of BatchRun.STATE_OPTIONS) {
      const value = this.options[name];
      options[name] = value === undefined ? null : value;
    }
    options.scriptedOnly = this.options.scriptedOnly === true;
    options.filesOnly = this.options.filesOnly === true;
    // A resumed run keeps these unless its command gives them again, so it goes on the
    // way it started, on the same Chrome.
    for (const name of Object.keys(BatchRun.CARRIED_OPTIONS)) {
      options[name] = BatchRun.carriedValue(name, this.options[name]);
    }
    const rows = {};
    for (const entry of this.entries) {
      if (entry.state === null) {
        continue;
      }
      const row = {
        page: entry.state.page,
        lastTry: entry.state.lastTry,
        errorRetried: entry.state.errorRetried,
        downRechecked: entry.state.downRechecked,
      };
      // These two are written only when set, as most rows never need them.
      if (entry.state.recheckUsed === true) {
        row.recheckUsed = true;
      }
      if (BatchRun.isObject(entry.state.requests)) {
        row.requests = BatchRun.largestRequests([entry.state.requests]);
      }
      // results.csv masks a key in a URL, so a resumed run needs the URL as given.
      if (Report.shown(entry.item.url) !== entry.item.url) {
        row.url = entry.item.url;
      }
      rows[String(entry.item.row)] = row;
    }
    return {
      version: BatchRun.STATE_VERSION,
      options: options,
      rows: rows,
    };
  }

  /**
   * Return every row of results.csv.
   *
   * :return: The rows, in input order.
   */
  rows() {
    const rows = [];
    for (const entry of this.entries) {
      rows.push(entry.cells);
    }
    return rows;
  }

  /**
   * Write results.csv: the header, then one row per input row. Each cell is shown as
   * Report.shown() shows text, so a key in a URL's query is masked and a control character
   * in a label is an escape.
   *
   * :param output: The path of results.csv.
   * :param rows: The rows, in input order.
   */
  static async writeTable(output, rows) {
    const table = [BatchRun.HEADER];
    for (const row of rows) {
      const cells = [];
      for (const value of row) {
        cells.push(value === null || value === undefined ? "" : Report.shown(value));
      }
      table.push(cells);
    }
    await BatchRun.writeAtomic(output, CsvTable.format(table));
  }

  /**
   * Write a file whole: to a temporary file next to it, then renamed over it, so a run
   * stopped during the write leaves the old file or the new one, never half of one.
   *
   * :param file: The path.
   * :param text: The text.
   */
  static async writeAtomic(file, text) {
    const temporary = `${file}.tmp`;
    await writeFile(temporary, text, "utf8");
    await rename(temporary, file);
  }

  /**
   * Search every file the run wrote for the runner's keys, and delete and name each one
   * that holds one; the batch then exits 2. Other files in the folder, such as a judge's
   * own notes, are never read.
   */
  async lastScan() {
    if (this.keys === null) {
      return;
    }
    const files = [];
    for (const file of this.writtenFiles()) {
      if (await BatchRun.isFile(file)) {
        files.push(file);
      }
    }
    for (const file of await KeyVault.scanFiles(files, this.keys)) {
      this.print(await BatchRun.removeKeyFile(file));
      this.exitCode = 2;
    }
  }

  /**
   * On a signal, search every file the run wrote for the runner's keys and delete each one
   * that holds one. It works synchronously, while the process ends.
   */
  signalScan() {
    if (this.keys === null) {
      return;
    }
    const files = [];
    for (const file of this.writtenFiles()) {
      if (BatchRun.isFileSync(file)) {
        files.push(file);
      }
    }
    for (const file of KeyVault.scanFilesSync(files, this.keys)) {
      this.print(Report.shown(`A real key was found in ${file}, so it was deleted.`));
    }
  }

  /**
   * List the files the run writes: results.csv and batch_state.json with their temporary
   * files, and each row's reports, evidence and screenshot, with the files an ERROR retry
   * sets aside. Until the run knows its folder holds its own results, such as when
   * results.csv could not be read, it lists none.
   *
   * :return: The paths, whether or not each is there now.
   */
  writtenFiles() {
    if (!this.ownsFolder || this.csvPath === null) {
      return [];
    }
    const files = [
      this.csvPath,
      `${this.csvPath}.tmp`,
      this.statePath(),
      `${this.statePath()}.tmp`,
    ];
    const endings = BatchRun.REPORT_ENDINGS.concat(BatchRun.PAGE_ENDINGS, BatchRun.PREV_ENDINGS);
    for (const entry of this.entries) {
      if (!entry.item.url) {
        continue;
      }
      const stem = this.stem(entry.item);
      for (const ending of endings) {
        files.push(`${stem}${ending}`);
      }
    }
    return files;
  }

  /**
   * Say whether a path is a regular file, not following links, so the scan never reads a
   * folder's contents or a link's target.
   *
   * :param file: The path.
   * :return: True for a regular file.
   */
  static async isFile(file) {
    try {
      return (await lstat(file)).isFile();
    } catch (error) {
      return false;
    }
  }

  /**
   * Say whether a path is a regular file, synchronously, not following links.
   *
   * :param file: The path.
   * :return: True for a regular file.
   */
  static isFileSync(file) {
    try {
      return lstatSync(file).isFile();
    } catch (error) {
      return false;
    }
  }

  /**
   * Delete a file that holds a real key.
   *
   * :param file: The file.
   * :return: The line that names it.
   */
  static async removeKeyFile(file) {
    try {
      await rm(file, {
        force: true,
      });
    } catch (error) {
      return Report.shown(`A real key was found in ${file}, and it could not be deleted (${SiteCheck.errorText(error)}). Delete it now.`);
    }
    return Report.shown(`A real key was found in ${file}, so it was deleted.`);
  }

  /**
   * Print the last lines: the count of each result, what to run next, if anything, then
   * why the run stopped, if it did.
   */
  printEnd() {
    this.print("");
    this.print(`${BatchRun.countsText(this.counts())}. Results: ${this.csvPath}`);
    for (const line of this.afterLines) {
      this.print(line);
    }
    if (this.stopLines !== null) {
      for (const line of this.stopLines) {
        this.print(line);
      }
      this.exitCode = 2;
    }
  }

  /**
   * Count the rows of each result.
   *
   * :return: The count of each result in RESULTS, by name.
   */
  counts() {
    return BatchRun.count(this.rows());
  }

  /**
   * Count the rows of each result. A row whose page check is still to come, or whose last
   * try is due, counts by its page_result, PENDING or INCOMPLETE, since its result column
   * holds only the file result so far.
   *
   * :param rows: The rows for results.csv.
   * :return: The count of each result in RESULTS, by name, 0 for a result no row has.
   */
  static count(rows) {
    const counts = {};
    for (const result of BatchRun.RESULTS) {
      counts[result] = 0;
    }
    for (const row of rows) {
      const page = row[8];
      const name = page === "PENDING" || page === "INCOMPLETE" ? page : row[3];
      if (Object.hasOwn(counts, name)) {
        counts[name] += 1;
      }
    }
    return counts;
  }

  /**
   * Say how many rows have each result, for the last line.
   *
   * :param counts: The counts from count().
   * :return: Text such as "PASS 3, REVIEW 0, INCOMPLETE 0, PENDING 0, FAIL 1, DOWN 0,
   *   ERROR 0, NO URL 1".
   */
  static countsText(counts) {
    const parts = [];
    for (const result of BatchRun.RESULTS) {
      parts.push(`${result} ${counts[result]}`);
    }
    return parts.join(", ");
  }

  /**
   * Build a row of results.csv from a report and its page result.
   *
   * :param item: The row's item.
   * :param report: The row's Report.
   * :param result: The PageResult added to it, or null while the page check is pending.
   * :param lastTryDue: True while the row's last try is still to come.
   * :return: The row's cells, in HEADER's order.
   */
  static rowOf(item, report, result, lastTryDue) {
    // A page check that stopped with an error settles nothing, so the row is ERROR.
    const failed = result !== null && result.ran === true && BatchRun.isObject(result.error);
    return [
      item.row,
      item.label,
      item.url,
      failed ? "ERROR" : report.result(),
      report.checksWith("fail").join(" "),
      report.checksWith("review").join(" "),
      failed ? `The page check stopped with an error: ${SiteCheck.errorText(result.error)}.` : report.firstProblem(),
      item.others.join(" "),
      BatchRun.pageText(report, result, lastTryDue),
      BatchRun.realText(result),
      BatchRun.settledText(report),
    ];
  }

  /**
   * Give a row's page_result cell.
   *
   * :param report: The row's Report, with the page result added.
   * :param result: The PageResult, or null while the page check is pending.
   * :param lastTryDue: True while the row's last try is still to come.
   * :return: PASS, FAIL, DOWN, INCOMPLETE, ERROR, NOT RUN or PENDING.
   */
  static pageText(report, result, lastTryDue) {
    if (result === null) {
      return "PENDING";
    }
    if (result.ran !== true) {
      return "NOT RUN";
    }
    if (BatchRun.isObject(result.error)) {
      return "ERROR";
    }
    if (report.pageDown()) {
      return "DOWN";
    }
    for (const id of Report.pageChecks()) {
      if (report.statusOf(id) === "fail") {
        return "FAIL";
      }
    }
    const verdict = BatchRun.isObject(result.verdict) ? result.verdict : null;
    if (lastTryDue || (verdict !== null && BatchRun.isObject(verdict.incomplete))) {
      return "INCOMPLETE";
    }
    return "PASS";
  }

  /**
   * Give a row's real_request cell.
   *
   * :param result: The PageResult, or null.
   * :return: "made: <status> (<fault>)", "not made: <reason>", "not needed" when page.runs
   *   failed, or "" when the page check did not run.
   */
  static realText(result) {
    if (result === null || result.ran !== true) {
      return "";
    }
    const evidence = BatchRun.isObject(result.evidence) ? result.evidence : null;
    const real = evidence !== null && BatchRun.isObject(evidence.real) ? evidence.real : null;
    if (real !== null && real.made === true) {
      return `made: ${Number.isInteger(real.status) ? real.status : "no answer"} (${real.fault})`;
    }
    if (BatchRun.isObject(result.error)) {
      return "not made: the page check stopped with an error";
    }
    const runs = BatchRun.isObject(result.verdict) ? result.verdict.runs : null;
    if (runs === "fail") {
      return "not needed";
    }
    if (runs === "down") {
      return "not made: the page was down";
    }
    if (evidence !== null && BatchRun.isObject(evidence.run) && evidence.run.scriptedOnly === true) {
      return "not made: --scripted-only";
    }
    if (real !== null && typeof real.skipped === "string") {
      return `not made: ${real.skipped}`;
    }
    if (real !== null && typeof real.fault === "string") {
      return `not made: ${real.fault}`;
    }
    return "not made: no real visit";
  }

  /**
   * Give a row's settled_reviews cell: each file check REVIEW the page check settled.
   *
   * :param report: The row's Report.
   * :return: Such as "manifest.router:PASS network.grounded:FAIL", in report order.
   */
  static settledText(report) {
    const settled = [];
    for (const check of Criteria.CHECKS) {
      for (const finding of report.findingsOf(check.id)) {
        if (typeof finding.settledBy === "string") {
          settled.push(`${check.id}:${Report.LABELS[finding.status]}`);
          break;
        }
      }
    }
    return settled.join(" ");
  }

  /**
   * Build the row of an input row with no site URL.
   *
   * :param item: The item from items().
   * :return: The row for results.csv.
   */
  static noUrlRow(item) {
    return [
      item.row,
      item.label,
      "",
      "NO URL",
      "",
      "",
      "No site URL in this row.",
      item.others.join(" "),
      "NOT RUN",
      "",
      "",
    ];
  }

  /**
   * Build the results row of a site whose file check stopped with an error.
   *
   * :param item: The item from items().
   * :param error: What the check or the save threw.
   * :return: The row for results.csv, with the result ERROR.
   */
  static errorRow(item, error) {
    // SiteCheck.errorText drops the closing period, and the sentence adds its own.
    return [
      item.row,
      item.label,
      item.url,
      "ERROR",
      "",
      "",
      `The check stopped with an error: ${SiteCheck.errorText(error)}.`,
      item.others.join(" "),
      "NOT RUN",
      "",
      "",
    ];
  }

  /**
   * Build the printed line of a checked row.
   *
   * :param prefix: Such as "[3/190]" or "[page 3/190]".
   * :param entry: The row's record.
   * :return: The line, with any key masked.
   */
  static rowLine(prefix, entry) {
    // A URL can carry a key in its query, and a label any character, so the line goes
    // through Report.shown().
    const item = entry.item;
    return Report.shown(`${prefix} ${String(entry.cells[3]).padEnd(7)} row ${item.row} ${item.label ? `${item.label} ` : ""}${item.url}`);
  }

  /**
   * Turn a row that is still DOWN after its second check into a FAIL.
   *
   * :param entry: The row's record.
   * :param fromPage: True when the DOWN came from a page check that just ran, false when it
   *   came from the file check.
   */
  settleIfDown(entry, fromPage) {
    if (entry.state !== null && entry.state.downRechecked && entry.cells[3] === "DOWN") {
      entry.cells = this.settleDown(entry.cells, fromPage && entry.state.recheckUsed === true);
      entry.state.page = "done";
    }
  }

  /**
   * Turn a row that is still DOWN at the second check into a FAIL that starts with the
   * reason, since the site had its second chance. The saved reports keep what that check
   * found: a FAIL that says the check couldn't finish.
   *
   * :param row: A row from the second check.
   * :param rerun: True when a page check that --rerun ran found the page down after the
   *   row's DOWN re-check was used, which was not a second check.
   * :return: The row, or a FAIL copy of it when it is still DOWN.
   */
  settleDown(row, rerun) {
    if (row[3] !== "DOWN") {
      return row;
    }
    const settled = row.slice();
    settled[3] = "FAIL";
    settled[6] = `${rerun ? BatchRun.RECHECK_USED : BatchRun.stillDownText(this.retryDelay())} ${row[6]}`;
    return settled;
  }

  /**
   * Say that a site was still down at the second check, and how long after the first.
   *
   * :param delayMs: The wait between the two checks, in milliseconds.
   * :return: The sentence.
   */
  static stillDownText(delayMs) {
    if (delayMs <= 0) {
      return "The site was still down at a second check.";
    }
    const minutes = delayMs / 60000;
    if (Number.isInteger(minutes)) {
      return `The site was still down at a second check ${minutes} minute${minutes === 1 ? "" : "s"} later.`;
    }
    const seconds = delayMs / 1000;
    return `The site was still down at a second check ${seconds} second${seconds === 1 ? "" : "s"} later.`;
  }

  /**
   * Return how long to wait before checking DOWN sites again.
   *
   * :return: The retryDelayMs option, or RETRY_DELAY_MS when it is not set.
   */
  retryDelay() {
    const delayMs = this.options.retryDelayMs;
    return delayMs === null || delayMs === undefined ? BatchRun.RETRY_DELAY_MS : delayMs;
  }

  /**
   * Say how many DOWN sites are checked again, and when.
   *
   * :param count: How many sites are DOWN.
   * :param delayMs: The wait before the second check, in milliseconds.
   * :return: The line to print.
   */
  static retryLine(count, delayMs) {
    const sites = `${count} DOWN site${count === 1 ? "" : "s"}`;
    const seconds = delayMs / 1000;
    const when = delayMs > 0 ? `in ${seconds} second${seconds === 1 ? "" : "s"}` : "now";
    return `Checking ${sites} again ${when}, because hosts that sleep when idle can take minutes to wake.`;
  }

  /**
   * Wait before the second check of the DOWN sites.
   *
   * :param delayMs: How long to wait, in milliseconds.
   */
  async pause(delayMs) {
    await timers.setTimeout(delayMs);
  }

  /**
   * Run work on a list of rows, a few at a time, in order. No new row starts once the run
   * has stopped or a row's work threw, and the rows already running finish first, so
   * nothing is written after the last scan.
   *
   * :param list: The rows.
   * :param limit: How many at once.
   * :param work: A function (entry, index, total) that returns a promise.
   * :raises Error: The first error a row's work threw, once every worker has stopped.
   */
  async pool(list, limit, work) {
    const cursor = {
      next: 0,
      failure: null,
    };
    const workers = [];
    const count = Math.max(1, Math.min(limit, list.length));
    for (let index = 0; index < count; index += 1) {
      workers.push(this.drain(list, cursor, work));
    }
    await Promise.allSettled(workers);
    if (cursor.failure !== null) {
      throw cursor.failure.error;
    }
  }

  /**
   * Take rows one at a time until none are left, the run stopped or a row's work threw.
   * The first error is kept for pool() to throw.
   *
   * :param list: The rows.
   * :param cursor: { next, failure }: the next row to take and the first error, as
   *   { error }, or null, shared by the workers.
   * :param work: A function (entry, index, total) that returns a promise.
   */
  async drain(list, cursor, work) {
    while (cursor.next < list.length && this.stopLines === null && cursor.failure === null) {
      const index = cursor.next;
      cursor.next += 1;
      try {
        await work(list[index], index, list.length);
      } catch (error) {
        if (cursor.failure === null) {
          cursor.failure = {
            error: error,
          };
        }
        return;
      }
    }
  }

  /**
   * Say how many file checks run at once.
   *
   * :return: --concurrency, or CONCURRENCY.
   */
  fileConcurrency() {
    return this.options.concurrency || BatchRun.CONCURRENCY;
  }

  /**
   * Say how many page checks run at once.
   *
   * :return: PAGE_CONCURRENCY, or --concurrency when it is lower.
   */
  pageConcurrency() {
    return Math.min(BatchRun.PAGE_CONCURRENCY, this.options.concurrency || BatchRun.PAGE_CONCURRENCY);
  }

  /**
   * Give the first sentence of a message, without its period.
   *
   * :param text: The message.
   * :return: Such as "Chrome 110 is too old".
   */
  static firstSentence(text) {
    const end = text.indexOf(". ");
    return (end === -1 ? text : text.slice(0, end)).replace(/\.+$/, "");
  }

  /**
   * Say whether a value is an object, not null.
   *
   * :param value: Any value.
   * :return: True for an object.
   */
  static isObject(value) {
    return value !== null && typeof value === "object";
  }

  /**
   * Read the sites to check from the input text.
   *
   * :param text: The input file's text.
   * :return: Items with row (the input line or CSV row number), label, url ("" when the
   *   row has no site URL) and others (the other URLs in the cells read).
   * :raises Error: When a named column is not in the CSV header.
   */
  items(text) {
    if (this.options.column) {
      return this.csvItems(text);
    }
    const items = [];
    const lines = String(text).replace(/^﻿/, "").split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim();
      if (!line || line.startsWith("#")) {
        continue;
      }
      const parts = line.split(/\s+/);
      if (!/^https?:\/\//i.test(parts[0])) {
        // A CSV export read as a plain list would put names and emails in the results, so
        // the batch stops before it writes anything. The line itself is never shown.
        throw new Error(`Line ${index + 1} of the list doesn't start with an http or https URL. A plain list has one URL and an optional label per line. For a CSV export, give the column of site URLs with --column.`);
      }
      items.push({
        row: index + 1,
        label: parts.slice(1).join(" "),
        url: parts[0],
        others: [],
      });
    }
    return items;
  }

  /**
   * Read the sites from a CSV file with a header row. The fallback column is read only
   * when the main column has no site URL.
   *
   * :param text: The CSV text.
   * :return: Items as items() returns them. The row number counts the header as row 1.
   * :raises Error: When a named column is not in the header.
   */
  csvItems(text) {
    const rows = CsvTable.parse(text);
    if (!rows.length) {
      return [];
    }
    const header = rows[0];
    const urlColumn = BatchRun.columnIndex(header, this.options.column);
    const fallbackColumn = this.options.fallbackColumn ? BatchRun.columnIndex(header, this.options.fallbackColumn) : -1;
    const labelColumn = this.options.labelColumn ? BatchRun.columnIndex(header, this.options.labelColumn) : -1;
    const items = [];
    for (let index = 1; index < rows.length; index += 1) {
      const row = rows[index];
      let urls = BatchRun.cellUrls(row[urlColumn] || "");
      if (BatchRun.firstSiteUrl(urls) === "" && fallbackColumn >= 0) {
        urls = urls.concat(BatchRun.cellUrls(row[fallbackColumn] || ""));
      }
      const url = BatchRun.firstSiteUrl(urls);
      items.push({
        row: index + 1,
        label: labelColumn >= 0 ? (row[labelColumn] || "").trim() : "",
        url: url,
        others: BatchRun.otherUrls(urls, url),
      });
    }
    return items;
  }

  /**
   * Find a column by its header text, ignoring case and surrounding spaces.
   *
   * :param header: The header row.
   * :param name: The column's name.
   * :return: The column's index.
   * :raises Error: When no column has that name.
   */
  static columnIndex(header, name) {
    const wanted = name.trim().toLowerCase();
    for (let index = 0; index < header.length; index += 1) {
      if (header[index].trim().toLowerCase() === wanted) {
        return index;
      }
    }
    throw new Error(`No column named "${name}". The columns are: ${header.join(", ")}`);
  }

  /**
   * Find every URL in a cell, sites or not.
   *
   * :param cell: The cell's text, which may hold several URLs.
   * :return: The URLs, in the order they appear. Text that does not parse as a URL is left out.
   */
  static cellUrls(cell) {
    const urls = [];
    for (const match of String(cell).matchAll(BatchRun.URL_PATTERN)) {
      // Sentences often end a link with punctuation that is not part of it.
      const url = match[0].replace(/[).,]+$/, "");
      if (URL.canParse(url)) {
        urls.push(url);
      }
    }
    return urls;
  }

  /**
   * Say whether a URL may be a site, rather than code, a video, a write-up or a hosting
   * platform's own address.
   *
   * :param url: A URL from cellUrls().
   * :return: True when its host is on neither skip list.
   */
  static isSiteUrl(url) {
    const host = new URL(url).hostname.toLowerCase();
    return !BatchRun.SKIP_HOSTS.includes(host) && !BatchRun.PLATFORM_HOSTS.includes(host);
  }

  /**
   * Return the first URL that may be a site.
   *
   * :param urls: URLs from cellUrls().
   * :return: The URL, or "" when none may be a site.
   */
  static firstSiteUrl(urls) {
    for (const url of urls) {
      if (BatchRun.isSiteUrl(url)) {
        return url;
      }
    }
    return "";
  }

  /**
   * List the URLs besides the one checked, each once, so judges see what the row held.
   *
   * :param urls: Every URL in the cells read, in order.
   * :param url: The URL checked, or "".
   * :return: The other URLs, skipped ones included, in the order they appear.
   */
  static otherUrls(urls, url) {
    const others = [];
    for (const each of urls) {
      if (each !== url && !others.includes(each)) {
        others.push(each);
      }
    }
    return others;
  }

  /**
   * Return the path of a row's saved files, without the ending.
   *
   * :param item: The item from items().
   * :return: A path such as <out>/sites/row-0002.
   */
  stem(item) {
    return path.join(this.options.out, "sites", `row-${String(item.row).padStart(4, "0")}`);
  }

  /**
   * Save one site's text report and JSON report, and the snapshot of the files it read.
   * The snapshot keeps each file's text exactly, with control characters written as JSON
   * escapes.
   *
   * :param item: The item from items().
   * :param report: The site's Report.
   * :param files: True to write the snapshot too; false for a report made from a replay of
   *   it, so the snapshot stays the one the judging run read.
   */
  async save(item, report, files = true) {
    const stem = this.stem(item);
    await writeFile(`${stem}.txt`, `${report.lines().join("\n")}\n`, "utf8");
    const json = report.toJson();
    json.row = item.row;
    json.label = Report.shown(item.label);
    await writeFile(`${stem}.json`, `${JSON.stringify(json, null, 2)}\n`, "utf8");
    if (!files) {
      return;
    }
    const saved = [];
    for (const file of report.files) {
      saved.push({
        url: file.url,
        requested: file.requested,
        redirects: BatchRun.savedRedirects(file),
        status: file.status,
        error: file.error,
        content_type: file.headers === null ? null : file.headers.get("content-type"),
        access_control_allow_origin: file.headers === null ? null : file.headers.get("access-control-allow-origin"),
        // A replay gives Vercel's error text back only when the snapshot keeps it.
        x_vercel_error: file.headers === null ? null : file.headers.get("x-vercel-error"),
        second_client: file.secondClient === true,
        text: file.text,
      });
    }
    await writeFile(`${stem}.files.json`, `${Report.json(saved)}\n`, "utf8");
  }

  /**
   * Save a page result's evidence when the page check did not save it itself. pageOne()
   * clears the row's old evidence before a page check, so a file that is there now is the
   * one this page check saved, or the first attempt's that an ERROR retry put back.
   *
   * :param item: The row's item.
   * :param result: The PageResult.
   */
  async saveEvidence(item, result) {
    const file = `${this.stem(item)}.page.json`;
    if (!BatchRun.isObject(result.evidence) || existsSync(file)) {
      return;
    }
    await writeFile(file, `${Report.json(result.evidence)}\n`, "utf8");
  }

  /**
   * Copy a file's redirect hops for the snapshot of the files read. Each hop keeps its
   * Access-Control-Allow-Origin header, since a browser checks it on every redirect.
   *
   * :param file: A file from PublicFetch.get().
   * :return: The hops in order, each with url, status and access_control_allow_origin
   *   (null when the redirect sent none). URLs are kept as they were read.
   */
  static savedRedirects(file) {
    const hops = Report.redirectsOf(file);
    for (let index = 0; index < hops.length; index += 1) {
      const allowOrigin = file.redirects[index].allowOrigin;
      hops[index].access_control_allow_origin = allowOrigin === undefined ? null : allowOrigin;
    }
    return hops;
  }

  /**
   * Remove all of a row's saved files, such as those of an earlier pass.
   *
   * :param item: The item from items().
   */
  async removeSaved(item) {
    await this.removeEndings(item, BatchRun.REPORT_ENDINGS);
    await this.removeEndings(item, BatchRun.PAGE_ENDINGS);
    await this.removeEndings(item, BatchRun.PREV_ENDINGS);
  }

  /**
   * Rename some of a row's saved files, each to the ending in the same place in the other
   * list. A file that is not there, or cannot be renamed, is left as it is.
   *
   * :param item: The item from items().
   * :param from: The endings to rename, such as PAGE_ENDINGS.
   * :param to: Their new endings, such as PREV_ENDINGS.
   */
  async moveEndings(item, from, to) {
    const stem = this.stem(item);
    for (let index = 0; index < from.length; index += 1) {
      try {
        await rename(`${stem}${from[index]}`, `${stem}${to[index]}`);
      } catch (error) {
        // Such as a file that is not there. The row still says what it found.
        continue;
      }
    }
  }

  /**
   * Remove some of a row's saved files. A file that is not there, or cannot be removed, is
   * left as it is.
   *
   * :param item: The item from items().
   * :param endings: The endings to remove, such as ".txt".
   */
  async removeEndings(item, endings) {
    const stem = this.stem(item);
    for (const ending of endings) {
      try {
        await rm(`${stem}${ending}`, {
          force: true,
        });
      } catch (error) {
        // Such as a folder in the file's place. The row still says what it found.
        continue;
      }
    }
  }
}
