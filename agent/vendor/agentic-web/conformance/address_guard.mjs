// Keeps the file check's requests off the runner's own computer and network.

import dns from "node:dns";
import os from "node:os";
import { AddressRules } from "./address_rules.mjs";

/**
 * Wraps a fetch function so it never requests an address on the runner's computer or
 * network, with the same rules as the page check (AddressRules): loopback, private,
 * link-local and the runner's own addresses are refused, by number or by a name that
 * resolves there. A name is refused when any of its addresses is there.
 *
 * A check of one site may request loopback, so a team can check a site served on its own
 * computer. The fetch looks the name up again when it connects, so a name that answers
 * differently the second time is not caught.
 */
export class AddressGuard {
  /**
   * The code of the error a refused request throws. PublicFetch reads it as REFUSED.
   */
  static CODE = "ERR_ADDRESS_REFUSED";

  /**
   * How long one name lookup may take, in milliseconds. A slow lookup is left to the fetch,
   * which then fails or times out as usual.
   */
  static LOOKUP_LIMIT_MS = 10000;

  /**
   * Make a guard.
   *
   * :param lookup: A function like dns.promises.lookup, or null for that one.
   * :param interfaces: What os.networkInterfaces() gives, or null to read it.
   */
  constructor(lookup = null, interfaces = null) {
    this.lookup = typeof lookup === "function" ? lookup : dns.promises.lookup;
    this.blocks = AddressRules.runnerBlocks(interfaces === null ? os.networkInterfaces() : interfaces);
  }

  /**
   * Wrap a fetch function.
   *
   * :param fetchImpl: The fetch function, such as fetch or NodeHttpFetch.fetch.
   * :param allowLoopback: True to let requests to this computer through, for a check of
   *   one site.
   * :return: A function with fetch's arguments that refuses such addresses first.
   */
  wrap(fetchImpl, allowLoopback) {
    return this.guarded.bind(this, fetchImpl, allowLoopback === true);
  }

  /**
   * Refuse a request to the runner's computer or network, else send it.
   *
   * :param fetchImpl: The fetch function.
   * :param allowLoopback: True to let requests to this computer through.
   * :param url: The URL.
   * :param init: The fetch options.
   * :return: The fetch's answer.
   * :raises Error: With code CODE when the address is refused.
   */
  async guarded(fetchImpl, allowLoopback, url, init) {
    const problem = await this.problem(String(url), allowLoopback);
    if (problem !== null) {
      const error = new Error(problem);
      error.code = AddressGuard.CODE;
      throw error;
    }
    return fetchImpl(url, init);
  }

  /**
   * Say why a URL's host is refused, if it is.
   *
   * :param url: The URL.
   * :param allowLoopback: True to let this computer through.
   * :return: The reason, or null when the request may go out.
   */
  async problem(url, allowLoopback) {
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    } catch (error) {
      return null;
    }
    if (AddressRules.ipVersion(host) !== 0) {
      return this.addressProblem(host, allowLoopback);
    }
    if (AddressRules.isLoopbackName(host)) {
      return allowLoopback ? null : `${host} is the runner's own computer`;
    }
    const found = await this.addressesOf(host);
    for (const entry of found) {
      const problem = this.addressProblem(entry.address, allowLoopback);
      if (problem !== null) {
        return `${host} resolves to ${problem}`;
      }
    }
    return null;
  }

  /**
   * Look a name up, giving up after LOOKUP_LIMIT_MS.
   *
   * :param host: The name.
   * :return: Its addresses, as [{ address }], or [] when the lookup fails or is slow.
   */
  async addressesOf(host) {
    const state = {
      timer: null,
    };
    try {
      const looked = this.lookup(host, {
        all: true,
        verbatim: true,
      });
      const limit = new Promise(AddressGuard.startLimit.bind(null, state));
      const found = await Promise.race([looked, limit]);
      return Array.isArray(found) ? found : [];
    } catch (error) {
      return [];
    } finally {
      clearTimeout(state.timer);
    }
  }

  /**
   * Settle with no addresses once LOOKUP_LIMIT_MS has passed.
   *
   * :param state: Holds the timer, so the lookup's end can clear it.
   * :param resolve: The promise's resolve function.
   */
  static startLimit(state, resolve) {
    state.timer = setTimeout(resolve, AddressGuard.LOOKUP_LIMIT_MS, []);
  }

  /**
   * Say why one IP address is refused, if it is.
   *
   * :param address: The address.
   * :param allowLoopback: True to let this computer through.
   * :return: Text such as "10.0.0.5, a private address", or null when it may be used.
   */
  addressProblem(address, allowLoopback) {
    const kind = AddressRules.classify(address, this.blocks).kind;
    if (kind === "public" || (allowLoopback && kind === "loopback")) {
      return null;
    }
    const what = kind === "runner" ? "one of the runner's own addresses" : `a ${kind} address`;
    return `${AddressRules.clean(address)}, ${what}`;
  }
}
