// Parses a network file the way the reference runtime reads it, without letting a bad file stop the check.

import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseHocon } from "../skills/agentify-website/runtime/hocon.js";

/**
 * Parses a network file as JSON, or else as HOCON with the reference runtime's parser.
 *
 * The runtime's HOCON parser takes minutes on a file with many repeated keys, since it
 * merges them one at a time. So HOCON is parsed in a child process with a time limit,
 * and a memory limit in case a file needs too much. A file that reaches either limit
 * fails only its own site, and the check and the rest of a batch go on.
 *
 * Started with CHILD_FLAG, this module is that child process: it parses the text it is
 * sent and sends the result back.
 */
export class NetworkParser {
  /**
   * How long the HOCON parser may take on one file, in milliseconds.
   */
  static TIME_LIMIT_MS = 10000;

  /**
   * How much memory the HOCON parser may use, in megabytes. A 5 MB network file, the
   * largest the check reads, needs about half of it.
   */
  static MEMORY_LIMIT_MB = 256;

  /**
   * How long the child process may take to start and load the parser, in milliseconds.
   * Missing it is the check's own problem, never the site's.
   */
  static START_LIMIT_MS = 30000;

  /**
   * The argument that starts this module as the parser's child process.
   */
  static CHILD_FLAG = "--parse-hocon";

  /**
   * This module's file, which the child process runs.
   */
  static MODULE_PATH = fileURLToPath(import.meta.url);

  /**
   * The words Node prints when a process runs out of memory.
   */
  static OUT_OF_MEMORY = /heap out of memory/i;

  /**
   * How many characters of the child's error output to keep.
   */
  static ERROR_KEEP = 16384;

  /**
   * Parse a network file's text, as JSON first and then as HOCON.
   *
   * :param text: The file's text.
   * :param timeLimitMs: How long the HOCON parser may take, in milliseconds.
   * :param memoryLimitMb: How much memory the HOCON parser may use, in megabytes.
   * :return: status and value. status is "object" when the text is a JSON or HOCON object,
   *   which is the value; "invalid" when it is neither; "time" or "memory" when the HOCON
   *   parser reached that limit. value is null unless status is "object".
   * :raises Error: When the parser's child process cannot start or ends without an answer.
   */
  static async parse(text, timeLimitMs, memoryLimitMb = NetworkParser.MEMORY_LIMIT_MB) {
    const json = NetworkParser.jsonObject(text);
    if (json !== null) {
      return NetworkParser.result("object", json);
    }
    const outcome = await new Promise(NetworkParser.startChild.bind(null, String(text), timeLimitMs, memoryLimitMb));
    if (outcome.error !== null) {
      throw outcome.error;
    }
    return outcome.result;
  }

  /**
   * Parse text as a JSON object.
   *
   * :param text: The text.
   * :return: The object, or null when the text is not a JSON object.
   */
  static jsonObject(text) {
    let value = null;
    try {
      value = JSON.parse(text);
    } catch (error) {
      return null;
    }
    return NetworkParser.isObject(value) ? value : null;
  }

  /**
   * Say whether a value is an object that is not a list.
   *
   * :param value: Any value.
   * :return: True for an object such as a parsed network.
   */
  static isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Make a parse result.
   *
   * :param status: "object", "invalid", "time" or "memory".
   * :param value: The parsed object, or null.
   * :return: The result, as parse() returns it.
   */
  static result(status, value) {
    return {
      status: status,
      value: value,
    };
  }

  /**
   * Start the child process that parses the text as HOCON. The promise settles once,
   * when the child answers, ends or runs out of time.
   *
   * :param text: The text to parse.
   * :param timeLimitMs: How long the parse may take, in milliseconds.
   * :param memoryLimitMb: How much memory the parse may use, in megabytes.
   * :param resolve: The promise's resolve function, given result and error.
   */
  static startChild(text, timeLimitMs, memoryLimitMb, resolve) {
    // Only the memory limit is passed, so flags such as --test do not reach the child.
    const child = fork(NetworkParser.MODULE_PATH, [NetworkParser.CHILD_FLAG], {
      execArgv: [
        `--max-old-space-size=${memoryLimitMb}`,
      ],
      serialization: "advanced",
      stdio: [
        "ignore",
        "ignore",
        "pipe",
        "ipc",
      ],
    });
    const state = {
      child: child,
      resolve: resolve,
      settled: false,
      errorText: "",
      text: text,
      timeLimitMs: timeLimitMs,
      ready: false,
      timer: null,
    };
    // The parse's own time limit starts only once the child says it is ready, so a slow
    // start on a busy machine never counts against the site's file.
    state.timer = setTimeout(NetworkParser.noStart.bind(null, state), NetworkParser.START_LIMIT_MS);
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", NetworkParser.keepErrorText.bind(null, state));
    child.on("message", NetworkParser.answered.bind(null, state));
    child.on("error", NetworkParser.failed.bind(null, state));
    child.on("close", NetworkParser.closed.bind(null, state));
  }

  /**
   * Send the text once the child is ready, and start the parse's time limit.
   *
   * :param state: The parse's state, from startChild().
   */
  static begin(state) {
    // A child that says it is ready after its start limit already settled the parse gets
    // nothing, so no timer outlives the parse.
    if (state.settled) {
      return;
    }
    state.ready = true;
    clearTimeout(state.timer);
    state.timer = setTimeout(NetworkParser.outOfTime.bind(null, state), state.timeLimitMs);
    state.child.send(state.text, NetworkParser.sent.bind(null, state));
  }

  /**
   * Settle the parse with an error when the child never said it was ready.
   *
   * :param state: The parse's state, from startChild().
   */
  static noStart(state) {
    NetworkParser.finish(state, null, new Error(`The HOCON parser's process did not start within ${NetworkParser.START_LIMIT_MS / 1000} seconds`));
  }

  /**
   * Keep the start of the child's error output, which says when it ran out of memory.
   *
   * :param state: The parse's state, from startChild().
   * :param chunk: A part of the output.
   */
  static keepErrorText(state, chunk) {
    if (state.errorText.length < NetworkParser.ERROR_KEEP) {
      state.errorText += chunk;
    }
  }

  /**
   * Settle the parse with the child's answer.
   *
   * :param state: The parse's state, from startChild().
   * :param message: First ready true, once the child has loaded the parser; then ok and
   *   value when the parser returned, or ok false when it threw.
   */
  static answered(state, message) {
    if (!state.ready) {
      // The first message only says the child has loaded the parser.
      if (message !== null && typeof message === "object" && message.ready === true) {
        NetworkParser.begin(state);
      }
      return;
    }
    if (message !== null && typeof message === "object" && message.ok === true && NetworkParser.isObject(message.value)) {
      NetworkParser.finish(state, NetworkParser.result("object", message.value), null);
      return;
    }
    NetworkParser.finish(state, NetworkParser.result("invalid", null), null);
  }

  /**
   * Stop the child when the parse runs out of time.
   *
   * :param state: The parse's state, from startChild().
   */
  static outOfTime(state) {
    NetworkParser.finish(state, NetworkParser.result("time", null), null);
  }

  /**
   * Settle the parse when the text could not be sent to the child.
   *
   * :param state: The parse's state, from startChild().
   * :param error: The error, or null when the text was sent.
   */
  static sent(state, error) {
    if (error) {
      NetworkParser.finish(state, null, error);
    }
  }

  /**
   * Settle the parse when the child could not start.
   *
   * :param state: The parse's state, from startChild().
   * :param error: The error.
   */
  static failed(state, error) {
    NetworkParser.finish(state, null, error);
  }

  /**
   * Settle the parse when the child ended without an answer: it ran out of memory, or it
   * failed in another way.
   *
   * :param state: The parse's state, from startChild().
   * :param code: The child's exit code, or null.
   * :param signal: The signal that ended it, or null.
   */
  static closed(state, code, signal) {
    if (NetworkParser.OUT_OF_MEMORY.test(state.errorText)) {
      NetworkParser.finish(state, NetworkParser.result("memory", null), null);
      return;
    }
    const how = signal === null ? `code ${code}` : signal;
    NetworkParser.finish(state, null, new Error(`The HOCON parser's process ended (${how}) without an answer`));
  }

  /**
   * Settle the parse once, stop its timer and end the child if it still runs.
   *
   * :param state: The parse's state, from startChild().
   * :param result: The result, or null when the parse failed.
   * :param error: The error when result is null, or null.
   */
  static finish(state, result, error) {
    if (state.settled) {
      return;
    }
    state.settled = true;
    clearTimeout(state.timer);
    if (state.child.exitCode === null && state.child.signalCode === null) {
      state.child.kill("SIGKILL");
    }
    state.resolve({
      result: result,
      error: error,
    });
  }

  /**
   * Start the child's work when this module runs as the parser's child process: it has
   * CHILD_FLAG and a channel to its parent.
   */
  static start() {
    if (process.argv[2] !== NetworkParser.CHILD_FLAG || typeof process.send !== "function") {
      return;
    }
    process.once("message", NetworkParser.reply);
    // The parser module is loaded by now, so the parent can start the parse's clock.
    process.send({
      ready: true,
    });
  }

  /**
   * Parse the text the parent sent, send back what the parser gave, and disconnect.
   *
   * :param text: The text to parse.
   */
  static reply(text) {
    process.send(NetworkParser.parseText(text), NetworkParser.leave);
  }

  /**
   * Parse text with the reference runtime's HOCON parser.
   *
   * :param text: The text.
   * :return: ok true and value when the parser returned, or ok false and error when it threw.
   */
  static parseText(text) {
    try {
      return {
        ok: true,
        value: parseHocon(String(text)),
      };
    } catch (error) {
      return {
        ok: false,
        error: String(error && error.message),
      };
    }
  }

  /**
   * Close the channel to the parent, so the child process ends.
   */
  static leave() {
    process.disconnect();
  }
}

NetworkParser.start();
