// Fetches a site's public files the way a browser on another site asks for them.

import { AddressGuard } from "./address_guard.mjs";

/**
 * Reads public files with another site's Origin header and judges their CORS header.
 *
 * Node's fetch does not enforce CORS, so each request sends an Origin header and the
 * check reads Access-Control-Allow-Origin itself, on each redirect too, as a browser
 * does. It follows redirects, sends no cookies, and keeps every file it reads for the
 * report.
 *
 * It reads at most MAX_BYTES of each body, so a huge file cannot use up the memory of a
 * batch run. All requests for one site share a time limit, so one slow host cannot hold
 * a batch for hours. describe() says in a few words how each request ended, for reports.
 *
 * Some hosts' bot rules refuse Node's fetch with a 403 but serve browsers. When a second
 * client is given, a 403 is asked once more with it, and its answer is used unless it is
 * a 403 too or there is none.
 *
 * It requests only https. The one exception is http to a loopback host, when localHttp
 * allows it and the request has stayed on loopback. The runner's computer can reach private
 * services that answer plain http, such as a cloud's credentials address, and a site
 * could point the check at one. So any other URL, or a redirect to one, ends the request
 * without an answer. The command line also wraps the fetch in an AddressGuard, which
 * refuses https to the runner's computer or network; such a request ends with REFUSED.
 */
export class PublicFetch {
  /**
   * The most redirects to follow for one file.
   */
  static MAX_REDIRECTS = 5;

  /**
   * How long to wait for one response, in milliseconds.
   */
  static TIMEOUT_MS = 20000;

  /**
   * How many request timeouts all of one site's requests may take together.
   */
  static SITE_TIMEOUTS = 15;

  /**
   * The error a file gets when the host does not answer in time.
   */
  static TIMED_OUT = "timed out";

  /**
   * The error a file gets when the site's time limit ended its request.
   */
  static OUT_OF_TIME = "out of time";

  /**
   * The code of the error get() throws once the site's time limit has run out.
   */
  static OUT_OF_TIME_CODE = "ERR_SITE_TIME_LIMIT";

  /**
   * The error a file gets when the check did not request it, since it is not https.
   */
  static NOT_HTTPS = "not requested, since it is not https";

  /**
   * The error of a request the AddressGuard refused: its address is on the runner's own
   * computer or network.
   */
  static REFUSED = "not requested, since its address is on the runner's computer or network";

  /**
   * The most bytes to read from one body. The read stops there.
   */
  static MAX_BYTES = 5 * 1024 * 1024;

  /**
   * The error a file gets when its body is larger than MAX_BYTES.
   */
  static TOO_LARGE = `larger than ${PublicFetch.MAX_BYTES / (1024 * 1024)} MB`;

  /**
   * The title of the 404 page GitHub Pages sends when no site is published at the address.
   */
  static GITHUB_SITE_NOT_FOUND = /<title>\s*Site not found\s*(?:&middot;|·)\s*GitHub Pages\s*<\/title>/i;

  /**
   * The User-Agent sent with every request.
   */
  static USER_AGENT = "agentic-web-conformance-check";

  /**
   * Hosts where http may be allowed, for a site checked on its own computer.
   */
  static LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

  /**
   * The longest delay a Node timer can wait, in milliseconds. A longer delay makes the
   * timer fire at once, or throw.
   */
  static MAX_TIMER_MS = 2147483647;

  /**
   * Store the fetch to use and the Origin to send, and start the site's time limit.
   *
   * :param fetchImpl: The fetch function, such as the global fetch, or a stand-in in tests.
   * :param origin: The Origin header to send, such as https://caller.example.
   * :param timeoutMs: How long to wait for each response, in milliseconds.
   * :param secondFetch: A second fetch function that asks again after a 403, such as
   *   NodeHttpFetch.fetch, or null for none.
   * :param localHttp: True to allow http to a loopback host while a request stays on
   *   loopback, for a site checked on its own computer. When false, only https is asked.
   */
  constructor(fetchImpl, origin, timeoutMs, secondFetch = null, localHttp = false) {
    this.fetch = fetchImpl;
    this.secondFetch = secondFetch;
    this.origin = origin;
    this.timeoutMs = timeoutMs;
    this.localHttp = localHttp;
    // One time limit for all of the site's requests, which starts here.
    this.siteTimeMs = Math.min(timeoutMs * PublicFetch.SITE_TIMEOUTS, PublicFetch.MAX_TIMER_MS);
    this.siteSignal = AbortSignal.timeout(this.siteTimeMs);
    // Every file read, in order, for the report and for snapshots.
    this.files = [];
  }

  /**
   * Fetch one public file, following redirects, and keep it.
   *
   * :param url: The file's URL.
   * :return: The file: url (the final URL), requested, redirects (each hop's url, status
   *   and allowOrigin, its Access-Control-Allow-Origin header or null), status, headers,
   *   text, error, tooLarge and secondClient. status is null and error says why when no
   *   whole answer was read. tooLarge is true when the body was larger than MAX_BYTES.
   *   secondClient is true when the request used an answer from the second client.
   * :raises Error: When the site's time limit ran out before the file was read, with
   *   code OUT_OF_TIME_CODE. The file is kept, with the error OUT_OF_TIME. A replayed file
   *   saved with that error throws the same way, so a replay stops where the check did.
   */
  async get(url) {
    const file = this.keep(await this.read(url));
    // A live request gets OUT_OF_TIME only once the site's time limit ran out.
    if (file.status === null && (this.siteSignal.aborted || file.error === PublicFetch.OUT_OF_TIME)) {
      file.error = PublicFetch.OUT_OF_TIME;
      throw PublicFetch.outOfTimeError();
    }
    return file;
  }

  /**
   * Fetch one public file, following redirects, and say how the request ended.
   *
   * :param url: The file's URL.
   * :return: The file, as get() returns it.
   */
  async read(url) {
    const used = { second: false };
    const file = await this.follow(url, used);
    // Set here, once, so no way the request ends can lose it.
    file.secondClient = used.second;
    return file;
  }

  /**
   * Follow one request's redirects, and ask a 403 again with the second client.
   *
   * :param url: The file's URL.
   * :param used: An object whose second field this sets to true when the request uses an
   *   answer from the second client.
   * :return: The file, as get() returns it, before secondClient is set.
   */
  async follow(url, used) {
    let current = new URL(url).href;
    const redirects = [];
    // True while every address of this request so far is on a loopback host, so a host
    // elsewhere cannot send the check to http on this computer.
    let local = true;
    for (let hop = 0; hop <= PublicFetch.MAX_REDIRECTS; hop += 1) {
      if (this.siteSignal.aborted) {
        return PublicFetch.failed(current, url, redirects, PublicFetch.OUT_OF_TIME);
      }
      local = local && PublicFetch.isLoopback(new URL(current));
      // Checked before each hop, so a redirect cannot lead either client off https.
      if (!this.mayRequest(current, local)) {
        return PublicFetch.failed(current, url, redirects, PublicFetch.NOT_HTTPS);
      }
      let response = null;
      try {
        response = await this.fetch(current, this.requestInit());
      } catch (error) {
        return PublicFetch.failed(current, url, redirects, PublicFetch.reason(error));
      }
      if (response.status === 403 && this.secondFetch !== null) {
        // Read the refused answer first, so it is kept whole if the second client fails.
        const refused = await PublicFetch.answered(current, url, redirects, response);
        response = await this.askAgain(current);
        if (response === null && this.siteSignal.aborted) {
          // The site's time limit cut the second client off, so the file was not read in time.
          return PublicFetch.failed(current, url, redirects, PublicFetch.OUT_OF_TIME);
        }
        if (response === null) {
          return refused;
        }
        used.second = true;
      }
      const next = PublicFetch.redirectTarget(response, current);
      if (next === null) {
        return PublicFetch.answered(current, url, redirects, response);
      }
      // A browser checks the CORS header of each redirect, so it is kept with the hop.
      redirects.push({
        url: current,
        status: response.status,
        allowOrigin: response.headers.get("access-control-allow-origin"),
      });
      current = next;
    }
    return PublicFetch.failed(current, url, redirects, `more than ${PublicFetch.MAX_REDIRECTS} redirects`);
  }

  /**
   * Say whether the check may request a URL: https, or http to a loopback host when
   * localHttp allows it and the request has stayed on loopback.
   *
   * :param url: The URL, as a string.
   * :param local: True when every address of the request so far, this one included, is
   *   on a loopback host.
   * :return: True when the request may be sent.
   */
  mayRequest(url, local) {
    const protocol = new URL(url).protocol;
    if (protocol === "https:") {
      return true;
    }
    return protocol === "http:" && this.localHttp && local;
  }

  /**
   * Make the options for one request: the Origin and User-Agent headers, no redirect
   * following, and a signal for the request's own timeout and the site's time limit.
   *
   * :return: The fetch options.
   */
  requestInit() {
    return {
      headers: {
        "Origin": this.origin,
        "User-Agent": PublicFetch.USER_AGENT,
      },
      redirect: "manual",
      // The site's time limit ends a request too, so none outlives it.
      signal: AbortSignal.any([AbortSignal.timeout(Math.min(this.timeoutMs, PublicFetch.MAX_TIMER_MS)), this.siteSignal]),
    };
  }

  /**
   * Ask for a URL once more with the second client, after the first got a 403.
   *
   * :param current: The URL that answered 403.
   * :return: The second client's Response, or null when it got no answer or another 403.
   */
  async askAgain(current) {
    let response = null;
    try {
      response = await this.secondFetch(current, this.requestInit());
    } catch (error) {
      return null;
    }
    if (response.status === 403) {
      await PublicFetch.drop(response);
      return null;
    }
    return response;
  }

  /**
   * Make the error get() throws once the site's time limit has run out.
   *
   * :return: The error, with code OUT_OF_TIME_CODE.
   */
  static outOfTimeError() {
    const error = new Error("The check ran out of time for this site.");
    error.code = PublicFetch.OUT_OF_TIME_CODE;
    return error;
  }

  /**
   * Say whether an error is the one get() throws once the site's time limit has run out.
   *
   * :param error: Anything thrown.
   * :return: True for that error.
   */
  static isOutOfTime(error) {
    return error !== null && typeof error === "object" && error.code === PublicFetch.OUT_OF_TIME_CODE;
  }

  /**
   * Read the body of the last response of a request into a file.
   *
   * :param current: The URL that gave the response.
   * :param url: The URL first requested.
   * :param redirects: The redirect hops before the response.
   * :param response: The fetch Response.
   * :return: The file, as get() returns it.
   */
  static async answered(current, url, redirects, response) {
    let text = null;
    try {
      text = await PublicFetch.readText(response);
    } catch (error) {
      // The answer broke off, for example on a timeout while the body was still coming.
      return PublicFetch.failed(current, url, redirects, PublicFetch.reason(error));
    }
    if (text === null) {
      const file = PublicFetch.failed(current, url, redirects, PublicFetch.TOO_LARGE);
      file.tooLarge = true;
      return file;
    }
    return {
      url: current,
      requested: url,
      redirects: redirects,
      status: response.status,
      headers: response.headers,
      text: text,
      error: null,
      tooLarge: false,
      secondClient: false,
    };
  }

  /**
   * Make the file for a request that got no whole answer.
   *
   * :param current: The last URL requested.
   * :param url: The URL first requested.
   * :param redirects: The redirect hops before it.
   * :param error: Why there is no answer, such as "timed out".
   * :return: The file, with status null.
   */
  static failed(current, url, redirects, error) {
    return {
      url: current,
      requested: url,
      redirects: redirects,
      status: null,
      headers: null,
      text: "",
      error: error,
      tooLarge: false,
      secondClient: false,
    };
  }

  /**
   * Read a response's body as UTF-8 text, as response.text() does, but stop after MAX_BYTES.
   *
   * :param response: The fetch Response.
   * :return: The text, or null when the body is larger than MAX_BYTES.
   */
  static async readText(response) {
    if (response.body === null) {
      return "";
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    let part = await reader.read();
    while (!part.done) {
      size += part.value.byteLength;
      if (size > PublicFetch.MAX_BYTES) {
        await PublicFetch.stop(reader);
        return null;
      }
      text += decoder.decode(part.value, { stream: true });
      part = await reader.read();
    }
    return text + decoder.decode();
  }

  /**
   * Drop a response's body unread, so its connection is not held open.
   *
   * :param response: The fetch Response.
   */
  static async drop(response) {
    if (response.body === null) {
      return;
    }
    try {
      await response.body.cancel();
    } catch (error) {
      // The body is dropped either way, so a failed cancel changes nothing.
    }
  }

  /**
   * Stop reading a body, so the rest of it is not downloaded.
   *
   * :param reader: The body's reader.
   */
  static async stop(reader) {
    try {
      await reader.cancel();
    } catch (error) {
      // The body is dropped either way, so a failed cancel changes nothing.
    }
  }

  /**
   * Return where a redirect response points.
   *
   * :param response: The fetch Response.
   * :param current: The URL that gave the response.
   * :return: The next URL, or null when the response is not a redirect to follow.
   */
  static redirectTarget(response, current) {
    const location = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || !location) {
      return null;
    }
    // A Location that is not a URL cannot be followed, so the 3xx answer is the result.
    try {
      return new URL(location, current).href;
    } catch (error) {
      return null;
    }
  }

  /**
   * Remember a fetched file and return it.
   *
   * :param file: The file from read().
   * :return: The same file.
   */
  keep(file) {
    this.files.push(file);
    return file;
  }

  /**
   * Return the file already read from a URL, if there is one.
   *
   * :param url: The URL as it was requested.
   * :return: The file, or null when nothing was read from that URL.
   */
  alreadyRead(url) {
    const wanted = new URL(url).href;
    for (const file of this.files) {
      if (new URL(file.requested).href === wanted) {
        return file;
      }
    }
    return null;
  }

  /**
   * Say why a browser on the Origin's site could not read a file, if it could not. A
   * browser checks the CORS header of each redirect as well as the file's own.
   *
   * :param file: A file from get() with a status.
   * :return: null when every answer allows the Origin. Otherwise words (what is wrong,
   *   such as "sends no Access-Control-Allow-Origin header, ...") and hop (the redirect
   *   that breaks the read, or null when it is the file's own answer).
   */
  corsProblem(file) {
    // A page reads a file on its own origin without any CORS header. From the first
    // answer from another origin on, a browser checks every answer, that one included.
    let crossed = false;
    for (const hop of file.redirects) {
      crossed = crossed || new URL(hop.url).origin !== this.origin;
      const words = crossed ? this.allowProblem(hop.allowOrigin) : null;
      if (words !== null) {
        return {
          words: `is reached through a redirect from ${hop.url} (${hop.status}) that ${words}`,
          hop: hop,
        };
      }
    }
    crossed = crossed || new URL(file.url).origin !== this.origin;
    const words = crossed ? this.allowProblem(file.headers.get("access-control-allow-origin")) : null;
    if (words === null) {
      return null;
    }
    return {
      words: words,
      hop: null,
    };
  }

  /**
   * Say what is wrong with one answer's Access-Control-Allow-Origin header, if anything.
   *
   * :param allowed: The header's value, or null or undefined when it was not sent.
   * :return: The problem, or null when the header allows the Origin.
   */
  allowProblem(allowed) {
    if (allowed === null || allowed === undefined) {
      return "sends no Access-Control-Allow-Origin header, so a browser on another site cannot read it";
    }
    if (allowed.trim() === "*" || allowed.trim() === this.origin) {
      return null;
    }
    return `sends Access-Control-Allow-Origin "${allowed}", which leaves out ${this.origin}, so a browser on that site cannot read it`;
  }

  /**
   * Say whether a URL is on a loopback host, where http may be allowed for testing.
   *
   * :param url: A URL object.
   * :return: True for localhost, 127.0.0.1 and [::1].
   */
  static isLoopback(url) {
    return PublicFetch.LOOPBACK_HOSTS.includes(url.hostname);
  }

  /**
   * Turn a fetch error into a short reason.
   *
   * :param error: The error fetch threw.
   * :return: The reason, such as "ECONNREFUSED" or "timed out".
   */
  static reason(error) {
    if (error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return PublicFetch.TIMED_OUT;
    }
    // The fixed text, so the report never says which inner addresses a name resolves to.
    if (error && error.code === AddressGuard.CODE) {
      return PublicFetch.REFUSED;
    }
    if (error && error.cause && error.cause.code) {
      return error.cause.code;
    }
    return error && error.message ? error.message : String(error);
  }

  /**
   * Describe how a request ended, in a few words, with any redirects before it.
   *
   * :param file: A file from get().
   * :return: Text such as "404", "404, GitHub Pages: Site not found",
   *   "402, Vercel: DEPLOYMENT_DISABLED", "timed out", "larger than 5 MB" or
   *   "302 to https://site.example/login, then 200".
   */
  static describe(file) {
    const end = PublicFetch.endText(file);
    // A redirect loop is named by its error alone.
    if (!file.redirects.length || file.redirects.length > PublicFetch.MAX_REDIRECTS) {
      return end;
    }
    const statuses = [];
    for (const hop of file.redirects) {
      statuses.push(String(hop.status));
    }
    return `${statuses.join(", ")} to ${PublicFetch.shortUrl(file.url)}, then ${end}`;
  }

  /**
   * Describe the last answer of a request.
   *
   * :param file: A file from get().
   * :return: The status code, with the host's reason when it gives one, or the error.
   */
  static endText(file) {
    if (file.status === null) {
      return file.error;
    }
    // Vercel names its reason in a header, such as DEPLOYMENT_DISABLED for a 402.
    const reason = file.headers.get("x-vercel-error");
    if (reason) {
      return `${file.status}, Vercel: ${reason}`;
    }
    // GitHub Pages sends this page when no site is published at the address at all.
    if (file.status === 404 && PublicFetch.GITHUB_SITE_NOT_FOUND.test(file.text)) {
      return "404, GitHub Pages: Site not found";
    }
    return String(file.status);
  }

  /**
   * Return a URL without its query and "#" part, for messages.
   *
   * :param url: A URL.
   * :return: The origin and path, such as "https://accounts.google.com/v3/signin/identifier".
   */
  static shortUrl(url) {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  }
}
