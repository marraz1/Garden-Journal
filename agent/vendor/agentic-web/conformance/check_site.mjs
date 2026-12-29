// Check that an agent site's published files and page meet the Stage 1 conformance criteria.
//
// Usage:
//   node conformance/check_site.mjs <site, page or network URL> [--origin <origin>] [--timeout <ms>] [--json]
//       [--files-only] [--scripted-only] [--local-site] [--show-browser] [--chrome <path>]
//   node conformance/check_site.mjs --batch <file> --out <folder> [--column <name>]
//       [--fallback-column <name>] [--label-column <name>] [--concurrency <n>]
//       [--timeout <ms>] [--retry-delay <ms>] [--origin <origin>]
//       [--files-only] [--scripted-only] [--chrome <path>]
//   node conformance/check_site.mjs --resume <results.csv> [--timeout <ms>] [--chrome <path>]
//       [--concurrency <n>] [--retry-delay <ms>]
//   node conformance/check_site.mjs --rerun <rows> <results.csv> [--timeout <ms>] [--chrome <path>]
//       [--concurrency <n>] [--retry-delay <ms>]
//   node conformance/check_site.mjs --reevaluate <results.csv>
//   node conformance/check_site.mjs --finalize <results.csv>
//
// The file check reads only public files, the way a browser on another site reads them.
// The page check opens the site's page in headless Chrome and uses it as a visitor would.
// See conformance/README.md for what each check tests.

import { readdirSync, realpathSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AddressGuard } from "./address_guard.mjs";
import { BatchRun } from "./batch_run.mjs";
import { ChromeSession } from "./chrome_session.mjs";
import { KeyVault } from "./key_vault.mjs";
import { NodeHttpFetch } from "./node_http_fetch.mjs";
import { PageCheck } from "./page_check.mjs";
import { PublicFetch } from "./public_fetch.mjs";
import { RealExchange } from "./real_exchange.mjs";
import { Report } from "./report.mjs";
import { SiteCheck } from "./site_check.mjs";

// The page checks' name lookups, file writes and Node fetches share libuv's thread pool,
// 4 threads by default, so one page whose names never resolve could hold up the rest. The
// pool's size is read at its first use, so this comes before any I/O.
if (process.env.UV_THREADPOOL_SIZE === undefined) {
  process.env.UV_THREADPOOL_SIZE = "64";
}

/**
 * The command line: checks one site, or many with --batch, and resumes, reruns,
 * re-evaluates or finalizes a batch.
 *
 * Exit codes for one site: 0 for PASS, 1 for FAIL (a check that couldn't finish too), and 2 for
 * a bad argument, a check that stops with an error (the page check's ERROR included) or a
 * real key found in a file the run wrote. A batch exits 0 once it has written its results,
 * and 2 when it stops (no usable Chrome, or a key missing, refused or out of credit) or
 * finds a real key in a file it wrote. In a batch, a site whose check stops with an error
 * gets the result ERROR, and the other sites are still checked.
 */
export class CheckSiteCommand {
  /**
   * The largest --timeout, in milliseconds: 10 minutes for one response. All of one
   * site's requests then take at most 2.5 hours.
   */
  static MAX_TIMEOUT_MS = 600000;

  /**
   * The largest --retry-delay, in milliseconds: one hour, which is plenty for a host that
   * sleeps when idle to wake.
   */
  static MAX_RETRY_DELAY_MS = 3600000;

  /**
   * The folder under the system's temporary folder that holds a single site's screenshots.
   */
  static PAGE_FOLDER = "stage1-page-check";

  /**
   * The code of the error that carries a page check's ERROR up to main().
   */
  static PAGE_ERROR = "page-error";

  /**
   * The usage text, printed after a bad argument.
   */
  static USAGE = [
    "Usage:",
    "  node conformance/check_site.mjs <site, page or network URL> [--origin <origin>] [--timeout <ms>] [--json]",
    "      [--files-only] [--scripted-only] [--local-site] [--show-browser] [--chrome <path>]",
    "  node conformance/check_site.mjs --batch <file> --out <folder> [--column <name>]",
    "      [--fallback-column <name>] [--label-column <name>] [--concurrency <n>]",
    "      [--timeout <ms>] [--retry-delay <ms>] [--origin <origin>]",
    "      [--files-only] [--scripted-only] [--chrome <path>]",
    "  node conformance/check_site.mjs --resume <results.csv> [--timeout <ms>] [--chrome <path>]",
    "      [--concurrency <n>] [--retry-delay <ms>]",
    "  node conformance/check_site.mjs --rerun <rows> <results.csv> [--timeout <ms>] [--chrome <path>]",
    "      [--concurrency <n>] [--retry-delay <ms>]",
    "  node conformance/check_site.mjs --reevaluate <results.csv>",
    "  node conformance/check_site.mjs --finalize <results.csv>",
    "",
    "Options:",
    "  --origin <origin>         Check CORS for this calling site instead of any site.",
    `  --timeout <ms>            How long to wait for each response (default ${PublicFetch.TIMEOUT_MS}, at most ${CheckSiteCommand.MAX_TIMEOUT_MS}).`,
    "  --json                    Print the report as JSON. It works only for one site.",
    "  --files-only              Check only the published files and skip the page check. It isn't for judging.",
    "  --scripted-only           Use the page with the scripted model only, and skip the real model request even when a key is set. It isn't for judging.",
    "  --local-site              Check a site served on this computer (localhost, 127.0.0.1 or [::1]). It works only for one site.",
    "  --show-browser            Show Chrome's window during the page check. It works only for one site and isn't for judging.",
    "  --chrome <path>           The Chrome or Chromium to use, instead of the CHROME variable or the usual places.",
    "  --batch <file>            Check every site in a CSV export with --column, or in a text file with one URL per line.",
    "  --out <folder>            The folder for results.csv and each site's reports.",
    "  --column <name>           The CSV column that holds the site URL. Without it, the file is read as text.",
    "  --fallback-column <name>  The column to read when the site column has no site URL. It needs --column.",
    "  --label-column <name>     The CSV column that holds each row's label, such as the project title. It needs --column.",
    `  --concurrency <n>         How many sites to check at once (default ${BatchRun.CONCURRENCY}; at most ${BatchRun.PAGE_CONCURRENCY} page checks).`,
    `  --retry-delay <ms>        How long to wait before checking DOWN sites again (default ${BatchRun.RETRY_DELAY_MS}, 0 for no wait, at most ${CheckSiteCommand.MAX_RETRY_DELAY_MS}).`,
    "  --resume <results.csv>    Finish a stopped batch: the rows with no final page result, then the end steps, with the batch's own options. --timeout, --chrome, --concurrency and --retry-delay given here replace the batch's.",
    "  --rerun <rows> <results.csv>  Run the page check again for these rows, such as 2,5, or all (every row the page check ran on, and every ERROR row), into the same results.",
    "  --reevaluate <results.csv>  Turn each row's saved evidence into findings again, and rewrite the rows whose result changed.",
    "  --finalize <results.csv>  Settle the rows still in ERROR. Use it only when Stage 1 results are due.",
  ].join("\n");

  /**
   * Options that take no value, and the key each one sets to true.
   */
  static FLAG_OPTIONS = {
    "--json": "json",
    "--files-only": "filesOnly",
    "--scripted-only": "scriptedOnly",
    "--local-site": "localSite",
    "--show-browser": "showBrowser",
  };

  /**
   * Options that take a value, and the key each one sets.
   */
  static VALUE_OPTIONS = {
    "--origin": "origin",
    "--batch": "batch",
    "--out": "out",
    "--column": "column",
    "--fallback-column": "fallbackColumn",
    "--label-column": "labelColumn",
    "--concurrency": "concurrency",
    "--timeout": "timeoutMs",
    "--retry-delay": "retryDelayMs",
    "--chrome": "chrome",
    "--resume": "resume",
    "--reevaluate": "reevaluate",
    "--finalize": "finalize",
  };

  /**
   * Options that work only with --batch.
   */
  static BATCH_OPTIONS = [
    "--out",
    "--column",
    "--fallback-column",
    "--label-column",
  ];

  /**
   * Options that work with --batch and with a resumed or rerun batch.
   */
  static RUN_OPTIONS = [
    "--concurrency",
    "--retry-delay",
  ];

  /**
   * Options that name a CSV column. The batch reads its file as a CSV only when --column
   * is given, so the others need it.
   */
  static COLUMN_OPTIONS = [
    "--column",
    "--fallback-column",
    "--label-column",
  ];

  /**
   * The options a resumed or rerun batch takes. Each replaces the value batch_state.json
   * kept, and the batch keeps the others from batch_state.json too.
   */
  static RESUME_OPTIONS = [
    "--timeout",
    "--chrome",
    "--concurrency",
    "--retry-delay",
  ];

  /**
   * Options that change only the page check, so --files-only makes them do nothing.
   */
  static PAGE_OPTIONS = [
    "--scripted-only",
    "--local-site",
    "--show-browser",
    "--chrome",
  ];

  /**
   * Parse command-line arguments into an options object.
   *
   * :param argv: The arguments after the script name.
   * :return: The options object.
   * :raises Error: When an argument is missing, unknown or has a bad value.
   */
  static parseArgs(argv) {
    const options = {
      url: null,
      origin: null,
      json: false,
      batch: null,
      out: null,
      column: null,
      fallbackColumn: null,
      labelColumn: null,
      concurrency: null,
      // Left unset when not typed, so the check's default applies and a resumed batch
      // keeps the timeout it started with.
      timeoutMs: null,
      retryDelayMs: null,
      filesOnly: false,
      scriptedOnly: false,
      localSite: false,
      showBrowser: false,
      chrome: null,
      resume: null,
      rerun: null,
      rerunRows: null,
      reevaluate: null,
      finalize: null,
    };
    let index = 0;
    while (index < argv.length) {
      const arg = argv[index];
      if (Object.hasOwn(CheckSiteCommand.FLAG_OPTIONS, arg)) {
        options[CheckSiteCommand.FLAG_OPTIONS[arg]] = true;
      } else if (arg === "--rerun") {
        const rows = argv[index + 1];
        const table = argv[index + 2];
        if (rows === undefined || table === undefined) {
          throw new Error("--rerun needs row numbers and a results.csv, such as --rerun 2,5 results/results.csv.");
        }
        options.rerunRows = rows;
        options.rerun = table;
        index += 2;
      } else if (Object.hasOwn(CheckSiteCommand.VALUE_OPTIONS, arg)) {
        const value = argv[index + 1];
        if (value === undefined) {
          throw new Error(`${arg} needs a value.`);
        }
        options[CheckSiteCommand.VALUE_OPTIONS[arg]] = value;
        index += 1;
      } else if (arg.startsWith("--")) {
        throw new Error(`Unknown option: ${arg}`);
      } else if (options.url === null) {
        options.url = arg;
      } else {
        throw new Error(`Unexpected argument: ${arg}`);
      }
      index += 1;
    }
    CheckSiteCommand.checkOptions(options);
    return options;
  }

  /**
   * Check that the options fit together, and convert the numbers.
   *
   * :param options: The options from parseArgs, changed in place.
   * :raises Error: When they do not fit together.
   */
  static checkOptions(options) {
    CheckSiteCommand.checkModes(options);
    if (options.reevaluate !== null || options.finalize !== null) {
      CheckSiteCommand.checkAlone(options);
    }
    if (options.resume !== null || options.rerun !== null) {
      CheckSiteCommand.checkResume(options);
    }
    if (options.batch !== null && options.out === null) {
      throw new Error("--batch needs --out <folder> for the results.");
    }
    if (options.batch === null) {
      for (const name of CheckSiteCommand.BATCH_OPTIONS) {
        if (options[CheckSiteCommand.VALUE_OPTIONS[name]] !== null) {
          throw new Error(`${name} works only with --batch.`);
        }
      }
    }
    if (options.url !== null) {
      for (const name of CheckSiteCommand.RUN_OPTIONS) {
        if (options[CheckSiteCommand.VALUE_OPTIONS[name]] !== null) {
          throw new Error(`${name} works only with --batch, --resume or --rerun.`);
        }
      }
    }
    if (options.batch !== null && options.json) {
      // A batch saves each site's JSON report in --out and prints one line per site.
      throw new Error("--json works only for one site.");
    }
    CheckSiteCommand.checkColumns(options);
    CheckSiteCommand.checkPageOptions(options);
    if (options.origin !== null) {
      let origin = null;
      try {
        origin = new URL(options.origin);
      } catch (error) {
        origin = null;
      }
      if (origin === null || (origin.protocol !== "http:" && origin.protocol !== "https:")) {
        throw new Error(`--origin needs an origin such as https://caller.example, not "${options.origin}".`);
      }
      options.origin = origin.origin;
    }
    if (options.concurrency !== null) {
      options.concurrency = CheckSiteCommand.positiveInteger("--concurrency", options.concurrency);
    }
    if (typeof options.timeoutMs === "string") {
      const timeoutMs = CheckSiteCommand.positiveInteger("--timeout", options.timeoutMs);
      options.timeoutMs = CheckSiteCommand.atMost("--timeout", options.timeoutMs, timeoutMs, CheckSiteCommand.MAX_TIMEOUT_MS);
    }
    if (options.retryDelayMs !== null) {
      const retryDelayMs = CheckSiteCommand.wholeNumber("--retry-delay", options.retryDelayMs);
      options.retryDelayMs = CheckSiteCommand.atMost("--retry-delay", options.retryDelayMs, retryDelayMs, CheckSiteCommand.MAX_RETRY_DELAY_MS);
    }
    if (options.rerunRows !== null) {
      options.rerunRows = CheckSiteCommand.rowList(options.rerunRows);
    }
  }

  /**
   * Check that exactly one thing to do was given: a URL, --batch, --resume, --rerun,
   * --reevaluate or --finalize.
   *
   * :param options: The options from parseArgs.
   * :raises Error: When none or more than one was given.
   */
  static checkModes(options) {
    if (options.batch !== null && options.url !== null) {
      throw new Error("Give a URL or --batch, not both.");
    }
    const modes = CheckSiteCommand.modesOf(options);
    if (!modes.length) {
      throw new Error(CheckSiteCommand.USAGE);
    }
    if (modes.length > 1) {
      throw new Error(`Give one of a URL, --batch, --resume, --rerun, --reevaluate and --finalize, not ${SiteCheck.andList(modes)}.`);
    }
  }

  /**
   * List the things to do that the options give.
   *
   * :param options: The options from parseArgs.
   * :return: Words such as "a URL" and "--resume", in a fixed order.
   */
  static modesOf(options) {
    const modes = [];
    if (options.url !== null) {
      modes.push("a URL");
    }
    for (const name of ["--batch", "--resume", "--reevaluate", "--finalize"]) {
      if (options[CheckSiteCommand.VALUE_OPTIONS[name]] !== null) {
        modes.push(name);
      }
    }
    if (options.rerun !== null) {
      modes.push("--rerun");
    }
    return modes;
  }

  /**
   * List the options given besides the thing to do, by name.
   *
   * :param options: The options from parseArgs, before the numbers are converted.
   * :return: Names such as "--origin" and "--json", in a fixed order.
   */
  static givenOptions(options) {
    const given = [];
    for (const name of Object.keys(CheckSiteCommand.FLAG_OPTIONS)) {
      if (options[CheckSiteCommand.FLAG_OPTIONS[name]] === true) {
        given.push(name);
      }
    }
    for (const name of Object.keys(CheckSiteCommand.VALUE_OPTIONS)) {
      const key = CheckSiteCommand.VALUE_OPTIONS[name];
      if (["batch", "resume", "reevaluate", "finalize"].includes(key)) {
        continue;
      }
      if (options[key] !== null) {
        given.push(name);
      }
    }
    return given;
  }

  /**
   * Check that --reevaluate and --finalize come alone, since they use only the saved files.
   *
   * :param options: The options from parseArgs.
   * :raises Error: When another option was given.
   */
  static checkAlone(options) {
    const name = options.reevaluate !== null ? "--reevaluate" : "--finalize";
    const given = CheckSiteCommand.givenOptions(options);
    if (given.length) {
      throw new Error(`${name} works alone, not with ${given[0]}.`);
    }
  }

  /**
   * Check that --resume and --rerun get only the options a resumed batch may change.
   *
   * :param options: The options from parseArgs.
   * :raises Error: When another option was given.
   */
  static checkResume(options) {
    const name = options.resume !== null ? "--resume" : "--rerun";
    for (const given of CheckSiteCommand.givenOptions(options)) {
      if (!CheckSiteCommand.RESUME_OPTIONS.includes(given)) {
        throw new Error(`${name} takes only --timeout, --chrome, --concurrency and --retry-delay, not ${given}. The batch's other options come from its batch_state.json.`);
      }
    }
  }

  /**
   * Check the options that name a CSV column: each needs a name that is not blank, and the
   * others need --column, since without it the file is read as one URL per line.
   *
   * :param options: The options from parseArgs.
   * :raises Error: When a column name is blank, or a column option comes without --column.
   */
  static checkColumns(options) {
    for (const name of CheckSiteCommand.COLUMN_OPTIONS) {
      const value = options[CheckSiteCommand.VALUE_OPTIONS[name]];
      if (value === null) {
        continue;
      }
      if (value.trim() === "") {
        throw new Error(`${name} needs a column name.`);
      }
      if (options.column === null) {
        throw new Error(`${name} needs --column <name> too. Without --column, the file is read as one URL per line.`);
      }
    }
  }

  /**
   * Check the page check's options: --local-site and --show-browser are for one site, the
   * first only on this computer; --files-only makes the page options do nothing; and
   * --chrome must name a Chrome that is there.
   *
   * :param options: The options from parseArgs.
   * :raises Error: When an option does not fit.
   */
  static checkPageOptions(options) {
    if (options.localSite && (options.url === null || !SiteCheck.onLoopback(options.url))) {
      throw new Error("--local-site works only for one site on this computer (localhost, 127.0.0.1 or [::1]).");
    }
    if (options.showBrowser && options.url === null) {
      throw new Error("--show-browser works only for one site. It isn't for judging.");
    }
    if (options.filesOnly) {
      for (const name of CheckSiteCommand.PAGE_OPTIONS) {
        const key = Object.hasOwn(CheckSiteCommand.FLAG_OPTIONS, name) ? CheckSiteCommand.FLAG_OPTIONS[name] : CheckSiteCommand.VALUE_OPTIONS[name];
        if (options[key] !== null && options[key] !== false) {
          throw new Error(`${name} does nothing with --files-only, which skips the page check.`);
        }
      }
    }
    if (options.chrome !== null && ChromeSession.locate(options.chrome) === null) {
      // A --chrome that is snap's Chromium is refused with the reason.
      const note = ChromeSession.findChrome(options.chrome).note;
      throw new Error(note !== null ? note : `No Chrome at ${options.chrome}.`);
    }
  }

  /**
   * Read --rerun's rows: row numbers separated by commas, or "all".
   *
   * :param value: The value as typed, such as "2,5" or "all".
   * :return: "all", or the row numbers in the order given, each once.
   * :raises Error: When a part is not a positive whole number.
   */
  static rowList(value) {
    if (value.trim().toLowerCase() === "all") {
      return "all";
    }
    const rows = [];
    for (const part of value.split(",")) {
      const row = Number(part.trim());
      if (part.trim() === "" || !Number.isInteger(row) || row < 1) {
        throw new Error(`--rerun needs row numbers such as 2,5, or all, not "${value}".`);
      }
      if (!rows.includes(row)) {
        rows.push(row);
      }
    }
    return rows;
  }

  /**
   * Read a positive whole number from an option's value.
   *
   * :param name: The option's name, for the message.
   * :param value: The value as typed.
   * :return: The number.
   * :raises Error: When the value is not a positive whole number.
   */
  static positiveInteger(name, value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1) {
      throw new Error(`${name} needs a positive whole number, not "${value}".`);
    }
    return number;
  }

  /**
   * Read a whole number, 0 or more, from an option's value.
   *
   * :param name: The option's name, for the message.
   * :param value: The value as typed.
   * :return: The number.
   * :raises Error: When the value is not a whole number of 0 or more.
   */
  static wholeNumber(name, value) {
    const number = Number(value);
    // Number("") is 0, so a blank value needs its own test.
    if (value.trim() === "" || !Number.isInteger(number) || number < 0) {
      throw new Error(`${name} needs a whole number, 0 or more, not "${value}".`);
    }
    return number;
  }

  /**
   * Check that a number of milliseconds is not above an option's largest value.
   *
   * :param name: The option's name, for the message.
   * :param value: The value as typed.
   * :param number: The number read from the value.
   * :param max: The largest number the option takes.
   * :return: The number.
   * :raises Error: When the number is above max.
   */
  static atMost(name, value, number, max) {
    if (number > max) {
      throw new Error(`${name} can be at most ${max} (${max / 60000} minutes), not "${value}".`);
    }
    return number;
  }

  /**
   * Run the command.
   *
   * :param argv: The arguments after the script name.
   * :param fetchImpl: The fetch function to use for every request.
   * :param print: A function that prints one line.
   * :param secondFetch: A second fetch function that asks again after a 403, or null.
   * :param pageFactory: A function (facts, options) that returns a page check, or null for
   *   a new PageCheck.
   * :param notice: A function that prints one notice line, or null to use print. With
   *   --json, the page check's error line and the lines about deleted key files go here,
   *   so print gets only the JSON report.
   * :param guard: An AddressGuard that keeps the file check off the runner's computer and
   *   network, or null for none, as in tests whose fetch is a stand-in.
   * :return: The process exit code.
   */
  static async main(argv, fetchImpl, print, secondFetch = null, pageFactory = null, notice = null, guard = null) {
    let options = null;
    try {
      options = CheckSiteCommand.parseArgs(argv);
    } catch (error) {
      print(error.message);
      return 2;
    }
    const notices = options.json && typeof notice === "function" ? notice : print;
    if (guard !== null) {
      // A batch checks other people's sites, so it refuses this computer too; a check of
      // one site may reach this computer, so a team can check a site before publishing it.
      const single = options.batch === null && options.resume === null && options.rerun === null;
      fetchImpl = guard.wrap(fetchImpl, single);
      secondFetch = secondFetch === null ? null : guard.wrap(secondFetch, single);
    }
    try {
      if (options.batch !== null || options.resume !== null || options.rerun !== null) {
        const batch = new BatchRun(options, fetchImpl, print, secondFetch, pageFactory);
        await batch.run();
        return batch.exitCode;
      }
      if (options.reevaluate !== null) {
        const batch = new BatchRun(options, fetchImpl, print, secondFetch, pageFactory);
        await batch.reevaluate(options.reevaluate);
        return batch.exitCode;
      }
      if (options.finalize !== null) {
        const batch = new BatchRun(options, fetchImpl, print, secondFetch, pageFactory);
        await batch.finalize(options.finalize);
        return batch.exitCode;
      }
      const run = CheckSiteCommand.newRun(options, print, notices);
      await CheckSiteCommand.checkOne(run, fetchImpl, secondFetch, typeof pageFactory === "function" ? pageFactory : CheckSiteCommand.pageCheck);
      return run.code;
    } catch (error) {
      // An error can quote a site's text, so it is shown as a report shows text.
      if (error !== null && typeof error === "object" && error.code === CheckSiteCommand.PAGE_ERROR) {
        notices(Report.shown(`Page check stopped with an error: ${error.message}`));
      } else {
        print(Report.shown(`Check failed: ${error.message}`));
      }
      return 2;
    }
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
   * Start the record of one single-site run.
   *
   * :param options: The options from parseArgs.
   * :param print: A function that prints one line.
   * :param notice: A function that prints the lines about deleted key files, or null to
   *   use print.
   * :return: options, print, notice, report and result (null until known), keys (the
   *   KeyVault once the page check starts), folder (for screenshots), before (the names in
   *   that folder when the page check started, or null), ready (true once the report can
   *   be printed) and code (the exit code).
   */
  static newRun(options, print, notice = null) {
    return {
      options: options,
      print: print,
      notice: typeof notice === "function" ? notice : print,
      report: null,
      result: null,
      keys: null,
      folder: CheckSiteCommand.screenshotFolder(),
      before: null,
      ready: false,
      code: 2,
    };
  }

  /**
   * Return the folder for a single site's screenshots.
   *
   * :return: <the system's temporary folder>/stage1-page-check.
   */
  static screenshotFolder() {
    return path.join(os.tmpdir(), CheckSiteCommand.PAGE_FOLDER);
  }

  /**
   * Check one site: the file check, then the page check when it applies. Whatever happens,
   * the files the run wrote are searched for the runner's keys before the report is printed.
   *
   * :param run: The run's record, from newRun(); its code is set here.
   * :param fetchImpl: The fetch function.
   * :param secondFetch: A second fetch that asks again after a 403, or null.
   * :param pageFactory: The function that makes the page check.
   * :raises Error: When the check stops with an error. A page check's ERROR has the code
   *   PAGE_ERROR, so main() prints its own line for it after the report.
   */
  static async checkOne(run, fetchImpl, secondFetch, pageFactory) {
    try {
      const check = new SiteCheck(run.options.url, {
        fetch: fetchImpl,
        secondFetch: secondFetch,
        origin: run.options.origin,
        timeoutMs: run.options.timeoutMs,
        // A team may check its own site on this computer over http. A batch never does.
        localHttp: true,
      });
      run.report = await check.run();
      run.result = await CheckSiteCommand.pageResult(run, check, pageFactory, fetchImpl);
      run.report.addPage(run.result);
      run.ready = true;
      if (run.result.error !== null && typeof run.result.error === "object") {
        const stopped = new Error(String(run.result.error.message));
        stopped.code = CheckSiteCommand.PAGE_ERROR;
        throw stopped;
      }
    } finally {
      const found = await CheckSiteCommand.lastScan(run);
      if (run.ready) {
        CheckSiteCommand.printReport(run);
      }
      for (const line of found) {
        run.notice(line);
      }
      run.code = CheckSiteCommand.exitCode(run, found);
    }
  }

  /**
   * Run the page check when it applies, or say why it did not run.
   *
   * :param run: The run's record; keys and before are set when the page check starts.
   * :param check: The SiteCheck that made the report.
   * :param pageFactory: The function that makes the page check.
   * :param fetchImpl: The fetch for the key's short test request.
   * :return: The PageResult. A page check that throws gives a result with an error.
   */
  static async pageResult(run, check, pageFactory, fetchImpl) {
    const options = run.options;
    const result = run.report.result();
    if (options.filesOnly) {
      return PageCheck.notRun("files-only", null);
    }
    if (result !== "PASS" && result !== "REVIEW") {
      return PageCheck.notRun("layer1-result", null);
    }
    const facts = check.facts();
    if (facts === null) {
      return PageCheck.notRun(PageCheck.NO_NETWORK, PageCheck.NO_NETWORK_TEXT);
    }
    run.keys = new KeyVault(process.env);
    // A problem before the page check starts, such as a folder that can't be made, is a
    // page check error too, so the file check's report is still printed.
    try {
      const keyStop = await CheckSiteCommand.keyStop(run, facts.router, fetchImpl);
      if (keyStop !== null) {
        return keyStop;
      }
      await mkdir(run.folder, {
        recursive: true,
      });
      run.before = CheckSiteCommand.namesIn(run.folder);
      // Ctrl+C still gets the last scan of what the page check wrote so far.
      ChromeSession.installCleanup(CheckSiteCommand.signalScan.bind(null, run));
      const page = pageFactory(facts, {
        chrome: options.chrome,
        localSite: options.localSite,
        showBrowser: options.showBrowser,
        scriptedOnly: options.scriptedOnly,
        keys: run.keys,
        batch: false,
        evidenceFile: null,
        screenshotDir: run.folder,
        print: options.json ? null : run.print,
      });
      return await page.run();
    } catch (error) {
      return BatchRun.pageError(error);
    }
  }

  /**
   * Check the runner's key before a single site's page check starts. A key that is set
   * but broken stops the run in seconds, not after minutes of scripted visits. A key that
   * is not set only skips the real request, since the key is optional, and a key whose
   * test met provider trouble, such as a 429, is kept. Lines say which case it is.
   *
   * :param run: The run's record, with keys set.
   * :param router: The file check's RouterFacts.
   * :param fetchImpl: The fetch for the key's short test request.
   * :return: A PageResult that did not run (NO_KEY), or null when the page check can start.
   */
  static async keyStop(run, router, fetchImpl) {
    if (run.options.scriptedOnly) {
      return null;
    }
    const need = run.keys.neededKey(router);
    if (need.need === "none") {
      return null;
    }
    let lines = CheckSiteCommand.unsetLines(null);
    if (need.need === "one") {
      const rows = await RealExchange.preflight(run.keys, [need.provider], fetchImpl, true);
      let busy = null;
      for (const row of rows) {
        if (row.required && !row.ok && row.problem !== RealExchange.NOT_SET) {
          // Provider trouble says nothing about the key, so the check goes on with it.
          if (row.busy) {
            busy = row;
            continue;
          }
          return PageCheck.notRun(PageCheck.NO_KEY, CheckSiteCommand.keyProblemText(row));
        }
      }
      const entry = run.keys.provider(need.provider);
      if (busy !== null) {
        lines = CheckSiteCommand.busyLines(entry, busy);
      } else {
        lines = run.keys.has(need.provider) ? CheckSiteCommand.keyLines(entry) : CheckSiteCommand.unsetLines(entry);
      }
    }
    if (!run.options.json) {
      for (const line of lines) {
        run.print(line);
      }
    }
    return null;
  }

  /**
   * Say that the key the page check would use is not set, so the real request is
   * skipped while everything else runs.
   *
   * :param entry: The provider's ProviderEntry, or null when no router is named and no key
   *   in the fake-key order is set.
   * :return: The lines.
   */
  static unsetLines(entry) {
    // With no router named, the check uses only the providers in KeyVault.FAKE_ORDER, so a
    // key for another provider, such as Otari EU, doesn't count.
    const first = entry === null
      ? "Key: the site names no router, and none of the keys the check tries for it is set, such as CONFORMANCE_OTARI_API_KEY, so the check skips the real model request."
      : `Key: ${entry.variable} is not set, so the check skips the real model request to ${entry.name}.`;
    return [
      first,
      "Key: everything else runs, and the result can still PASS, but it won't confirm that a real model accepts the page's requests.",
    ];
  }

  /**
   * Say that a key works and what it is used for, since the scripted turns don't use it.
   *
   * :param entry: The key's ProviderEntry.
   * :return: The lines.
   */
  static keyLines(entry) {
    return [
      `Key: ${entry.variable} works (${entry.name} answered a short test request).`,
      `Key: it goes on one request only, the page's real request to ${entry.name} after the scripted turns, to check that a real model accepts it. The page never gets it.`,
    ];
  }

  /**
   * Say that the key's test met provider trouble, so the check goes on with the key.
   *
   * :param entry: The key's ProviderEntry.
   * :param row: Its row from RealExchange.preflight(), with busy true.
   * :return: The lines.
   */
  static busyLines(entry, row) {
    return [
      `Key: ${entry.variable} couldn't be tested just now: ${row.problem}. That is ${entry.name} being busy, not the key, so the check goes on with it.`,
      `Key: it goes on one request only, the page's real request to ${entry.name} after the scripted turns, which tries again if ${entry.name} is still busy. The page never gets it.`,
    ];
  }

  /**
   * Say what is wrong with a key, for the result line.
   *
   * :param row: A row from RealExchange.preflight() whose ok is false.
   * :return: Words such as "CONFORMANCE_OTARI_API_KEY is not set".
   */
  static keyProblemText(row) {
    const name = row.variable === null ? row.provider : row.variable;
    const problem = String(row.problem);
    let verb = "";
    if (problem === RealExchange.NOT_SET || problem.startsWith("out of credit")) {
      verb = "is ";
    } else if (problem.startsWith("refused") || problem.startsWith("busy")) {
      verb = "was ";
    } else if (problem.startsWith("no answer")) {
      verb = "got ";
    }
    return `${name} ${verb}${problem}`;
  }

  /**
   * Print the report, as text or as JSON.
   *
   * :param run: The run's record, with its report.
   */
  static printReport(run) {
    if (run.options.json) {
      run.print(JSON.stringify(run.report.toJson(), null, 2));
      return;
    }
    for (const line of run.report.lines()) {
      run.print(line);
    }
  }

  /**
   * Work out the exit code of a single-site run.
   *
   * :param run: The run's record.
   * :param found: The lines about files that held a real key.
   * :return: 2 for a real key found, a page ERROR or a run that stopped before its report;
   *   0 for PASS; 1 for FAIL.
   */
  static exitCode(run, found) {
    if (found.length || !run.ready) {
      return 2;
    }
    if (run.result !== null && run.result.error !== null && typeof run.result.error === "object") {
      return 2;
    }
    return run.report.verdict() === "PASS" ? 0 : 1;
  }

  /**
   * Search the files the page check wrote for the runner's keys, and delete each one that
   * holds one: the new files in the screenshot folder, and every file its result names.
   *
   * :param run: The run's record.
   * :return: One line per file that held a key, saying it was deleted.
   */
  static async lastScan(run) {
    if (run.keys === null || run.before === null) {
      return [];
    }
    const written = await CheckSiteCommand.newFiles(run.folder, run.before);
    // A page check that threw names no files, so the folder's new files still cover it.
    const named = run.result !== null && Array.isArray(run.result.files) ? run.result.files : [];
    for (const file of named) {
      if (typeof file === "string" && file !== "" && !written.includes(file)) {
        written.push(file);
      }
    }
    const lines = [];
    for (const file of await KeyVault.scanFiles(written, run.keys)) {
      lines.push(await BatchRun.removeKeyFile(file));
    }
    return lines;
  }

  /**
   * On a signal, search the files the page check wrote so far for the runner's keys and
   * delete each one that holds one. It works synchronously, while the process ends.
   *
   * :param run: The run's record.
   */
  static signalScan(run) {
    if (run.keys === null || run.before === null) {
      return;
    }
    const written = [];
    for (const name of CheckSiteCommand.namesIn(run.folder)) {
      if (!run.before.has(name)) {
        written.push(path.join(run.folder, name));
      }
    }
    for (const file of KeyVault.scanFilesSync(written, run.keys)) {
      run.notice(Report.shown(`A real key was found in ${file}, so it was deleted.`));
    }
  }

  /**
   * List the names in a folder.
   *
   * :param folder: The folder.
   * :return: A Set of the names, empty when the folder is not there.
   */
  static namesIn(folder) {
    try {
      return new Set(readdirSync(folder));
    } catch (error) {
      return new Set();
    }
  }

  /**
   * List the files in a folder that were not there before.
   *
   * :param folder: The folder.
   * :param before: The names it held before, as a Set.
   * :return: The full paths of the new names.
   */
  static async newFiles(folder, before) {
    let names = [];
    try {
      names = await readdir(folder);
    } catch (error) {
      return [];
    }
    const files = [];
    for (const name of names) {
      if (!before.has(name)) {
        files.push(path.join(folder, name));
      }
    }
    return files;
  }

  /**
   * Say whether node started this file as its script, rather than a test importing it.
   *
   * :param moduleUrl: This module's import.meta.url.
   * :return: True when this file is the script node was started with.
   */
  static isScript(moduleUrl) {
    if (!process.argv[1]) {
      return false;
    }
    // Compare real paths, so a folder reached through a link still runs.
    try {
      return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
    } catch (error) {
      return false;
    }
  }
}

// Run only when node starts this file, not when a test imports CheckSiteCommand.
if (CheckSiteCommand.isScript(import.meta.url)) {
  // Notices go to stderr, so --json leaves one JSON value on stdout.
  process.exitCode = await CheckSiteCommand.main(process.argv.slice(2), fetch, console.log, NodeHttpFetch.fetch, null, console.error, new AddressGuard());
}
