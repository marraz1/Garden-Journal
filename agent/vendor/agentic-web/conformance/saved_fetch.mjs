// Answers the file check's requests from one row's saved files, so a row can be checked again offline.

import { readFile } from "node:fs/promises";
import { PublicFetch } from "./public_fetch.mjs";

/**
 * Replays the files a batch saved for one row (row-NNNN.files.json) as fetch answers, so
 * SiteCheck can check the row again with no network and get the same result.
 *
 * Each saved redirect hop answers its status, a Location header that names the next hop
 * or the final URL, and its Access-Control-Allow-Origin header. The final URL answers the
 * saved status, content type, Access-Control-Allow-Origin header and text. A request that
 * got no answer throws as Node's fetch throws, with the saved error as its code, and a
 * body that was over the size limit is sent over the limit again. A file the second
 * client answered gets a 403 from fetch() and its saved answer from secondFetch(). Any
 * other URL answers 404.
 *
 * A URL read more than once gets its saved answers in the order they were read, then the
 * last one again. A request the site's time limit cut off fails with that error again, and
 * PublicFetch then stops the replay there, as the check stopped.
 */
export class SavedFetch {
  /**
   * Statuses whose answer has no body, so a Response with a body cannot carry them.
   */
  static NO_BODY = [204, 205, 304];

  /**
   * Build the table of saved answers.
   *
   * :param files: The parsed row-NNNN.files.json: one entry per file read, each with url,
   *   requested, redirects (url, status and access_control_allow_origin per hop), status,
   *   error, content_type, access_control_allow_origin, second_client and text.
   */
  constructor(files) {
    this.files = Array.isArray(files) ? files : [];
    // From URL to its saved answers, in the order they were read.
    this.answers = new Map();
    // From URL to how many of its answers were given.
    this.used = new Map();
    // From URL to the answer the first client was just refused, for the second client.
    this.waiting = new Map();
    for (const file of this.files) {
      this.addFile(file);
    }
    // Bound, so PublicFetch can call them as plain fetch functions.
    this.fetch = this.fetch.bind(this);
    this.secondFetch = this.secondFetch.bind(this);
  }

  /**
   * Read one row's saved files.
   *
   * :param stem: The row's path without its ending, such as <out>/sites/row-0002.
   * :return: The SavedFetch for that row.
   * :raises Error: When <stem>.files.json cannot be read or is not JSON.
   */
  static async forRow(stem) {
    const text = await readFile(`${stem}.files.json`, "utf8");
    return new SavedFetch(JSON.parse(text));
  }

  /**
   * Add one saved file's answers: one for each redirect hop, then its final answer.
   *
   * :param file: One entry of the saved files.
   */
  addFile(file) {
    if (file === null || typeof file !== "object") {
      return;
    }
    const hops = Array.isArray(file.redirects) ? file.redirects : [];
    const second = file.second_client === true;
    for (let index = 0; index < hops.length; index += 1) {
      const next = index + 1 < hops.length ? hops[index + 1].url : file.url;
      this.push(hops[index].url, {
        status: hops[index].status,
        location: next,
        allowOrigin: hops[index].access_control_allow_origin,
        file: null,
        second: second,
      });
    }
    // The last URL of a redirect loop, and a URL that is not https, were never requested.
    // A URL the AddressGuard refused is kept, so its replay gives the same error.
    if (hops.length > PublicFetch.MAX_REDIRECTS || file.error === PublicFetch.NOT_HTTPS) {
      return;
    }
    this.push(file.url, {
      status: file.status,
      location: null,
      allowOrigin: null,
      file: file,
      second: second,
    });
  }

  /**
   * Add an answer to the end of a URL's list.
   *
   * :param url: The URL.
   * :param answer: The answer: status, location (a redirect's target, or null), allowOrigin,
   *   file (the saved file for a final answer, or null for a hop) and second.
   */
  push(url, answer) {
    const key = SavedFetch.key(url);
    if (!this.answers.has(key)) {
      this.answers.set(key, []);
    }
    this.answers.get(key).push(answer);
  }

  /**
   * Write a URL the way PublicFetch requests it, so saved and asked URLs match.
   *
   * :param url: A URL.
   * :return: The URL as new URL() writes it, or the text as it is when it is not a URL.
   */
  static key(url) {
    try {
      return new URL(url).href;
    } catch (error) {
      return String(url);
    }
  }

  /**
   * Return the next answer for a URL without using it up.
   *
   * :param key: The URL, from key().
   * :return: The next saved answer, the last one once all were given, or null when the URL
   *   has none.
   */
  next(key) {
    const list = this.answers.get(key);
    if (list === undefined) {
      return null;
    }
    const used = this.used.get(key) || 0;
    return list[Math.min(used, list.length - 1)];
  }

  /**
   * Mark a URL's next answer as given.
   *
   * :param key: The URL, from key().
   */
  advance(key) {
    this.used.set(key, (this.used.get(key) || 0) + 1);
  }

  /**
   * Answer one request of PublicFetch's first client.
   *
   * :param url: The requested URL.
   * :param init: The fetch options, which a saved answer does not need.
   * :return: The Response.
   * :raises Error: For a request that got no answer, a TypeError with the saved error as
   *   cause.code, as Node's fetch throws.
   */
  async fetch(url, init) {
    const key = SavedFetch.key(url);
    const answer = this.next(key);
    this.waiting.delete(key);
    if (answer === null) {
      return SavedFetch.plain(404, "Not found");
    }
    // The first client was refused here, and only the second client got this answer.
    if (answer.second) {
      this.waiting.set(key, answer);
      return SavedFetch.plain(403, "Forbidden");
    }
    this.advance(key);
    return SavedFetch.respond(answer);
  }

  /**
   * Answer one request of PublicFetch's second client, which asks again after a 403.
   *
   * :param url: The requested URL.
   * :param init: The fetch options, which a saved answer does not need.
   * :return: The saved answer when the first client was just refused for a file the second
   *   client answered; otherwise a 403, as when the second client did not help.
   * :raises Error: For a request that got no answer, as fetch() does.
   */
  async secondFetch(url, init) {
    const key = SavedFetch.key(url);
    const answer = this.waiting.has(key) ? this.waiting.get(key) : null;
    this.waiting.delete(key);
    if (answer === null) {
      return SavedFetch.plain(403, "Forbidden");
    }
    this.advance(key);
    return SavedFetch.respond(answer);
  }

  /**
   * Turn a saved answer into a Response.
   *
   * :param answer: A redirect hop's answer, or a file's final answer.
   * :return: The Response.
   * :raises Error: For a file with no answer, the error fetch would throw.
   */
  static respond(answer) {
    const headers = new Headers();
    if (answer.file === null) {
      headers.set("Location", answer.location);
      if (typeof answer.allowOrigin === "string") {
        headers.set("Access-Control-Allow-Origin", answer.allowOrigin);
      }
      return new Response(null, {
        status: answer.status,
        headers: headers,
      });
    }
    const file = answer.file;
    if (file.status === null) {
      return SavedFetch.failed(file.error);
    }
    if (typeof file.content_type === "string") {
      headers.set("Content-Type", file.content_type);
    }
    if (typeof file.access_control_allow_origin === "string") {
      headers.set("Access-Control-Allow-Origin", file.access_control_allow_origin);
    }
    if (typeof file.x_vercel_error === "string") {
      headers.set("X-Vercel-Error", file.x_vercel_error);
    }
    // Bytes, not text, so the Response adds no Content-Type the host did not send.
    const text = typeof file.text === "string" ? file.text : "";
    const body = SavedFetch.NO_BODY.includes(file.status) ? null : new TextEncoder().encode(text);
    return new Response(body, {
      status: file.status,
      headers: headers,
    });
  }

  /**
   * Repeat a request that got no answer.
   *
   * :param error: The saved error, such as "ECONNREFUSED", "timed out" or "larger than 5 MB".
   * :return: For a body over the size limit, a Response whose body is over it again, so
   *   PublicFetch marks the file too large, as it did.
   * :raises Error: For any other error, a TypeError("fetch failed") whose cause.code is the
   *   saved error, which PublicFetch reads back as the same error.
   */
  static failed(error) {
    if (error === PublicFetch.TOO_LARGE) {
      return new Response(new Uint8Array(PublicFetch.MAX_BYTES + 1), {
        status: 200,
      });
    }
    const cause = new Error(String(error));
    cause.code = error;
    throw new TypeError("fetch failed", {
      cause: cause,
    });
  }

  /**
   * Make a plain-text answer.
   *
   * :param status: The status, such as 404.
   * :param text: The body.
   * :return: The Response.
   */
  static plain(status, text) {
    return new Response(text, {
      status: status,
      headers: {
        "Content-Type": "text/plain",
      },
    });
  }
}
