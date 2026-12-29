// A second HTTP client for the conformance check, built on node:http and node:https.

import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import { PublicFetch } from "./public_fetch.mjs";

/**
 * Makes one GET request with fetch's shape, using node:http and node:https.
 *
 * Some hosts' bot rules refuse Node's fetch with a 403 but serve other clients, as they
 * serve browsers. PublicFetch asks such a host once more with this client. Like fetch
 * with redirect "manual", it never follows a redirect, and it stops when the signal
 * aborts.
 *
 * It reads the whole body before it returns, up to just past PublicFetch's size limit,
 * so any failure means no answer at all. It does not decompress, so it asks for the body
 * as it is and refuses a compressed one.
 */
export class NodeHttpFetch {
  /**
   * Statuses whose answer has no body.
   */
  static NULL_BODY = [204, 205, 304];

  /**
   * GET a URL, as fetch(url, init) does with redirect "manual".
   *
   * :param url: The URL, http or https.
   * :param init: The options: headers (a plain object) and signal (an AbortSignal).
   * :return: The Response, with its body already read. A body over PublicFetch.MAX_BYTES
   *   is cut just past that limit.
   * :raises Error: When the URL is not http or https, the request fails, the answer is
   *   compressed or switches protocols, or its status cannot be a Response's. When the
   *   signal aborts, it throws the signal's reason, as fetch does.
   */
  static async fetch(url, init) {
    const target = new URL(url);
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      throw new TypeError(`${target.protocol} is not http or https`);
    }
    const client = target.protocol === "http:" ? http : https;
    const request = client.get(target, {
      headers: NodeHttpFetch.headersFor(init.headers),
      signal: init.signal,
    });
    // An error after the answer has started also reaches the body read. This listener
    // keeps any error the request itself emits then from going unhandled.
    request.on("error", NodeHttpFetch.ignore);
    // A 101 with Upgrade and Connection: upgrade comes as an upgrade event and ends the
    // request with no error, so refusing it ends the wait. Any other 101 is a response.
    request.on("upgrade", NodeHttpFetch.refuseUpgrade.bind(null, request));
    let answer = null;
    try {
      [answer] = await once(request, "response");
    } catch (error) {
      throw NodeHttpFetch.cause(init.signal, error);
    }
    try {
      NodeHttpFetch.refuseCompressed(answer);
      const body = await NodeHttpFetch.readBody(answer);
      return NodeHttpFetch.toResponse(answer, body);
    } catch (error) {
      answer.destroy();
      throw NodeHttpFetch.cause(init.signal, error);
    }
  }

  /**
   * Copy the request headers and ask for the body without compression.
   *
   * :param headers: The headers to send, as a plain object, or undefined.
   * :return: The headers, with Accept-Encoding set to identity.
   */
  static headersFor(headers) {
    const sent = {};
    for (const [name, value] of Object.entries(headers || {})) {
      sent[name] = value;
    }
    // This client does not decompress, so it asks for the body as it is.
    sent["Accept-Encoding"] = "identity";
    return sent;
  }

  /**
   * Refuse an answer whose body is compressed, since this client cannot read it.
   *
   * :param answer: The node:http IncomingMessage.
   * :raises Error: When Content-Encoding names anything other than identity.
   */
  static refuseCompressed(answer) {
    const coding = String(answer.headers["content-encoding"] || "identity").trim().toLowerCase();
    if (coding !== "identity") {
      throw new Error(`the answer is compressed (${coding})`);
    }
  }

  /**
   * Read an answer's body, stopping just past PublicFetch's size limit.
   *
   * :param answer: The node:http IncomingMessage.
   * :return: The bytes read, as a Buffer.
   * :raises Error: When the answer breaks off.
   */
  static async readBody(answer) {
    const chunks = [];
    let size = 0;
    for await (const chunk of answer) {
      chunks.push(chunk);
      size += chunk.length;
      // A body past the limit is enough for PublicFetch to call it too large.
      if (size > PublicFetch.MAX_BYTES) {
        break;
      }
    }
    return Buffer.concat(chunks);
  }

  /**
   * Turn an answer and its body into a fetch Response.
   *
   * :param answer: The node:http IncomingMessage.
   * :param body: The body's bytes.
   * :return: The Response, with every header the host sent.
   * :raises Error: When a header or the status cannot be a Response's, such as status 999.
   */
  static toResponse(answer, body) {
    const headers = new Headers();
    // rawHeaders keeps a header sent twice, such as Set-Cookie, as two pairs.
    for (let index = 0; index + 1 < answer.rawHeaders.length; index += 2) {
      headers.append(answer.rawHeaders[index], answer.rawHeaders[index + 1]);
    }
    const status = answer.statusCode;
    return new Response(NodeHttpFetch.NULL_BODY.includes(status) ? null : body, {
      status: status,
      headers: headers,
    });
  }

  /**
   * Return the error to throw for a failed request: the signal's reason when it has
   * aborted, as fetch throws it, and else the error itself.
   *
   * :param signal: The request's AbortSignal, or undefined.
   * :param error: The error the request failed with.
   * :return: The error to throw.
   */
  static cause(signal, error) {
    return signal && signal.aborted ? signal.reason : error;
  }

  /**
   * Refuse an answer that switches protocols, so the wait for an answer ends.
   *
   * :param request: The node:http ClientRequest.
   * :param answer: The 101 answer.
   * :param socket: The socket the host switched to another protocol.
   */
  static refuseUpgrade(request, answer, socket) {
    socket.destroy();
    // Node has already removed the socket's error listener, so destroying the request
    // with an error would crash node. Emitting the error ends the wait instead.
    request.emit("error", new Error(`the host switched protocols (${answer.statusCode})`));
  }

  /**
   * Do nothing. It listens to the request's error event.
   */
  static ignore() {
  }
}
