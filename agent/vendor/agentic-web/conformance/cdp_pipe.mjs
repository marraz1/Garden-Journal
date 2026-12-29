// DevTools over Chrome's --remote-debugging-pipe: commands go out on fd 3, replies and events come back on fd 4.

/**
 * Sends DevTools commands to Chrome over its pipe and passes every event to the handlers.
 *
 * Each message is JSON followed by one NUL byte. Commands to a page or frame carry its
 * session id, so one pipe drives every target. The pipe opens no TCP port, so no other
 * program can connect to the browser. A command that gets no answer fails after a time
 * limit, so a stuck page cannot stop the check.
 *
 * A failed command rejects with an Error whose code is "timeout", "closed" or "protocol"
 * and whose method is the command's method. A command on a session whose target goes away
 * fails at once with "protocol", since Chrome never answers it. A message larger than
 * MAX_MESSAGE_BYTES, or one that is not JSON, fails the pipe. Once the pipe ends or fails,
 * every waiting command and every later one fails with "closed".
 */
export class CdpPipe {
  /**
   * How long a command may wait for its answer, in milliseconds, unless it passes its own
   * limit. Commands that wait on the network pass their own.
   */
  static COMMAND_TIMEOUT_MS = 30000;

  /**
   * The error text of a command whose session went away before it was answered.
   */
  static TARGET_CLOSED = "target closed";

  /**
   * The largest message accepted, in bytes (64 MB). A longer run without a NUL fails the pipe.
   */
  static MAX_MESSAGE_BYTES = 67108864;

  /**
   * The longest delay a Node timer can wait, in milliseconds. A longer one would fire at once.
   */
  static MAX_TIMER_MS = 2147483647;

  /**
   * Wrap Chrome's two pipe ends and start reading.
   *
   * :param writable: The stream Chrome reads commands from (child.stdio[3]).
   * :param readable: The stream Chrome writes replies and events to (child.stdio[4]).
   */
  constructor(writable, readable) {
    this.writable = writable;
    this.readable = readable;
    this.nextId = 1;
    // Command id -> { resolve, reject, method, sessionId, timer }.
    this.pending = new Map();
    this.handlers = [];
    this.closeHandlers = [];
    // The bytes received since the last NUL, kept as pieces with their total length, so a
    // long message is joined once instead of on every chunk.
    this.pieces = [];
    this.length = 0;
    this.isClosed = false;
    this.reason = null;
    readable.on("data", this.receive.bind(this));
    readable.on("end", this.fail.bind(this, "ended"));
    readable.on("close", this.fail.bind(this, "ended"));
    readable.on("error", this.streamFailed.bind(this));
    writable.on("error", this.streamFailed.bind(this));
  }

  /**
   * Build the Error a failed command rejects with.
   *
   * :param code: "timeout", "closed" or "protocol".
   * :param method: The command's method.
   * :param detail: The limit in milliseconds for "timeout", the reason for "closed", or
   *   DevTools' error message for "protocol".
   * :return: The Error, with code and method set.
   */
  static failure(code, method, detail) {
    let text = `${method}: ${detail}`;
    if (code === "timeout") {
      text = `${method}: no answer from Chrome within ${detail} ms.`;
    } else if (code === "closed") {
      text = `${method}: the DevTools pipe closed (${detail}).`;
    }
    const error = new Error(text);
    error.code = code;
    error.method = method;
    return error;
  }

  /**
   * Work out the time limit a command runs with.
   *
   * :param timeoutMs: The limit the caller passed.
   * :param fallback: The limit to use when timeoutMs is not a number.
   * :return: The limit in milliseconds, from 0 up to MAX_TIMER_MS.
   */
  static commandLimit(timeoutMs, fallback = CdpPipe.COMMAND_TIMEOUT_MS) {
    if (typeof timeoutMs !== "number" || Number.isNaN(timeoutMs)) {
      return fallback;
    }
    return Math.min(Math.max(timeoutMs, 0), CdpPipe.MAX_TIMER_MS);
  }

  /**
   * Send one command.
   *
   * :param method: The DevTools method, such as "Runtime.evaluate".
   * :param params: The method's parameters.
   * :param sessionId: The target session, or undefined for the browser.
   * :param timeoutMs: How long to wait for the answer, in milliseconds. Page.navigate,
   *   Page.reload, IO.read and Fetch.takeResponseBodyAsStream pass their own, since they wait
   *   on the network; only a timeout of another command means the page stopped answering.
   * :return: A promise of the command's result.
   * :raises Error: Through the promise, with code "timeout" when no answer came in time,
   *   "closed" when the pipe closed or failed, or "protocol" when DevTools returned an error.
   */
  send(method, params = {}, sessionId = undefined, timeoutMs = CdpPipe.COMMAND_TIMEOUT_MS) {
    if (this.isClosed) {
      return Promise.reject(CdpPipe.failure("closed", method, this.reason));
    }
    const id = this.nextId;
    this.nextId += 1;
    const message = {
      id: id,
      method: method,
      params: params,
    };
    if (sessionId) {
      message.sessionId = sessionId;
    }
    let text = null;
    try {
      text = JSON.stringify(message);
    } catch (error) {
      return Promise.reject(error);
    }
    const result = new Promise(this.track.bind(this, id, method, sessionId || null, CdpPipe.commandLimit(timeoutMs)));
    // JSON text never holds a raw NUL, so the NUL always ends the message.
    this.writable.write(`${text}\u0000`);
    return result;
  }

  /**
   * Remember a command until its answer arrives or its time runs out.
   *
   * :param id: The command id.
   * :param method: The method, for errors.
   * :param sessionId: The command's session, or null for the browser.
   * :param limitMs: The time limit in milliseconds.
   * :param resolve: The promise's resolve function.
   * :param reject: The promise's reject function.
   */
  track(id, method, sessionId, limitMs, resolve, reject) {
    const timer = setTimeout(this.expire.bind(this, id, limitMs), limitMs);
    this.pending.set(id, {
      resolve: resolve,
      reject: reject,
      method: method,
      sessionId: sessionId,
      timer: timer,
    });
  }

  /**
   * Fail every command still waiting on a session, at once, with "protocol" and
   * TARGET_CLOSED. Chrome never answers a session that went away, so without this each
   * command would wait out its whole limit.
   *
   * :param sessionId: The session.
   */
  abandonSession(sessionId) {
    if (!sessionId) {
      return;
    }
    for (const [id, waiter] of Array.from(this.pending.entries())) {
      if (waiter.sessionId === sessionId) {
        this.pending.delete(id);
        clearTimeout(waiter.timer);
        waiter.reject(CdpPipe.failure("protocol", waiter.method, CdpPipe.TARGET_CLOSED));
      }
    }
  }

  /**
   * Fail a command that got no answer in time. A reply that comes later is dropped.
   *
   * :param id: The command id.
   * :param limitMs: The limit it had, for the message.
   */
  expire(id, limitMs) {
    const waiter = this.pending.get(id);
    if (waiter !== undefined) {
      this.pending.delete(id);
      waiter.reject(CdpPipe.failure("timeout", waiter.method, limitMs));
    }
  }

  /**
   * Read one chunk from Chrome: each NUL ends a message, which is parsed and dispatched, and
   * the bytes after the last NUL are kept for the next chunk.
   *
   * :param chunk: The bytes read, as a Buffer.
   */
  receive(chunk) {
    let rest = chunk;
    let end = rest.indexOf(0);
    while (end >= 0) {
      if (this.isClosed) {
        return;
      }
      const piece = rest.subarray(0, end);
      rest = rest.subarray(end + 1);
      const total = this.length + piece.length;
      if (total > CdpPipe.MAX_MESSAGE_BYTES) {
        this.fail("message too large");
        return;
      }
      this.pieces.push(piece);
      const text = Buffer.concat(this.pieces, total).toString("utf8");
      this.pieces = [];
      this.length = 0;
      const message = CdpPipe.parse(text);
      if (message === null) {
        this.fail("bad message");
        return;
      }
      this.dispatch(message);
      end = rest.indexOf(0);
    }
    if (this.isClosed || rest.length === 0) {
      return;
    }
    if (this.length + rest.length > CdpPipe.MAX_MESSAGE_BYTES) {
      this.fail("message too large");
      return;
    }
    this.pieces.push(rest);
    this.length += rest.length;
  }

  /**
   * Parse one message.
   *
   * :param text: The message text, without its NUL.
   * :return: The message object, or null when it is not a JSON object.
   */
  static parse(text) {
    let message = null;
    try {
      message = JSON.parse(text);
    } catch (error) {
      return null;
    }
    if (message === null || typeof message !== "object" || Array.isArray(message)) {
      return null;
    }
    return message;
  }

  /**
   * Route one message: a reply to its command, an event to every handler.
   *
   * :param message: The parsed message.
   */
  dispatch(message) {
    if (message.id !== undefined) {
      const waiter = this.pending.get(message.id);
      if (waiter === undefined) {
        // A reply to a command that already timed out.
        return;
      }
      this.pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) {
        waiter.reject(CdpPipe.failure("protocol", waiter.method, message.error.message));
      } else {
        waiter.resolve(message.result === undefined ? {} : message.result);
      }
      return;
    }
    if (typeof message.method !== "string") {
      return;
    }
    const event = {
      method: message.method,
      params: message.params === undefined ? {} : message.params,
      sessionId: message.sessionId,
    };
    // The detached session's commands end before the handlers run, and their callers see
    // it only after this round, so the handlers' own notes come first.
    if (event.method === "Target.detachedFromTarget" && event.params !== null && typeof event.params === "object") {
      this.abandonSession(event.params.sessionId);
    }
    // Copied first, so a handler that adds or removes handlers does not change this round.
    for (const handler of this.handlers.slice()) {
      handler(event);
    }
  }

  /**
   * Register an event handler. A handler must not throw: it runs inside the stream's data
   * callback.
   *
   * :param handler: A function that takes every event as { method, params, sessionId },
   *   with sessionId undefined for browser events.
   */
  onEvent(handler) {
    this.handlers.push(handler);
  }

  /**
   * Remove an event handler.
   *
   * :param handler: A handler passed to onEvent().
   */
  offEvent(handler) {
    const index = this.handlers.indexOf(handler);
    if (index >= 0) {
      this.handlers.splice(index, 1);
    }
  }

  /**
   * Register a handler for the end of the pipe. It is called once, with the reason:
   * "closed" after close(), "ended" when Chrome closed its end, "message too large",
   * "bad message", or "pipe error: <message>".
   *
   * :param handler: A function that takes the reason string.
   */
  onClose(handler) {
    this.closeHandlers.push(handler);
  }

  /**
   * Close the pipe: end the stream Chrome reads, which makes Chrome exit, and fail every
   * waiting command with "closed".
   */
  close() {
    this.fail("closed");
  }

  /**
   * Fail the pipe after a stream error.
   *
   * :param error: The stream's error.
   */
  streamFailed(error) {
    this.fail(`pipe error: ${error.message}`);
  }

  /**
   * End the pipe once: stop reading messages, end the stream Chrome reads, fail every
   * waiting command with "closed", then call the close handlers.
   *
   * :param reason: Why the pipe ended.
   */
  fail(reason) {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.reason = reason;
    this.pieces = [];
    this.length = 0;
    this.endWritable();
    const waiters = Array.from(this.pending.values());
    this.pending.clear();
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(CdpPipe.failure("closed", waiter.method, reason));
    }
    for (const handler of this.closeHandlers.slice()) {
      handler(reason);
    }
  }

  /**
   * End the stream Chrome reads, unless it already ended or broke.
   */
  endWritable() {
    if (this.writable.destroyed || this.writable.writableEnded) {
      return;
    }
    try {
      this.writable.end();
    } catch (error) {
      // A broken stream cannot be ended; Chrome sees it closed when it exits.
    }
  }

  /**
   * Say whether the pipe has closed or failed.
   *
   * :return: True once the pipe ended, failed or was closed.
   */
  get closed() {
    return this.isClosed;
  }
}
