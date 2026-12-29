// Checks the content of a site's agent-manifest.json.

import { NetworkRules } from "./network_rules.mjs";
import { PublicFetch } from "./public_fetch.mjs";

/**
 * Checks the fields the spec asks a manifest to carry (§3.3).
 *
 * The spec names the networks' fields (name, front_man, hocon) but not the fields for
 * router metadata or peer policy. For those two, the check looks for the fields the
 * reference runtime reads (llm_router, allowed_peers and peer_policy). When a site has
 * neither, the page check settles it, so the file check gives REVIEW instead of failing.
 */
export class ManifestRules {
  /**
   * Hosts of public model providers that need the caller's key.
   */
  static KEYED_PROVIDERS = [
    "api.openai.com",
    "api.otari.ai",
    "eu.api.otari.ai",
    "openrouter.ai",
    "generativelanguage.googleapis.com",
    "api.anthropic.com",
    "api.groq.com",
    "api.mistral.ai",
    "api.deepseek.com",
    "api.x.ai",
    "api.together.xyz",
    "api.fireworks.ai",
    "router.huggingface.co",
  ];

  /**
   * The keys under peer_policy that some sites use to list partner origins.
   */
  static POLICY_LISTS = [
    "allow_origins",
    "allowed_origins",
    "allowed_peers",
  ];

  /**
   * A value that names a JSON or HOCON file.
   */
  static FILE_VALUE = /\.(json|hocon)$/i;

  /**
   * A path on this site, such as "/api/llm", "./llm" or "../llm", but not "//host/llm".
   */
  static SITE_PATH = /^(\/(?!\/)|\.\.?\/)/;

  /**
   * The sentence that names the fields every network entry needs.
   */
  static NEEDED_FIELDS = "Each network needs three fields (§3.3): name, front_man and hocon (the network file's location).";

  /**
   * Check the networks list and return the usable entries.
   *
   * :param manifest: The parsed manifest.
   * :param report: The Report to add findings to.
   * :return: The entries that have a name, front_man and hocon.
   */
  static networks(manifest, report) {
    const networks = manifest.networks;
    if (!Array.isArray(networks) || !networks.length) {
      report.add("manifest.networks", "fail", ManifestRules.noNetworksMessage(manifest));
      return [];
    }
    const usable = [];
    const names = new Set();
    for (let index = 0; index < networks.length; index += 1) {
      const entry = networks[index];
      const missing = ManifestRules.missingFields(entry);
      if (missing.length) {
        report.add("manifest.networks", "fail", ManifestRules.missingFieldsMessage(index, entry, missing));
        continue;
      }
      if (names.has(entry.name)) {
        report.add("manifest.networks", "fail", `Two networks are named "${entry.name}". A caller picks a network by its exact name, so names must be unique.`);
        continue;
      }
      names.add(entry.name);
      usable.push(entry);
    }
    if (usable.length) {
      const listed = [];
      for (const entry of usable) {
        listed.push(`${entry.name} (front_man ${entry.front_man}, hocon ${entry.hocon})`);
      }
      report.add("manifest.networks", "pass", `Lists ${listed.join("; ")}.`);
    }
    return usable;
  }

  /**
   * Say why the manifest has no usable networks list, and how to fix it.
   *
   * :param manifest: The parsed manifest.
   * :return: The message.
   */
  static noNetworksMessage(manifest) {
    const networks = manifest.networks;
    if (Array.isArray(networks)) {
      return "The manifest's \"networks\" list is empty, so no runtime can find a network to run. List each network with its name, front_man and hocon (§3.3).";
    }
    if (networks !== undefined) {
      return `"networks" is ${ManifestRules.kindOf(networks)}, not a list. It must be a list of entries, each with name, front_man and hocon (§3.3).`;
    }
    const files = ManifestRules.networkFileKeys(manifest);
    if (files.length) {
      return `The manifest has no "networks" list, but it names a network file under ${files.join(" and ")}. List that file under "networks", in an entry with name, front_man and hocon (§3.3).`;
    }
    return "The manifest has no \"networks\" list, so no runtime can find a network to run. List each network with its name, front_man and hocon (§3.3).";
  }

  /**
   * Find the top-level keys that point at a network file instead of a networks list.
   *
   * :param manifest: The parsed manifest.
   * :return: Each key with its value, such as '"network_graph" ("./a.network.json")'.
   */
  static networkFileKeys(manifest) {
    const found = [];
    for (const key of Object.keys(manifest)) {
      const value = manifest[key];
      if (typeof value !== "string" || !ManifestRules.FILE_VALUE.test(value.trim())) {
        continue;
      }
      // links.json and the manifest itself are never the network file.
      if (/(^|\/)(links|agent-manifest)\.json$/i.test(value.trim())) {
        continue;
      }
      // Other files, such as a $schema, count only when the key or file name says network.
      if (/network|hocon/i.test(key) || /\.network\.json$|\.hocon$/i.test(value.trim())) {
        found.push(`"${key}" ("${value}")`);
      }
    }
    return found;
  }

  /**
   * Name the kind of a JSON value for a message.
   *
   * :param value: Any JSON value.
   * :return: Words such as "an object" or "a string", or the value itself for a number or boolean.
   */
  static kindOf(value) {
    if (Array.isArray(value)) {
      return "a list";
    }
    if (value !== null && typeof value === "object") {
      return "an object";
    }
    if (typeof value === "string") {
      return "a string";
    }
    return JSON.stringify(value);
  }

  /**
   * Name the required fields a network entry lacks or gives a bad value.
   *
   * :param entry: One item of the manifest's networks list.
   * :return: The field names whose value is not a non-empty string.
   */
  static missingFields(entry) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return [
        "name",
        "front_man",
        "hocon",
      ];
    }
    const missing = [];
    for (const field of ["name", "front_man", "hocon"]) {
      if (typeof entry[field] !== "string" || !entry[field].trim()) {
        missing.push(field);
      }
    }
    return missing;
  }

  /**
   * Say what is wrong with a network entry's fields, and which keys it has instead.
   *
   * :param index: The entry's place in the networks list.
   * :param entry: The entry.
   * :param missing: The field names that missingFields found.
   * :return: The message.
   */
  static missingFieldsMessage(index, entry, missing) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return `networks[${index}] is ${ManifestRules.kindOf(entry)}, not an entry with name, front_man and hocon (§3.3).`;
    }
    const keys = Object.keys(entry);
    if (!keys.length) {
      return `networks[${index}] is an empty object. ${ManifestRules.NEEDED_FIELDS}`;
    }
    const sentences = [];
    const absent = [];
    for (const field of missing) {
      if (entry[field] === undefined) {
        absent.push(field);
      } else {
        sentences.push(ManifestRules.badValueMessage(`networks[${index}].${field}`, entry[field]));
      }
    }
    if (absent.length) {
      // The keys it has show whether the fix is a rename, such as entry_agent to front_man.
      sentences.push(`networks[${index}] has no ${ManifestRules.orList(absent)}. Its keys are ${keys.join(", ")}.`);
    }
    sentences.push(ManifestRules.NEEDED_FIELDS);
    if (absent.length) {
      sentences.push("If another key holds one of these, rename it.");
    }
    return sentences.join(" ");
  }

  /**
   * Say what is wrong with a field that is present but is not a non-empty string.
   *
   * :param path: The field's path, such as "networks[0].front_man".
   * :param value: The field's value.
   * :return: A sentence such as "networks[0].name is 5, not a string."
   */
  static badValueMessage(path, value) {
    if (typeof value === "string") {
      return `${path} is empty.`;
    }
    return `${path} is ${ManifestRules.kindOf(value)}, not a string.`;
  }

  /**
   * Join words as a plain list that ends in "or".
   *
   * :param words: The words, one or more.
   * :return: Text such as "front_man or hocon", or "name, front_man or hocon".
   */
  static orList(words) {
    if (words.length < 2) {
      return words.join("");
    }
    return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
  }

  /**
   * Check that a path runs the network on a model: the default LLM router, or a visitor's
   * key at the byok_router. Say how the site pays for inference.
   *
   * :param manifest: The parsed manifest.
   * :param report: The Report to add findings to.
   */
  static router(manifest, report) {
    const router = manifest.llm_router;
    if (router === null || typeof router !== "object" || Array.isArray(router)) {
      report.add("manifest.router", "review", "The manifest has no llm_router. The spec asks for router metadata but does not name its field, so the page check settles this: it passes when the page runs a published agent on a model, through a router off the visitor's computer.");
      return;
    }
    const byok = ManifestRules.byokRouter(router);
    if (typeof router.base_url !== "string" || !router.base_url.trim()) {
      if (byok !== null) {
        const unnamed = router.mock === true ? "The default router is a scripted mock: mock is true and there is no base_url." : "The manifest names no default router: llm_router has no base_url.";
        ManifestRules.passByok(report, byok, unnamed);
        return;
      }
      if (router.mock === true) {
        report.add("manifest.router", "review", `llm_router has no base_url and mock is true, so the manifest marks a scripted mock. ${ManifestRules.mockNote(router)}`);
        return;
      }
      report.add("manifest.router", "review", "llm_router has no base_url, so the default router is unknown. The page check settles this: it passes when the page runs a published agent on a model, with the check's key or with none.");
      return;
    }
    const problem = ManifestRules.routerUrlProblem(router.base_url, router);
    if (problem !== null) {
      if (problem.status === "warn") {
        ManifestRules.warnBrokenDefault(report, byok, problem.message);
        return;
      }
      // A default the files cannot settle is fine when a visitor's key runs the network.
      if (byok !== null) {
        ManifestRules.passByok(report, byok, problem.defaultRouter, problem.local === true);
        return;
      }
      report.add("manifest.router", problem.status, `llm_router.base_url ${problem.message}`);
      return;
    }
    report.add("manifest.router", "pass", `Default router: ${router.base_url}.`);
    const provider = ManifestRules.keyedProvider(router);
    report.add("manifest.router", "info", ManifestRules.fundingNote(router, provider));
    if (provider === null) {
      return;
    }
    if (router.mock === true) {
      report.add("manifest.router", "warn", `mock is true, but base_url is ${provider}, a provider that needs a key. The reference runtime sends mock calls with no key, so a visitor without a key gets the provider's error instead of a key prompt (§4). Set mock to false, or point base_url at a router the site pays for (publisher_funded).`);
      return;
    }
    if (router.publisher_funded === true) {
      report.add("manifest.router", "warn", `publisher_funded is true, but base_url is ${provider}, a provider that needs a key. The reference runtime sends a publisher-funded router no key, so the provider refuses the call and the visitor sees its error. Point base_url at an endpoint the site runs that adds the site's key (§4).`);
    }
  }

  /**
   * Say what is wrong with a router URL, if anything. A same-site path is fine (§4), and
   * the page check settles a model server on the visitor's computer or inference in the
   * browser (§1.2).
   *
   * :param value: The router URL from the manifest.
   * :param router: The manifest's llm_router, for mock and byok_router.
   * :return: null when the URL is usable, otherwise status and message. The status is
   *   "warn" for a URL browsers cannot call, and "review" for a default the files cannot
   *   settle. A review also has defaultRouter, a sentence that says what the default is,
   *   and local, true for a model server on the visitor's own computer.
   */
  static routerUrlProblem(value, router) {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      return null;
    }
    let url = null;
    try {
      url = new URL(value);
    } catch (error) {
      return {
        status: "warn",
        message: `"${value}" is not a URL.`,
      };
    }
    const web = url.protocol === "http:" || url.protocol === "https:";
    if (web && PublicFetch.isLoopback(url)) {
      return {
        status: "review",
        message: `is "${value}", a model server on the visitor's own computer, such as Ollama. The spec allows local model servers (§1.2), but most visitors run none, so the page check passes this only when the page runs the network through a router off the visitor's computer, such as with a visitor's key.`,
        defaultRouter: `The default router, "${value}", is on the visitor's own computer.`,
        local: true,
      };
    }
    if (url.protocol === "https:") {
      return null;
    }
    if (url.protocol === "http:") {
      return {
        status: "warn",
        message: `"${value}" does not use https, so browsers refuse to call it from an https page.`,
      };
    }
    if (router.mock === true) {
      return {
        status: "review",
        message: `is "${value}" and mock is true, so the manifest marks a scripted mock. ${ManifestRules.mockNote(router)}`,
        defaultRouter: `The default router, "${value}", is a scripted mock: mock is true.`,
      };
    }
    return {
      status: "review",
      message: `is "${value}", not an http(s) router. The spec allows inference in the browser (§1.2), but the check can't tell a model in the browser from a script, so the page check passes this only when a visitor's key runs the network through a router it can see. Offer a key field.`,
      defaultRouter: `The default router is "${value}", not an http(s) router.`,
    };
  }

  /**
   * Return the byok_router that a visitor's key would use, when it is one a browser can call.
   *
   * :param router: The manifest's llm_router.
   * :return: An https URL on a host other than the visitor's own computer, or a path on
   *   this site that starts with "/", "./" or "../". Otherwise null.
   */
  static byokRouter(router) {
    if (typeof router.byok_router !== "string") {
      return null;
    }
    const value = router.byok_router.trim();
    if (ManifestRules.SITE_PATH.test(value)) {
      return value;
    }
    let url = null;
    try {
      url = new URL(value);
    } catch (error) {
      return null;
    }
    // Browsers refuse http from an https page, and no router waits on a visitor's computer.
    if (url.protocol !== "https:" || PublicFetch.isLoopback(url)) {
      return null;
    }
    return value;
  }

  /**
   * Pass a router whose default the files cannot settle, since a visitor's key runs the
   * network on a model (§4).
   *
   * :param report: The Report to add findings to.
   * :param byok: The byok_router.
   * :param defaultRouter: A sentence that says what the default router is.
   * :param local: True when the default is a model server on the visitor's own computer.
   */
  static passByok(report, byok, defaultRouter, local) {
    report.add("manifest.router", "pass", `BYOK router: ${byok}.`);
    // A site cannot count on visitors running a model server, so most of them need a key.
    if (local) {
      report.add("manifest.router", "warn", `${defaultRouter} Most visitors don't run a model server, so they need their own key, at the byok_router or at the router of the key's provider (§1.2, §4).`);
      return;
    }
    report.add("manifest.router", "info", `${defaultRouter} A visitor's own key runs the network on a model, at the byok_router or at the router of the key's provider, so the page check tests the site with a key (§4).`);
  }

  /**
   * Warn about a default router that browsers cannot call. A visitor's own key still runs
   * the network, at the byok_router or at the router of the key's provider (§4).
   *
   * :param report: The Report to add findings to.
   * :param byok: The byok_router, or null when there is none a browser can call.
   * :param message: What is wrong with base_url.
   */
  static warnBrokenDefault(report, byok, message) {
    if (byok !== null) {
      report.add("manifest.router", "pass", `BYOK router: ${byok}.`);
    }
    const where = byok !== null ? "at the byok_router" : "at the router of the key's provider";
    report.add("manifest.router", "warn", `llm_router.base_url ${message} A visitor's own key still runs the network ${where}, so the page check tests the site with a key (§4).`);
  }

  /**
   * Say how a page with a scripted mock router can still reach a model.
   *
   * :param router: The manifest's llm_router.
   * :return: Two sentences for the report.
   */
  static mockNote(router) {
    const byok = typeof router.byok_router === "string" ? router.byok_router.trim() : "";
    const way = byok ? `such as a visitor key at the byok_router "${byok}"` : "such as a visitor key at a byok_router, which this manifest does not name";
    return `The page answers from a script unless it offers another way to reach a model, ${way}. The page check passes this only when a visitor's key runs the network through a router it can see (§6).`;
  }

  /**
   * Find the public provider that needs a key, when the router points at one.
   *
   * :param router: The manifest's llm_router.
   * :return: The provider's host, or null when base_url's host is not a keyed provider.
   */
  static keyedProvider(router) {
    let url = null;
    try {
      url = new URL(router.base_url);
    } catch (error) {
      return null;
    }
    const host = url.hostname.toLowerCase();
    return ManifestRules.KEYED_PROVIDERS.includes(host) ? host : null;
  }

  /**
   * Describe who pays for the default model.
   *
   * :param router: The manifest's llm_router.
   * :param provider: The host of the keyed provider that base_url points at, or null.
   * :return: One or two sentences for the report.
   */
  static fundingNote(router, provider) {
    if (router.mock === true) {
      const noKey = "mock is true, so the reference runtime calls the default router with no key.";
      // A keyed provider gets a warning that it needs a key, so the note says no more.
      if (provider !== null) {
        return noKey;
      }
      // Organizers allow a "mock" router that forwards to a real model the site pays for.
      return `${noKey} That router may answer from a script or forward to a model the site pays for.`;
    }
    if (router.publisher_funded === true) {
      // A keyed provider refuses a call with no key, so the note does not say a visitor needs none.
      if (provider !== null) {
        return "publisher_funded is true, so the reference runtime calls the default router with no key and does not ask the visitor for one.";
      }
      return "The site pays for the default model (publisher_funded), so a visitor needs no key.";
    }
    return "Neither publisher_funded nor mock is set, so the reference runtime asks the visitor for their own key before it calls the default router.";
  }

  /**
   * Check that the manifest states which partner origins the site may contact.
   *
   * :param manifest: The parsed manifest.
   * :param report: The Report to add findings to.
   */
  static peerPolicy(manifest, report) {
    const peers = manifest.allowed_peers;
    const policyKey = manifest.peer_policy ? "peer_policy" : "web_policy";
    const policy = manifest.peer_policy || manifest.web_policy;
    const hasPeers = Array.isArray(peers);
    const hasPolicy = policy !== null && typeof policy === "object" && !Array.isArray(policy);
    if (!hasPeers && !hasPolicy) {
      report.add("manifest.peer_policy", "review", "The manifest has no allowed_peers or peer_policy. The spec asks for a peer policy but does not name its field. The page check settles this: it passes once the page is checked, and page.partner warns about any partner contact before the visitor agrees.");
      return;
    }
    let count = 0;
    if (hasPeers) {
      for (const peer of peers) {
        if (ManifestRules.originOf(peer) === null) {
          report.add("manifest.peer_policy", "warn", `allowed_peers has ${NetworkRules.show(peer)}, which is not an origin such as https://partner.example. The reference runtime never matches it.`);
        } else {
          count += 1;
        }
      }
    }
    if (hasPolicy && policy.mode === "open") {
      report.add("manifest.peer_policy", "pass", "peer_policy is open: any http(s) partner except deny_origins, after the visitor agrees.");
      return;
    }
    if (hasPolicy && count === 0) {
      const unread = ManifestRules.unreadPolicy(policy, policyKey);
      if (unread.length) {
        // Not "closed": the site meant to allow partners, in fields the reference runtime skips.
        report.add("manifest.peer_policy", "pass", `The manifest has ${unread.join(" and ")} but no origin in the top-level allowed_peers. The reference runtime reads partner origins only from the top-level allowed_peers, and ignores ${policyKey} unless its mode is "open".`);
        return;
      }
    }
    if (count) {
      report.add("manifest.peer_policy", "pass", `allowed_peers lists ${count} partner origin${count === 1 ? "" : "s"}.`);
      return;
    }
    if (hasPeers && peers.length) {
      report.add("manifest.peer_policy", "pass", "allowed_peers lists no partner origin that the reference runtime can match, so the reference runtime allows no partner from this list.");
      return;
    }
    // With no origin listed, the reference runtime allows the origin a named link resolves
    // to, whether the link is bound or the visitor enters its address.
    report.add("manifest.peer_policy", "pass", "The manifest lists no partner origin, so the reference runtime calls a partner only through a named link: at the address bound to it, or one the visitor enters.");
  }

  /**
   * Name the parts of a peer policy that the reference runtime does not read.
   *
   * :param policy: The manifest's peer_policy (or web_policy).
   * :param policyKey: The policy's key in the manifest.
   * :return: Parts such as 'peer_policy.allowed_origins' or 'peer_policy.mode "consent"'.
   */
  static unreadPolicy(policy, policyKey) {
    const parts = [];
    for (const key of ManifestRules.POLICY_LISTS) {
      if (Array.isArray(policy[key]) && policy[key].length) {
        parts.push(`${policyKey}.${key}`);
      }
    }
    if (typeof policy.mode === "string" && policy.mode !== "open" && policy.mode !== "closed") {
      parts.push(`${policyKey}.mode "${policy.mode}"`);
    }
    return parts;
  }

  /**
   * Return the origin of a URL string.
   *
   * :param value: A string that should be an http(s) origin.
   * :return: The origin, or null when the value is not an http(s) URL or has a wildcard host.
   */
  static originOf(value) {
    if (typeof value !== "string") {
      return null;
    }
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return null;
      }
      // A host such as *.github.io never equals a real origin, so the reference runtime never matches it.
      if (url.hostname.includes("*")) {
        return null;
      }
      return url.origin;
    } catch (error) {
      return null;
    }
  }
}
