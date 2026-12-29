// The guard proxy: the page check's second gate, between Chrome and the network.

import dns from "node:dns";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import { AddressRules } from "./address_rules.mjs";

/**
 * A small HTTP proxy in the check's own process that Chrome sends every request through.
 *
 * Chrome sends it every request the request gate lets out, loopback and WebSockets
 * included. It resolves names itself, refuses addresses that are not public and the
 * runner's own, and connects only to addresses it checked. It lets a connection through
 * only when the request gate gave its host and port a ticket, so Chrome's own background
 * traffic and anything the gate never saw are refused.
 *
 * While the check calls an action, the gate can cut every connection to a host and refuse
 * new ones there until the call ends; it can also shut a host for the rest of the visit.
 * The log says what happened to each connection, without paths, headers or bodies.
 */
export class GuardProxy {
  /**
   * How long a connection without a ticket waits for one, in milliseconds. Chrome tells
   * the gate about a WebSocket 1 to 2 ms before its CONNECT arrives.
   */
  static HOLD_MS = 2000;

  /**
   * How long a name lookup may take, in milliseconds.
   */
  static DNS_TIMEOUT_MS = 10000;

  /**
   * The most name lookups one proxy waits on at once. The system resolver can't cancel a
   * lookup, so each one counts until its answer comes, even after DNS_TIMEOUT_MS. Others
   * wait in the proxy's own queue, so one page can't hold every resolver thread.
   */
  static MAX_LOOKUPS = 8;

  /**
   * How long one connection attempt to one address may take, in milliseconds.
   */
  static CONNECT_TIMEOUT_MS = 15000;

  /**
   * How long an open connection may go without any data, in milliseconds.
   */
  static IDLE_TIMEOUT_MS = 120000;

  /**
   * How long one address gets before the next is tried as well, in milliseconds (RFC
   * 8305), so a dead IPv6 address cannot make a site down here that visitors reach.
   */
  static FAMILY_DELAY_MS = 250;

  /**
   * The most connections in one visit.
   */
  static MAX_TUNNELS = 2000;

  /**
   * The most bytes in one visit, both ways together (300 MB).
   */
  static MAX_BYTES = 314572800;

  /**
   * Headers that belong to one connection, so they are never passed on.
   */
  static HOP_HEADERS = ["connection", "keep-alive", "proxy-connection", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"];

  /**
   * The start of every refusal's body. The reason follows.
   */
  static REFUSAL_BODY = "Refused by the Stage 1 check: ";

  /**
   * The addresses a loopback name such as localhost stands for, in the order tried. A dev
   * server that listens on localhost may listen on ::1 alone.
   */
  static LOCAL_NAME_ADDRESSES = ["::1", "127.0.0.1"];

  /**
   * The answer that opens a tunnel.
   */
  static ESTABLISHED = "HTTP/1.1 200 Connection Established\r\n\r\n";

  /**
   * Store the options. Nothing listens until start().
   *
   * :param options: localOrigins (exact origins reached without a ticket or an address
   *   check, such as "http://127.0.0.1:8080"; only loopback ones count), runnerBlocks
   *   (from AddressRules.runnerBlocks()), lookup (as dns.lookup), connect ((address, port)
   *   to a net.Socket), now (ms for the log), holdMs and familyDelayMs. Each is optional.
   * :raises Error: When a local origin is not a URL or a runner block is not a CIDR.
   */
  constructor(options = {}) {
    this.localOrigins = GuardProxy.localTargets(options.localOrigins || []);
    this.runnerBlocks = options.runnerBlocks || [];
    // A bad block fails here, rather than on the first request.
    AddressRules.classify("0.0.0.0", this.runnerBlocks);
    this.lookup = options.lookup || dns.lookup;
    this.connect = options.connect || GuardProxy.connectTo;
    this.now = options.now || Date.now;
    this.holdMs = options.holdMs ?? GuardProxy.HOLD_MS;
    this.familyDelayMs = options.familyDelayMs ?? GuardProxy.FAMILY_DELAY_MS;
    this.server = null;
    // Every socket Chrome opened to the proxy, so stop() can end them all.
    this.sockets = new Set();
    // Every connection being made or open, as records from track().
    this.connections = new Set();
    // Connections waiting for a ticket.
    this.waiting = new Set();
    this.tickets = new Set();
    this.cutKeys = new Set();
    // Hosts shut for the rest of the visit: uncut() leaves them, resetVisit() clears them.
    this.shutKeys = new Set();
    this.log = [];
    this.tunnels = 0;
    this.bytes = 0;
    // Lookups started whose answer has not come yet, and lookups waiting for a place.
    this.lookupsOut = 0;
    this.queuedLookups = new Set();
  }

  /**
   * Start listening on 127.0.0.1 at a free port.
   *
   * :return: The port.
   */
  async start() {
    this.server = http.createServer();
    this.server.on("connection", this.onSocket.bind(this));
    this.server.on("connect", this.onConnect.bind(this));
    this.server.on("request", this.onRequest.bind(this));
    this.server.on("upgrade", this.onUpgrade.bind(this));
    this.server.on("clientError", this.onClientError.bind(this));
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    return this.server.address().port;
  }

  /**
   * Close the server and destroy every socket.
   */
  async stop() {
    this.dropQueuedLookups();
    for (const record of this.connections) {
      this.destroyRecord(record);
    }
    for (const socket of this.sockets) {
      socket.destroy();
    }
    const server = this.server;
    this.server = null;
    if (server !== null && server.listening) {
      const closed = once(server, "close");
      server.close();
      await closed;
    }
  }

  /**
   * Clear the tickets, the cut and shut hosts, the visit's counts and the lookups waiting
   * for a place, for a new visit. Lookups already started still count until they answer.
   */
  resetVisit() {
    this.dropQueuedLookups();
    this.tickets.clear();
    this.cutKeys.clear();
    this.shutKeys.clear();
    this.tunnels = 0;
    this.bytes = 0;
  }

  /**
   * Give a host and port a ticket for the rest of the visit, and wake the connections
   * waiting for it.
   *
   * :param host: The host, any case, an IPv6 address with or without brackets.
   * :param port: The port.
   */
  allow(host, port) {
    const key = GuardProxy.key(host, port);
    this.tickets.add(key);
    for (const record of this.waiting) {
      if (record.key === key) {
        this.waiting.delete(record);
        record.ticketSettle(true);
      }
    }
  }

  /**
   * Destroy every connection to some hosts and refuse new ones there until uncut(). A
   * connection still being made is refused.
   *
   * :param hostPorts: The hosts, as [{ host, port }].
   */
  cut(hostPorts) {
    for (const pair of hostPorts) {
      this.cutKeys.add(GuardProxy.key(pair.host, pair.port));
    }
    for (const record of this.connections) {
      if (!this.cutKeys.has(record.key)) {
        continue;
      }
      if (record.state === "open") {
        this.destroyRecord(record);
      } else {
        this.refuse(record, 403, "cut during a call", null);
      }
    }
  }

  /**
   * Stop refusing the hosts cut(). Hosts shut() stay refused.
   */
  uncut() {
    this.cutKeys.clear();
  }

  /**
   * Destroy every connection to some hosts and refuse new ones there for the rest of the
   * visit. Unlike cut(), uncut() does not end it, so a call window that closes can't open
   * these hosts again; resetVisit() does.
   *
   * :param hostPorts: The hosts, as [{ host, port }].
   */
  shut(hostPorts) {
    for (const pair of hostPorts) {
      this.shutKeys.add(GuardProxy.key(pair.host, pair.port));
    }
    for (const record of this.connections) {
      if (!this.shutKeys.has(record.key)) {
        continue;
      }
      if (record.state === "open") {
        this.destroyRecord(record);
      } else {
        this.refuse(record, 403, "shut for the visit", null);
      }
    }
  }

  /**
   * Destroy every connection to some hosts, open or still being made, and refuse nothing
   * new. It ends a request that Fetch can no longer stop.
   *
   * :param hostPorts: The hosts, as [{ host, port }].
   */
  closeTunnels(hostPorts) {
    const keys = new Set();
    for (const pair of hostPorts) {
      keys.add(GuardProxy.key(pair.host, pair.port));
    }
    for (const record of this.connections) {
      if (keys.has(record.key)) {
        this.destroyRecord(record);
      }
    }
  }

  /**
   * Return the log entries since the last call, and clear them.
   *
   * :return: The entries: at, kind ("connect", "http" or "upgrade"), host, port, address
   *   (the address used, the one refused, or null), verdict ("tunnel", "forward" or
   *   "refused") and reason (null, or why it was refused). No path, header or body.
   */
  takeLog() {
    const entries = this.log;
    this.log = [];
    return entries;
  }

  /**
   * List the open connections, for tests.
   *
   * :return: Their hosts and ports, as [{ host, port }].
   */
  openTunnels() {
    const open = [];
    for (const record of this.connections) {
      if (record.state === "open") {
        open.push({
          host: record.host,
          port: record.port,
        });
      }
    }
    return open;
  }

  /**
   * Keep each socket Chrome opens to the proxy, so stop() can end it.
   *
   * :param socket: The socket.
   */
  onSocket(socket) {
    this.sockets.add(socket);
    socket.on("close", this.forgetSocket.bind(this, socket));
  }

  /**
   * Forget a socket that closed.
   *
   * :param socket: The socket.
   */
  forgetSocket(socket) {
    this.sockets.delete(socket);
  }

  /**
   * Handle a CONNECT, used for https and WebSockets.
   *
   * :param request: The CONNECT request.
   * :param socket: Chrome's socket.
   * :param head: Bytes Chrome sent after the request, for the far side.
   */
  onConnect(request, socket, head) {
    socket.on("error", GuardProxy.ignore);
    const target = AddressRules.hostPort(request.url, 443);
    if (target === null) {
      this.addEntry("connect", null, null, null, "refused", "bad request");
      GuardProxy.refuseSocket(socket, 400, "bad request");
      return;
    }
    const record = this.track("connect", target, socket, null);
    record.head = head;
    this.admit(record).catch(this.flowFailed.bind(this, record));
  }

  /**
   * Handle a plain http request in absolute form, such as GET http://host:port/path.
   *
   * :param request: The request.
   * :param response: The response to Chrome.
   */
  onRequest(request, response) {
    request.on("error", GuardProxy.ignore);
    response.on("error", GuardProxy.ignore);
    const target = GuardProxy.absoluteTarget(request.url);
    if (target === null) {
      this.addEntry("http", null, null, null, "refused", "bad request");
      GuardProxy.refuseResponse(response, 400, "bad request");
      return;
    }
    const record = this.track("http", target, response, request);
    record.path = target.path;
    this.admit(record).catch(this.flowFailed.bind(this, record));
  }

  /**
   * Refuse a WebSocket sent as an upgrade rather than through CONNECT, which Chrome
   * never does.
   *
   * :param request: The request.
   * :param socket: Chrome's socket.
   */
  onUpgrade(request, socket) {
    socket.on("error", GuardProxy.ignore);
    const target = GuardProxy.absoluteTarget(request.url);
    this.addEntry("upgrade", target === null ? null : target.host, target === null ? null : target.port, null, "refused", "bad request");
    GuardProxy.refuseSocket(socket, 403, "bad request");
  }

  /**
   * Refuse a request the server could not read. A reset connection is only closed.
   *
   * :param error: The parse or socket error.
   * :param socket: The socket.
   */
  onClientError(error, socket) {
    if (error.code === "ECONNRESET" || !socket.writable) {
      socket.destroy();
      return;
    }
    this.addEntry("http", null, null, null, "refused", "bad request");
    GuardProxy.refuseSocket(socket, 400, "bad request");
  }

  /**
   * Make the record of one connection and keep it until it ends.
   *
   * :param kind: "connect" or "http".
   * :param target: The host and port, from AddressRules.hostPort().
   * :param client: Chrome's socket for a CONNECT, or the response for http.
   * :param request: The http request, or null for a CONNECT.
   * :return: The record.
   */
  track(kind, target, client, request) {
    const record = {
      kind: kind,
      host: target.host,
      port: target.port,
      key: GuardProxy.key(target.host, target.port),
      client: client,
      request: request,
      head: null,
      path: null,
      upstream: null,
      state: "pending",
      local: false,
      timers: new Set(),
      wake: null,
      ticketSettle: null,
      holdTimer: null,
    };
    this.connections.add(record);
    client.on("close", this.finish.bind(this, record));
    return record;
  }

  /**
   * Decide one connection and make it, in the order of the rules: cut hosts, local
   * origins, tickets, limits, addresses, then the connection itself.
   *
   * :param record: The connection's record.
   */
  async admit(record) {
    // Cut and shut hosts come first, so tests on loopback can cut a local origin too.
    if (this.refusedHost(record)) {
      return;
    }
    let addresses = this.localAddresses(record);
    if (addresses !== null) {
      record.local = true;
    } else {
      if (!(await this.ticketed(record))) {
        return;
      }
      addresses = await this.checkedAddresses(record);
      if (addresses === null) {
        return;
      }
    }
    const won = await new Promise(this.startRace.bind(this, record, GuardProxy.attemptOrder(addresses)));
    record.wake = null;
    if (record.state === "done") {
      if (won.socket !== null) {
        won.socket.destroy();
      }
      return;
    }
    if (won.socket === null) {
      this.refuse(record, 502, "connect failure", null);
      return;
    }
    // A cut or shut that came while the connection was being made still holds.
    if (this.cutKeys.has(record.key) || this.shutKeys.has(record.key)) {
      won.socket.destroy();
      this.refusedHost(record);
      return;
    }
    if (record.kind === "connect") {
      this.openTunnel(record, won);
    } else {
      this.forward(record, won);
    }
  }

  /**
   * Refuse a connection to a host that is shut for the visit or cut during a call.
   *
   * :param record: The connection's record.
   * :return: True when it was refused.
   */
  refusedHost(record) {
    if (this.shutKeys.has(record.key)) {
      this.refuse(record, 403, "shut for the visit", null);
      return true;
    }
    if (this.cutKeys.has(record.key)) {
      this.refuse(record, 403, "cut during a call", null);
      return true;
    }
    return false;
  }

  /**
   * Return the addresses of a local origin that matches the connection's host and port.
   *
   * :param record: The connection's record.
   * :return: The loopback addresses to try, or null when no local origin matches.
   */
  localAddresses(record) {
    for (const target of this.localOrigins) {
      if (target.host === record.host && target.port === record.port) {
        return target.addresses.slice();
      }
    }
    return null;
  }

  /**
   * Wait for the connection's ticket, then check the visit's limits. Refuses the
   * connection when either fails.
   *
   * :param record: The connection's record.
   * :return: True when the connection may go on.
   */
  async ticketed(record) {
    if (!this.tickets.has(record.key)) {
      const given = await new Promise(this.startHold.bind(this, record));
      this.waiting.delete(record);
      this.clearTimer(record, record.holdTimer);
      record.wake = null;
      if (record.state === "done") {
        return false;
      }
      if (!given) {
        this.refuse(record, 403, "no ticket", null);
        return false;
      }
    }
    if (this.tunnels >= GuardProxy.MAX_TUNNELS || this.bytes >= GuardProxy.MAX_BYTES) {
      this.refuse(record, 403, "limit", null);
      return false;
    }
    this.tunnels += 1;
    return true;
  }

  /**
   * Start waiting for a ticket, for at most holdMs. allow() ends the wait early.
   *
   * :param record: The connection's record.
   * :param settle: The wait's resolve function: true for a ticket, false for none.
   */
  startHold(record, settle) {
    record.ticketSettle = settle;
    record.wake = settle.bind(null, false);
    record.holdTimer = setTimeout(settle, this.holdMs, false);
    record.timers.add(record.holdTimer);
    this.waiting.add(record);
  }

  /**
   * Find the addresses the connection may use, or refuse the connection. An IP address
   * must be public; a name is looked up once and every address it gives must be public.
   *
   * :param record: The connection's record.
   * :return: The checked addresses, or null when the connection was refused or closed.
   */
  async checkedAddresses(record) {
    if (AddressRules.ipVersion(record.host) !== 0) {
      return this.checkList(record, [record.host]);
    }
    if (AddressRules.isLoopbackName(record.host)) {
      this.refuse(record, 403, "loopback name", null);
      return null;
    }
    const found = await new Promise(this.startLookup.bind(this, record));
    record.wake = null;
    if (record.state === "done") {
      return null;
    }
    if (found.length === 0) {
      this.refuse(record, 502, "dns failure", null);
      return null;
    }
    return this.checkList(record, found);
  }

  /**
   * Check every address. One that is not public refuses the connection, with that
   * address in the log.
   *
   * :param record: The connection's record.
   * :param addresses: The addresses.
   * :return: The addresses, each once, or null when one was refused.
   */
  checkList(record, addresses) {
    const checked = [];
    for (const address of addresses) {
      const verdict = AddressRules.classify(address, this.runnerBlocks);
      if (verdict.kind !== "public") {
        this.refuse(record, 403, verdict.kind === "runner" ? "runner address" : "non-public address", verdict.address);
        return null;
      }
      if (!checked.includes(verdict.address)) {
        checked.push(verdict.address);
      }
    }
    return checked;
  }

  /**
   * Start looking up the connection's host, for at most DNS_TIMEOUT_MS. With
   * MAX_LOOKUPS lookups already waiting for an answer, it waits in the queue instead, and
   * the time limit runs there too.
   *
   * :param record: The connection's record.
   * :param settle: The lookup's resolve function, given the addresses found, or [] when
   *   there is no answer.
   */
  startLookup(record, settle) {
    const lookup = {
      record: record,
      settle: settle,
      timer: null,
      over: false,
      answered: false,
    };
    lookup.timer = setTimeout(this.endLookup.bind(this, lookup, []), GuardProxy.DNS_TIMEOUT_MS);
    record.timers.add(lookup.timer);
    record.wake = this.endLookup.bind(this, lookup, []);
    if (this.lookupsOut >= GuardProxy.MAX_LOOKUPS) {
      this.queuedLookups.add(lookup);
      return;
    }
    this.runLookup(lookup);
  }

  /**
   * Ask the resolver for a lookup's host. It counts as out until its answer comes.
   *
   * :param lookup: The lookup, from startLookup().
   */
  runLookup(lookup) {
    this.lookupsOut += 1;
    try {
      this.lookup(lookup.record.host, {
        all: true,
        verbatim: true,
      }, this.lookedUp.bind(this, lookup));
    } catch (error) {
      this.lookedUp(lookup, error, null);
    }
  }

  /**
   * Take a lookup's answer, which frees its place for the next lookup in the queue.
   *
   * :param lookup: The lookup.
   * :param error: The lookup's error, or null.
   * :param addresses: The addresses, as dns.lookup gives them with all set.
   */
  lookedUp(lookup, error, addresses) {
    // A resolver that answers twice must not free two places.
    if (lookup.answered) {
      return;
    }
    lookup.answered = true;
    this.lookupsOut -= 1;
    this.endLookup(lookup, error ? [] : GuardProxy.addressList(addresses));
    this.nextLookups();
  }

  /**
   * Settle a lookup once: with its answer, or with [] at the time limit or when its
   * connection ends. A lookup still in the queue leaves it and never starts.
   *
   * :param lookup: The lookup.
   * :param found: The addresses found, or [].
   */
  endLookup(lookup, found) {
    if (lookup.over) {
      return;
    }
    lookup.over = true;
    this.queuedLookups.delete(lookup);
    this.clearTimer(lookup.record, lookup.timer);
    lookup.settle(found);
  }

  /**
   * Start the lookups waiting in the queue, oldest first, while places are free.
   */
  nextLookups() {
    while (this.lookupsOut < GuardProxy.MAX_LOOKUPS && this.queuedLookups.size > 0) {
      const lookup = this.queuedLookups.values().next().value;
      this.queuedLookups.delete(lookup);
      this.runLookup(lookup);
    }
  }

  /**
   * Settle every lookup waiting in the queue with no answer, so its connection gets a dns
   * failure without a lookup.
   */
  dropQueuedLookups() {
    for (const lookup of Array.from(this.queuedLookups)) {
      this.endLookup(lookup, []);
    }
  }

  /**
   * Start connecting to the checked addresses, RFC 8305 style: the first at once, the
   * first of the other IP version after familyDelayMs, then the rest in order, one more
   * each familyDelayMs or as soon as an attempt fails. The first to connect wins.
   *
   * :param record: The connection's record.
   * :param order: The addresses, in the order to try them.
   * :param settle: The race's resolve function, given { socket, address }, both null
   *   when no attempt connected.
   */
  startRace(record, order, settle) {
    const race = {
      record: record,
      order: order,
      next: 0,
      live: new Set(),
      timer: null,
      done: false,
      settle: settle,
    };
    record.wake = this.endRace.bind(this, race, null);
    this.nextAttempt(race);
  }

  /**
   * Start the race's next attempt, or end the race when none is left and none is running.
   *
   * :param race: The race.
   */
  nextAttempt(race) {
    if (race.done) {
      return;
    }
    if (race.timer !== null) {
      clearTimeout(race.timer);
      race.timer = null;
    }
    if (race.next >= race.order.length) {
      if (race.live.size === 0) {
        this.endRace(race, null);
      }
      return;
    }
    const attempt = {
      address: race.order[race.next],
      socket: null,
      timer: null,
      over: false,
      onConnect: null,
      onClose: null,
    };
    race.next += 1;
    race.live.add(attempt);
    if (race.next < race.order.length) {
      race.timer = setTimeout(this.nextAttempt.bind(this, race), this.familyDelayMs);
    }
    try {
      attempt.socket = this.connect(attempt.address, race.record.port);
      attempt.socket.on("error", GuardProxy.ignore);
    } catch (error) {
      // A connect that throws, or gives back no socket, is a failed attempt.
      attempt.socket = null;
      this.attemptFailed(race, attempt);
      return;
    }
    attempt.onConnect = this.attemptConnected.bind(this, race, attempt);
    attempt.onClose = this.attemptFailed.bind(this, race, attempt);
    attempt.socket.once("connect", attempt.onConnect);
    attempt.socket.once("close", attempt.onClose);
    attempt.timer = setTimeout(attempt.onClose, GuardProxy.CONNECT_TIMEOUT_MS);
    if (attempt.socket.pending === false && !attempt.socket.destroyed) {
      // A socket that is already connected will not say so again.
      setImmediate(attempt.onConnect);
    }
  }

  /**
   * Make an attempt that connected the winner, unless the race is already over.
   *
   * :param race: The race.
   * :param attempt: The attempt.
   */
  attemptConnected(race, attempt) {
    if (race.done || attempt.over) {
      return;
    }
    attempt.over = true;
    clearTimeout(attempt.timer);
    attempt.socket.off("connect", attempt.onConnect);
    attempt.socket.off("close", attempt.onClose);
    race.live.delete(attempt);
    this.endRace(race, attempt);
  }

  /**
   * Drop an attempt that failed, timed out or closed, and start the next one at once.
   *
   * :param race: The race.
   * :param attempt: The attempt.
   */
  attemptFailed(race, attempt) {
    if (attempt.over) {
      return;
    }
    attempt.over = true;
    clearTimeout(attempt.timer);
    race.live.delete(attempt);
    if (attempt.socket !== null) {
      attempt.socket.off("connect", attempt.onConnect);
      attempt.socket.destroy();
    }
    this.nextAttempt(race);
  }

  /**
   * End a race: stop its timer, destroy every attempt but the winner, and settle it.
   *
   * :param race: The race.
   * :param winner: The attempt that connected, or null.
   */
  endRace(race, winner) {
    if (race.done) {
      return;
    }
    race.done = true;
    if (race.timer !== null) {
      clearTimeout(race.timer);
      race.timer = null;
    }
    for (const attempt of race.live) {
      attempt.over = true;
      clearTimeout(attempt.timer);
      if (attempt.socket !== null) {
        attempt.socket.destroy();
      }
    }
    race.live.clear();
    if (winner === null) {
      race.settle({
        socket: null,
        address: null,
      });
      return;
    }
    race.settle({
      socket: winner.socket,
      address: winner.address,
    });
  }

  /**
   * Open a CONNECT tunnel: answer 200, then pass bytes both ways and count them.
   *
   * :param record: The connection's record.
   * :param won: The race's winner: socket and address.
   */
  openTunnel(record, won) {
    const client = record.client;
    const upstream = won.socket;
    this.attach(record, upstream);
    upstream.on("close", this.upstreamClosed.bind(this, record));
    client.setTimeout(GuardProxy.IDLE_TIMEOUT_MS);
    client.on("timeout", this.destroyRecord.bind(this, record));
    this.addEntry(record.kind, record.host, record.port, won.address, "tunnel", null);
    client.write(GuardProxy.ESTABLISHED);
    if (record.head !== null && record.head.length > 0) {
      this.countChunk(record, record.head);
      upstream.write(record.head);
    }
    // Counted before the pipes pass a chunk on, so a chunk over the limit is not sent.
    client.on("data", this.countChunk.bind(this, record));
    upstream.on("data", this.countChunk.bind(this, record));
    client.pipe(upstream);
    upstream.pipe(client);
  }

  /**
   * Pass one http request on through the checked socket, and stream the answer back.
   * Headers for one connection are dropped both ways.
   *
   * :param record: The connection's record.
   * :param won: The race's winner: socket and address.
   */
  forward(record, won) {
    this.attach(record, won.socket);
    this.addEntry(record.kind, record.host, record.port, won.address, "forward", null);
    const outgoing = http.request({
      method: record.request.method,
      path: record.path,
      headers: GuardProxy.endToEnd(record.request.rawHeaders),
      setHost: false,
      createConnection: GuardProxy.handOver.bind(null, won.socket),
    });
    outgoing.on("error", this.forwardFailed.bind(this, record));
    outgoing.on("response", this.relay.bind(this, record));
    record.request.on("data", this.countChunk.bind(this, record));
    record.request.pipe(outgoing);
  }

  /**
   * Send an http answer back to Chrome.
   *
   * :param record: The connection's record.
   * :param answer: The answer from the far side.
   */
  relay(record, answer) {
    answer.on("error", GuardProxy.ignore);
    if (record.state === "done") {
      answer.destroy();
      return;
    }
    answer.on("close", this.answerClosed.bind(this, record, answer));
    try {
      record.client.writeHead(answer.statusCode, answer.statusMessage, GuardProxy.endToEnd(answer.rawHeaders));
    } catch (error) {
      // Node refuses a header it cannot send, so the answer cannot be passed on.
      this.destroyRecord(record);
      return;
    }
    answer.on("data", this.countChunk.bind(this, record));
    answer.pipe(record.client);
  }

  /**
   * End Chrome's response when the far side's answer broke off before its end.
   *
   * :param record: The connection's record.
   * :param answer: The answer from the far side.
   */
  answerClosed(record, answer) {
    if (!answer.complete) {
      this.destroyRecord(record);
    }
  }

  /**
   * Close Chrome's connection with no answer when a forwarded request failed, before its
   * answer or during it, as a browser sees a server that drops the connection.
   *
   * :param record: The connection's record.
   */
  forwardFailed(record) {
    if (record.state === "done") {
      return;
    }
    this.destroyRecord(record);
  }

  /**
   * Mark a connection open on its checked socket, with the idle time limit.
   *
   * :param record: The connection's record.
   * :param upstream: The socket to the far side.
   */
  attach(record, upstream) {
    record.upstream = upstream;
    record.state = "open";
    upstream.setTimeout(GuardProxy.IDLE_TIMEOUT_MS);
    upstream.on("timeout", this.destroyRecord.bind(this, record));
  }

  /**
   * End Chrome's side of a tunnel when the far side closed: gently after a clean close,
   * at once after an error.
   *
   * :param record: The connection's record.
   * :param hadError: True when the far side closed because of an error.
   */
  upstreamClosed(record, hadError) {
    if (record.state === "done") {
      return;
    }
    if (hadError) {
      this.destroyRecord(record);
      return;
    }
    record.client.end();
  }

  /**
   * Count bytes passed for a connection, and end it once the visit is over MAX_BYTES.
   * Local origins are not counted.
   *
   * :param record: The connection's record.
   * :param chunk: The bytes.
   */
  countChunk(record, chunk) {
    if (record.local || record.state === "done") {
      return;
    }
    this.bytes += chunk.length;
    if (this.bytes > GuardProxy.MAX_BYTES) {
      this.addEntry(record.kind, record.host, record.port, null, "refused", "limit");
      this.destroyRecord(record);
    }
  }

  /**
   * Refuse a connection still being decided: log it, answer a CONNECT with the refusal,
   * close a plain http request's connection with no answer, and forget it.
   *
   * :param record: The connection's record.
   * :param code: The CONNECT answer's status code, such as 403.
   * :param reason: The log's reason, such as "no ticket".
   * :param address: The refused address, or null.
   */
  refuse(record, code, reason, address) {
    if (record.state === "done") {
      return;
    }
    this.addEntry(record.kind, record.host, record.port, address, "refused", reason);
    if (record.kind === "connect") {
      GuardProxy.refuseSocket(record.client, code, reason);
    } else {
      // Chrome then fails the request with no status, as it does a refused tunnel, so no
      // status the server never sent reaches the evidence.
      record.client.destroy();
    }
    this.finish(record);
  }

  /**
   * Destroy both sides of a connection and forget it.
   *
   * :param record: The connection's record.
   */
  destroyRecord(record) {
    if (record.upstream !== null) {
      record.upstream.destroy();
    }
    record.client.destroy();
    this.finish(record);
  }

  /**
   * Forget a connection: stop its timers and waits and destroy its far side. Called when
   * Chrome's side closes, and by refuse() and destroyRecord().
   *
   * :param record: The connection's record.
   */
  finish(record) {
    if (record.state === "done") {
      return;
    }
    record.state = "done";
    this.connections.delete(record);
    this.waiting.delete(record);
    for (const timer of record.timers) {
      clearTimeout(timer);
    }
    record.timers.clear();
    if (record.upstream !== null) {
      record.upstream.destroy();
    }
    // Ends a wait for a ticket, a lookup or a connection, so admit() can return.
    if (record.wake !== null) {
      const wake = record.wake;
      record.wake = null;
      wake();
    }
  }

  /**
   * Destroy a connection whose handling threw.
   *
   * :param record: The connection's record.
   */
  flowFailed(record) {
    this.destroyRecord(record);
  }

  /**
   * Stop one of a connection's timers.
   *
   * :param record: The connection's record.
   * :param timer: The timer, or null.
   */
  clearTimer(record, timer) {
    if (timer === null) {
      return;
    }
    clearTimeout(timer);
    record.timers.delete(timer);
  }

  /**
   * Add one entry to the log.
   *
   * :param kind: "connect", "http" or "upgrade".
   * :param host: The host, or null when the request named none that could be read.
   * :param port: The port, or null.
   * :param address: The address used or refused, or null.
   * :param verdict: "tunnel", "forward" or "refused".
   * :param reason: Why it was refused, or null.
   */
  addEntry(kind, host, port, address, verdict, reason) {
    this.log.push({
      at: this.now(),
      kind: kind,
      host: host,
      port: port,
      address: address,
      verdict: verdict,
      reason: reason,
    });
  }

  /**
   * Make the key that tickets, cuts and connections share for a host and port.
   *
   * :param host: The host, any case, an IPv6 address with or without brackets.
   * :param port: The port, as a number or text.
   * :return: The key, such as "example.com 443".
   */
  static key(host, port) {
    let name = String(host).toLowerCase();
    if (name.startsWith("[") && name.endsWith("]")) {
      name = name.slice(1, -1);
    }
    return `${name} ${Number(port)}`;
  }

  /**
   * Read the local origins into hosts, ports and the loopback addresses each stands for.
   * An origin whose host is not loopback is left out, so it gets no direct connection.
   *
   * :param origins: Exact origins, such as "http://127.0.0.1:8080".
   * :return: The targets, as [{ host, port, addresses }].
   * :raises Error: When an origin is not a URL.
   */
  static localTargets(origins) {
    const targets = [];
    for (const origin of origins) {
      const url = new URL(origin);
      const host = AddressRules.clean(url.hostname);
      const addresses = GuardProxy.loopbackAddresses(host);
      if (addresses === null) {
        continue;
      }
      targets.push({
        host: host,
        port: url.port === "" ? GuardProxy.defaultPort(url.protocol) : Number(url.port),
        addresses: addresses,
      });
    }
    return targets;
  }

  /**
   * Return the loopback addresses a local host stands for.
   *
   * :param host: The host, in lower case without brackets.
   * :return: The address itself for a loopback address, ::1 then 127.0.0.1 for a loopback
   *   name, or null for any other host.
   */
  static loopbackAddresses(host) {
    if (AddressRules.ipVersion(host) !== 0) {
      const verdict = AddressRules.classify(host);
      return verdict.kind === "loopback" ? [verdict.address] : null;
    }
    if (AddressRules.isLoopbackName(host)) {
      return GuardProxy.LOCAL_NAME_ADDRESSES.slice();
    }
    return null;
  }

  /**
   * Return the port a scheme uses when a URL names none.
   *
   * :param protocol: The URL's protocol, such as "https:".
   * :return: 443 for https and wss, else 80.
   */
  static defaultPort(protocol) {
    return protocol === "https:" || protocol === "wss:" ? 443 : 80;
  }

  /**
   * Read the target of an absolute-form http request, such as http://host:port/path.
   *
   * :param text: The request's URL as Chrome sent it.
   * :return: { host, port, path } with the query in the path, or null when the URL is not
   *   an absolute http URL.
   */
  static absoluteTarget(text) {
    if (typeof text !== "string" || !text.toLowerCase().startsWith("http://")) {
      return null;
    }
    let url = null;
    try {
      url = new URL(text);
    } catch (error) {
      return null;
    }
    const target = AddressRules.hostPort(url.host, 80);
    if (target === null) {
      return null;
    }
    return {
      host: target.host,
      port: target.port,
      path: `${url.pathname}${url.search}`,
    };
  }

  /**
   * Order the addresses for the race: the first, then the first of the other IP version,
   * then the rest as they came.
   *
   * :param addresses: The checked addresses, in the order the lookup gave them.
   * :return: The addresses in the order to try them.
   */
  static attemptOrder(addresses) {
    if (addresses.length === 0) {
      return [];
    }
    const order = [addresses[0]];
    const firstVersion = AddressRules.ipVersion(addresses[0]);
    let other = -1;
    for (let index = 1; index < addresses.length; index += 1) {
      if (AddressRules.ipVersion(addresses[index]) !== firstVersion) {
        other = index;
        break;
      }
    }
    if (other !== -1) {
      order.push(addresses[other]);
    }
    for (let index = 1; index < addresses.length; index += 1) {
      if (index !== other) {
        order.push(addresses[index]);
      }
    }
    return order;
  }

  /**
   * Turn a lookup's answer into a list of addresses.
   *
   * :param addresses: [{ address, family }] from dns.lookup with all set, a list of
   *   strings, or one address as a string.
   * :return: The addresses, as strings.
   */
  static addressList(addresses) {
    if (typeof addresses === "string") {
      return [addresses];
    }
    const list = [];
    for (const entry of addresses || []) {
      list.push(typeof entry === "string" ? entry : String(entry.address));
    }
    return list;
  }

  /**
   * Drop the headers that belong to one connection: HOP_HEADERS and any header the
   * Connection header names.
   *
   * :param rawHeaders: Names and values in turn, as node:http's rawHeaders.
   * :return: The other headers, in the same form.
   */
  static endToEnd(rawHeaders) {
    const named = new Set();
    for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
      if (rawHeaders[index].toLowerCase() === "connection") {
        for (const part of rawHeaders[index + 1].split(",")) {
          named.add(part.trim().toLowerCase());
        }
      }
    }
    const kept = [];
    for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
      const name = rawHeaders[index].toLowerCase();
      if (!GuardProxy.HOP_HEADERS.includes(name) && !named.has(name)) {
        kept.push(rawHeaders[index], rawHeaders[index + 1]);
      }
    }
    return kept;
  }

  /**
   * Give http.request the socket already connected to a checked address.
   *
   * :param socket: The connected socket.
   * :return: The same socket.
   */
  static handOver(socket) {
    return socket;
  }

  /**
   * Connect to an IP address, as the default connect. No name is looked up.
   *
   * :param address: The checked IP address.
   * :param port: The port.
   * :return: The connecting socket.
   */
  static connectTo(address, port) {
    return net.connect({
      host: address,
      port: port,
    });
  }

  /**
   * Make a refusal's body.
   *
   * :param reason: Why, such as "no ticket".
   * :return: The body, such as "Refused by the Stage 1 check: no ticket."
   */
  static refusalBody(reason) {
    return `${GuardProxy.REFUSAL_BODY}${reason}.`;
  }

  /**
   * Make a whole refusal answer, headers and body.
   *
   * :param code: The status code.
   * :param reason: Why.
   * :return: The answer's text.
   */
  static refusalText(code, reason) {
    const body = GuardProxy.refusalBody(reason);
    return `HTTP/1.1 ${code} ${http.STATUS_CODES[code]}\r\nContent-Type: text/plain\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
  }

  /**
   * Write a refusal on a raw socket and end it. Bytes Chrome still sends are read and
   * dropped, so the close is clean.
   *
   * :param socket: Chrome's socket.
   * :param code: The status code.
   * :param reason: Why.
   */
  static refuseSocket(socket, code, reason) {
    if (socket.destroyed) {
      return;
    }
    socket.end(GuardProxy.refusalText(code, reason));
    socket.resume();
  }

  /**
   * Answer an http request with a refusal, with the same headers as refusalText().
   *
   * :param response: The response to Chrome.
   * :param code: The status code.
   * :param reason: Why.
   */
  static refuseResponse(response, code, reason) {
    if (response.headersSent || response.destroyed) {
      response.destroy();
      return;
    }
    const body = GuardProxy.refusalBody(reason);
    response.sendDate = false;
    response.writeHead(code, http.STATUS_CODES[code], [
      "Content-Type",
      "text/plain",
      "Connection",
      "close",
      "Content-Length",
      String(Buffer.byteLength(body)),
    ]);
    response.end(body);
  }

  /**
   * Do nothing. It listens to socket errors, which a close then handles.
   */
  static ignore() {
  }
}
