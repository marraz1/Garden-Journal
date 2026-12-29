// Holds the runner's provider keys, the provider table, the check's fake keys and the swap.

import { randomBytes } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Keeps the runner's keys and everything the page check knows about model providers.
 *
 * The keys come from CONFORMANCE_<PROVIDER>_API_KEY variables, read once. They stay in a
 * private map, so no report, log or JSON copy of the vault can show them. A value with a
 * space or a control character inside is refused, since Chrome would refuse such a header
 * in the middle of the real request.
 *
 * It also makes the fake keys the check types into pages, finds them in requests, and swaps
 * the real key in for the one real request: only at a provider's exact model address, only
 * in the provider's own key places, never in the body. The last scan looks for the real keys
 * in every file a run wrote.
 */
export class KeyVault {
  /**
   * Lower-case letters and digits, for fake keys.
   */
  static LOWER_DIGITS = "abcdefghijklmnopqrstuvwxyz0123456789";

  /**
   * Letters of both cases and digits, for fake keys.
   */
  static MIXED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  /**
   * Hexadecimal digits, for fake keys.
   */
  static HEX = "0123456789abcdef";

  /**
   * The mark every fake key carries right after its provider's prefix.
   */
  static FAKE_MARK = "stage1";

  /**
   * The providers whose fake keys the check tries, in order, when the first one runs nothing.
   */
  static FAKE_ORDER = ["otari", "openai", "openrouter", "gemini", "anthropic", "huggingface", "groq"];

  /**
   * The known model providers. The hosts are the file check's KEYED_PROVIDERS.
   */
  static PROVIDERS = KeyVault.frozen([
    {
      id: "otari",
      name: "Otari",
      origin: "https://api.otari.ai",
      variable: "CONFORMANCE_OTARI_API_KEY",
      fakePrefix: "otk_",
      fakeBodyLength: 32,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/api\/v1\/chat\/completions$/, /^\/api\/v1\/responses$/],
      modelsPath: "/api/v1/models",
      chatPath: "/api/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: "alibaba/qwen3.8-flash",
      panelModel: "alibaba/qwen3.8-flash",
      capField: "max_tokens",
    },
    {
      id: "otari_eu",
      name: "Otari EU",
      origin: "https://eu.api.otari.ai",
      variable: "CONFORMANCE_OTARI_EU_API_KEY",
      fakePrefix: "otk_v1_eu_",
      fakeBodyLength: 32,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/api\/v1\/chat\/completions$/, /^\/api\/v1\/responses$/],
      modelsPath: "/api/v1/models",
      chatPath: "/api/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: "alibaba/qwen3.8-flash",
      panelModel: "alibaba/qwen3.8-flash",
      capField: "max_tokens",
    },
    {
      id: "openai",
      name: "OpenAI",
      origin: "https://api.openai.com",
      variable: "CONFORMANCE_OPENAI_API_KEY",
      fakePrefix: "sk-proj-",
      fakeBodyLength: 48,
      fakeAlphabet: KeyVault.MIXED,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/v1\/chat\/completions$/, /^\/v1\/responses$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: "gpt-5.5",
      panelModel: "gpt-5.5",
      capField: "max_completion_tokens",
    },
    {
      id: "openrouter",
      name: "OpenRouter",
      origin: "https://openrouter.ai",
      variable: "CONFORMANCE_OPENROUTER_API_KEY",
      fakePrefix: "sk-or-v1-",
      fakeBodyLength: 64,
      fakeAlphabet: KeyVault.HEX,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/api\/v1\/chat\/completions$/, /^\/api\/v1\/responses$/],
      modelsPath: "/api/v1/models",
      chatPath: "/api/v1/chat/completions",
      controlFormat: "openai-chat",
      // The paid route of the panel's model: the free one is rate-limited, and a 429 there
      // says nothing about the key.
      testModel: "google/gemma-4-31b-it",
      panelModel: "google/gemma-4-31b-it:free",
      capField: "max_tokens",
    },
    {
      id: "gemini",
      name: "Gemini",
      origin: "https://generativelanguage.googleapis.com",
      variable: "CONFORMANCE_GEMINI_API_KEY",
      fakePrefix: "AIza",
      fakeBodyLength: 35,
      fakeAlphabet: KeyVault.MIXED,
      keyPlaces: ["bearer", "x-goog-api-key", "url-key"],
      modelPaths: [
        /^\/v1(?:beta)?\/openai\/chat\/completions$/,
        /^\/v1(?:beta)?\/models\/[^/]+:generateContent$/,
        /^\/v1(?:beta)?\/models\/[^/]+:streamGenerateContent$/,
      ],
      modelsPath: "/v1beta/openai/models",
      chatPath: "/v1beta/openai/chat/completions",
      controlFormat: "openai-chat",
      testModel: "models/gemini-3.8-flash",
      panelModel: "models/gemini-3.8-flash",
      capField: "max_tokens",
    },
    {
      id: "anthropic",
      name: "Anthropic",
      origin: "https://api.anthropic.com",
      variable: "CONFORMANCE_ANTHROPIC_API_KEY",
      fakePrefix: "sk-ant-",
      fakeBodyLength: 86,
      fakeAlphabet: KeyVault.MIXED,
      keyPlaces: ["x-api-key", "bearer"],
      modelPaths: [/^\/v1\/messages$/, /^\/v1\/chat\/completions$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/messages",
      controlFormat: "anthropic",
      testModel: "claude-sonnet-4-6",
      panelModel: "claude-sonnet-4-6",
      capField: "max_tokens",
    },
    {
      id: "huggingface",
      name: "Hugging Face",
      origin: "https://router.huggingface.co",
      variable: "CONFORMANCE_HF_API_KEY",
      fakePrefix: "hf_",
      fakeBodyLength: 34,
      fakeAlphabet: KeyVault.MIXED,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/v1\/chat\/completions$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
    {
      id: "groq",
      name: "Groq",
      origin: "https://api.groq.com",
      variable: "CONFORMANCE_GROQ_API_KEY",
      fakePrefix: "gsk_",
      fakeBodyLength: 52,
      fakeAlphabet: KeyVault.MIXED,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/openai\/v1\/chat\/completions$/, /^\/openai\/v1\/responses$/],
      modelsPath: "/openai/v1/models",
      chatPath: "/openai/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: "openai/gpt-oss-120b",
      panelModel: "openai/gpt-oss-120b",
      capField: "max_tokens",
    },
    {
      id: "mistral",
      name: "Mistral",
      origin: "https://api.mistral.ai",
      variable: "CONFORMANCE_MISTRAL_API_KEY",
      fakePrefix: null,
      fakeBodyLength: 46,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/v1\/chat\/completions$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
    {
      id: "deepseek",
      name: "DeepSeek",
      origin: "https://api.deepseek.com",
      variable: "CONFORMANCE_DEEPSEEK_API_KEY",
      fakePrefix: null,
      fakeBodyLength: 46,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/chat\/completions$/, /^\/v1\/chat\/completions$/],
      modelsPath: "/models",
      chatPath: "/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
    {
      id: "xai",
      name: "xAI",
      origin: "https://api.x.ai",
      variable: "CONFORMANCE_XAI_API_KEY",
      fakePrefix: null,
      fakeBodyLength: 46,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/v1\/chat\/completions$/, /^\/v1\/responses$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
    {
      id: "together",
      name: "Together",
      origin: "https://api.together.xyz",
      variable: "CONFORMANCE_TOGETHER_API_KEY",
      fakePrefix: null,
      fakeBodyLength: 46,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/v1\/chat\/completions$/],
      modelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
    {
      id: "fireworks",
      name: "Fireworks",
      origin: "https://api.fireworks.ai",
      variable: "CONFORMANCE_FIREWORKS_API_KEY",
      fakePrefix: null,
      fakeBodyLength: 46,
      fakeAlphabet: KeyVault.LOWER_DIGITS,
      keyPlaces: ["bearer"],
      modelPaths: [/^\/inference\/v1\/chat\/completions$/],
      modelsPath: "/inference/v1/models",
      chatPath: "/inference/v1/chat/completions",
      controlFormat: "openai-chat",
      testModel: null,
      panelModel: null,
      capField: "max_tokens",
    },
  ]);

  /**
   * The problem status() names for a value that holds a space or a control character.
   */
  static PROBLEM = "has spaces or control characters";

  /**
   * A space (of any kind) or a control character, which no usable key holds.
   */
  static BAD_KEY = /[\s\u0000-\u001f\u007f-\u009f]/;

  /**
   * What mask() writes in place of a real key.
   */
  static MASK = "<runner key>";

  /**
   * How many random characters a cut fake key must keep, after its prefix and mark, to
   * still count as the fake key. Fewer could match text that is not the key.
   */
  static MIN_CUT_RANDOM = 8;

  /**
   * The headers that hold each key place.
   */
  static PLACE_HEADERS = {
    bearer: "authorization",
    "x-api-key": "x-api-key",
    "x-goog-api-key": "x-goog-api-key",
  };

  /**
   * The headers credentialOf() reads after Authorization, in order.
   */
  static CREDENTIAL_HEADERS = ["x-api-key", "x-goog-api-key", "api-key"];

  /**
   * The most files one scan reads, so a huge folder cannot stall the end of a run.
   */
  static MAX_SCAN_FILES = 100000;

  /**
   * The runner's accepted keys, by provider id. Private, so no copy of the vault shows them.
   */
  #keys = new Map();

  /**
   * The problem with each refused value, by provider id.
   */
  #problems = new Map();

  /**
   * Every encoding of every accepted key, longest first, for mask().
   */
  #needles = [];

  /**
   * Read each provider's variable once.
   *
   * :param env: The environment, such as process.env.
   * :param providers: The provider table, KeyVault.PROVIDERS unless a test adds a stand-in.
   */
  constructor(env = process.env, providers = KeyVault.PROVIDERS) {
    this.providers = providers;
    for (const entry of providers) {
      const raw = env ? env[entry.variable] : undefined;
      if (typeof raw !== "string") {
        continue;
      }
      // Only spaces are trimmed: a CR left by a Windows .env file must be refused, since
      // Chrome refuses such a header in the middle of the real request.
      const value = raw.replace(/^ +| +$/g, "");
      if (value === "") {
        continue;
      }
      if (KeyVault.BAD_KEY.test(value)) {
        this.#problems.set(entry.id, KeyVault.PROBLEM);
        continue;
      }
      this.#keys.set(entry.id, value);
    }
    const needles = [];
    for (const value of this.#keys.values()) {
      for (const needle of KeyVault.needles(value)) {
        needles.push(needle.text);
      }
    }
    needles.sort(KeyVault.longerFirst);
    this.#needles = needles;
  }

  /**
   * Freeze the provider table, its entries and their lists, so no caller changes them.
   *
   * :param entries: The provider entries.
   * :return: The frozen list.
   */
  static frozen(entries) {
    for (const entry of entries) {
      Object.freeze(entry.keyPlaces);
      Object.freeze(entry.modelPaths);
      Object.freeze(entry);
    }
    return Object.freeze(entries);
  }

  /**
   * Order texts from the longest to the shortest.
   *
   * :param first: One text.
   * :param second: Another text.
   * :return: A negative number when first is longer.
   */
  static longerFirst(first, second) {
    return second.length - first.length;
  }

  /**
   * Say which keys are set, never what they are.
   *
   * :return: One row per provider, in table order: provider (id), name, variable, set, and
   *   problem (null, or why the value was refused).
   */
  status() {
    const rows = [];
    for (const entry of this.providers) {
      rows.push({
        provider: entry.id,
        name: entry.name,
        variable: entry.variable,
        set: this.#keys.has(entry.id),
        problem: this.#problems.has(entry.id) ? this.#problems.get(entry.id) : null,
      });
    }
    return rows;
  }

  /**
   * Say whether the runner's key for a provider is set and accepted.
   *
   * :param id: The provider id.
   * :return: True when it is.
   */
  has(id) {
    return this.#keys.has(id);
  }

  /**
   * Give the runner's key for a provider. Only RealExchange calls this.
   *
   * :param id: The provider id.
   * :return: The key, or null when it is not set or was refused.
   */
  realKey(id) {
    return this.#keys.has(id) ? this.#keys.get(id) : null;
  }

  /**
   * List every accepted key, for the last scan and for mask().
   *
   * :return: The keys.
   */
  realKeys() {
    return Array.from(this.#keys.values());
  }

  /**
   * Find a provider's entry by its id.
   *
   * :param id: The provider id, such as "otari".
   * :return: The ProviderEntry, or null.
   */
  provider(id) {
    for (const entry of this.providers) {
      if (entry.id === id) {
        return entry;
      }
    }
    return null;
  }

  /**
   * Find the provider an origin belongs to.
   *
   * :param origin: An origin or a full URL.
   * :return: The ProviderEntry, or null when the origin is not a known provider's.
   */
  providerForOrigin(origin) {
    const wanted = KeyVault.originOf(origin);
    if (wanted === null) {
      return null;
    }
    for (const entry of this.providers) {
      if (KeyVault.originOf(entry.origin) === wanted) {
        return entry;
      }
    }
    return null;
  }

  /**
   * List the providers' origins, in table order.
   *
   * :return: The origins.
   */
  providerOrigins() {
    const origins = [];
    for (const entry of this.providers) {
      origins.push(entry.origin);
    }
    return origins;
  }

  /**
   * List the models the reference panel fills in for a recognized key, written exactly as
   * the panel writes them. They are part of the local /models answer.
   *
   * :return: Every non-null panelModel, in table order, each once.
   */
  panelModels() {
    const models = [];
    for (const entry of this.providers) {
      if (typeof entry.panelModel === "string" && !models.includes(entry.panelModel)) {
        models.push(entry.panelModel);
      }
    }
    return models;
  }

  /**
   * Say whether a URL is one of a provider's exact model addresses: the provider's own
   * origin and a model path, compared exactly as sent. The query does not matter.
   *
   * :param provider: The ProviderEntry, or its id.
   * :param url: The request's URL.
   * :return: True when the real key may go there.
   */
  isModelAddress(provider, url) {
    const entry = typeof provider === "string" ? this.provider(provider) : provider;
    if (!entry || typeof url !== "string") {
      return false;
    }
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch (error) {
      return false;
    }
    if (parsed.origin !== KeyVault.originOf(entry.origin)) {
      return false;
    }
    for (const pattern of entry.modelPaths) {
      if (pattern.test(parsed.pathname)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Make a new fake key for a provider: its prefix, the mark "stage1", then random
   * characters, so it is shaped like a real key but never works.
   *
   * :param id: The provider id.
   * :return: The fake key, different on every call.
   * :raises Error: When the provider is unknown.
   */
  fakeKey(id) {
    const entry = this.provider(id);
    if (entry === null) {
      throw new Error(`Unknown provider: ${id}`);
    }
    const prefix = typeof entry.fakePrefix === "string" ? entry.fakePrefix : "";
    const count = Math.max(entry.fakeBodyLength - KeyVault.FAKE_MARK.length, 0);
    return `${prefix}${KeyVault.FAKE_MARK}${KeyVault.randomText(count, entry.fakeAlphabet)}`;
  }

  /**
   * Draw random characters from an alphabet without bias.
   *
   * :param count: How many characters.
   * :param alphabet: The characters to draw from.
   * :return: The random text.
   */
  static randomText(count, alphabet) {
    // Bytes at or above the last whole multiple of the alphabet's size are skipped, so
    // every character is equally likely.
    const limit = 256 - (256 % alphabet.length);
    let text = "";
    while (text.length < count) {
      const bytes = randomBytes(count * 2 + 16);
      for (const byte of bytes) {
        if (byte < limit && text.length < count) {
          text += alphabet[byte % alphabet.length];
        }
      }
    }
    return text;
  }

  /**
   * Choose the site's path and the order of fake keys from its manifest's router.
   *
   * :param router: RouterFacts: baseUrlAbsolute, byokRouterAbsolute, mock and
   *   publisherFunded.
   * :return: {path: "key" or "no-key", first: the provider id the manifest names or null,
   *   order: the provider ids to try fake keys for, in order}.
   */
  planPath(router) {
    const given = router && typeof router === "object" ? router : {};
    const base = this.providerForOrigin(given.baseUrlAbsolute);
    const byok = this.providerForOrigin(given.byokRouterAbsolute);
    const baseIsUrl = KeyVault.originOf(given.baseUrlAbsolute) !== null;
    if (given.publisherFunded === true && given.mock !== true && baseIsUrl && base === null) {
      return {
        path: "no-key",
        first: byok === null ? null : byok.id,
        order: this.orderFor(byok === null ? null : byok.id),
      };
    }
    const named = base !== null ? base : byok;
    return {
      path: "key",
      first: named === null ? null : named.id,
      order: this.orderFor(named === null ? null : named.id),
    };
  }

  /**
   * Work out which runner key a site's real request would use, so a key that is set but
   * broken can stop the run before the page check. The batch and a single site's run both
   * use this.
   *
   * A provider the manifest names needs its key. On the no-key path that is the BYOK
   * router's provider, since the page check falls back to it when the site's own router
   * fails. A router at a server the check doesn't know needs none, since that server only
   * gets the fake key. With no router named, the page check types fake keys in order, so
   * the first provider in that order whose key is set is the one it needs.
   *
   * :param router: The file check's RouterFacts.
   * :return: {need, provider}: need is "none", "one" (provider is its id) or "any" (no
   *   router named and no key in the fake-key order is set).
   */
  neededKey(router) {
    const plan = this.planPath(router);
    if (plan.first !== null) {
      return {
        need: "one",
        provider: plan.first,
      };
    }
    const given = router && typeof router === "object" ? router : {};
    if (plan.path === "no-key" || KeyVault.originOf(given.baseUrlAbsolute) !== null || KeyVault.originOf(given.byokRouterAbsolute) !== null) {
      return {
        need: "none",
        provider: null,
      };
    }
    for (const id of plan.order) {
      if (this.has(id)) {
        return {
          need: "one",
          provider: id,
        };
      }
    }
    return {
      need: "any",
      provider: null,
    };
  }

  /**
   * Give the order of fake keys for a site. The provider the manifest names comes first.
   * Then come the providers whose keys the runner set, so a team with one provider's key
   * can still check a site where visitors choose, then the rest; each group keeps
   * FAKE_ORDER.
   *
   * :param first: The provider id the manifest names, or null.
   * :return: The order.
   */
  orderFor(first) {
    const keyed = first === null ? [] : [first];
    const others = [];
    for (const id of KeyVault.FAKE_ORDER) {
      if (id === first) {
        continue;
      }
      if (this.has(id)) {
        keyed.push(id);
      } else {
        others.push(id);
      }
    }
    return keyed.concat(others);
  }

  /**
   * Find every place a request carries the fake key: its URL, any header (the Cookie header
   * is its own place), or its body, written raw, URL-encoded or in base64.
   *
   * :param record: The RequestRecord, with url, headers and body.
   * :param fake: The visit's fake key, or null.
   * :return: KeyPlace entries {place, name, encoding}, in the order url, headers, body.
   */
  findFake(record, fake) {
    if (!record || typeof fake !== "string" || fake === "") {
      return [];
    }
    const needles = KeyVault.needles(fake);
    const places = [];
    const url = typeof record.url === "string" ? record.url : "";
    for (const encoding of KeyVault.foundEncodings(url, needles)) {
      places.push({
        place: "url",
        name: KeyVault.queryNameHolding(url, needles),
        encoding: encoding,
      });
    }
    const headers = record.headers && typeof record.headers === "object" ? record.headers : {};
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      const text = String(value);
      for (const encoding of KeyVault.foundEncodings(text, needles)) {
        places.push({
          place: lower === "cookie" ? "cookie" : "header",
          name: lower === "cookie" ? KeyVault.cookieHolding(text, needles) : lower,
          encoding: encoding,
        });
      }
    }
    if (typeof record.body === "string") {
      for (const encoding of KeyVault.foundEncodings(record.body, needles)) {
        places.push({
          place: "body",
          name: null,
          encoding: encoding,
        });
      }
    }
    return places;
  }

  /**
   * Find the fake key in one text, such as a WebSocket frame the page sent.
   *
   * :param text: The text.
   * :param fake: The visit's fake key, or null.
   * :param place: The place to name in each entry.
   * :param name: The name to give each entry, or null.
   * :return: KeyPlace entries, one per encoding found.
   */
  findFakeIn(text, fake, place = "ws-frame", name = null) {
    if (typeof text !== "string" || typeof fake !== "string" || fake === "") {
      return [];
    }
    const places = [];
    for (const encoding of KeyVault.foundEncodings(text, KeyVault.needles(fake))) {
      places.push({
        place: place,
        name: name,
        encoding: encoding,
      });
    }
    return places;
  }

  /**
   * Find the credential a request sends in one of the usual key places.
   *
   * :param record: The RequestRecord.
   * :return: {place, value}: "bearer", "x-api-key", "x-goog-api-key", "api-key" or
   *   "url-key", and the value, or null when there is none.
   */
  credentialOf(record) {
    if (!record) {
      return null;
    }
    const authorization = KeyVault.headerOf(record.headers, "authorization");
    if (authorization !== null) {
      const match = /^\s*bearer\s+(.+?)\s*$/i.exec(authorization);
      if (match !== null) {
        return {
          place: "bearer",
          value: match[1],
        };
      }
    }
    for (const name of KeyVault.CREDENTIAL_HEADERS) {
      const value = KeyVault.headerOf(record.headers, name);
      if (value !== null && value.trim() !== "") {
        return {
          place: name,
          value: value.trim(),
        };
      }
    }
    const key = KeyVault.queryValue(record.url, "key");
    if (key !== null && key !== "") {
      return {
        place: "url-key",
        value: key,
      };
    }
    return null;
  }

  /**
   * Find the first of a provider's key places that holds the fake key, whole or cut short.
   * A whole copy anywhere wins over a cut one.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key.
   * :param provider: The ProviderEntry, or its id.
   * :return: {place, name, whole, cut, damaged}: the key place, the header or parameter
   *   name, whether the whole key is there, the length of the key's start that is there
   *   when it is cut, and whether the page changed the key value; or null.
   */
  keyPlace(record, fake, provider) {
    const entry = typeof provider === "string" ? this.provider(provider) : provider;
    if (!record || !entry || typeof fake !== "string" || fake === "") {
      return null;
    }
    const held = this.heldPlaces(record, fake, entry);
    for (const found of held) {
      if (found.whole) {
        return found;
      }
    }
    return held.length ? held[0] : null;
  }

  /**
   * List every one of a provider's key places that holds the fake key, whole or cut
   * short, in the provider's order.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key.
   * :param provider: The ProviderEntry, or its id.
   * :return: [{place, name, whole, cut, damaged}], as keyPlace() gives one.
   */
  heldPlaces(record, fake, provider) {
    const entry = typeof provider === "string" ? this.provider(provider) : provider;
    const held = [];
    if (!record || !entry || typeof fake !== "string" || fake === "") {
      return held;
    }
    for (const place of entry.keyPlaces) {
      const found = KeyVault.placeValue(record, place);
      if (found === null) {
        continue;
      }
      if (found.value.includes(fake)) {
        held.push({
          place: place,
          name: found.name,
          whole: true,
          cut: null,
          damaged: KeyVault.isDamaged(place, found.value, fake),
        });
        continue;
      }
      const cut = KeyVault.cutOf(found.value, fake, entry);
      if (cut !== null) {
        held.push({
          place: place,
          name: found.name,
          whole: false,
          cut: cut,
          damaged: true,
        });
      }
    }
    return held;
  }

  /**
   * Say whether the page changed the fake key in any key place of the provider that holds
   * it. The swap changes every such place, so any change reaches the provider.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key.
   * :param provider: The ProviderEntry, or its id.
   * :return: True when one place holds a changed key.
   */
  keyDamaged(record, fake, provider) {
    for (const found of this.heldPlaces(record, fake, provider)) {
      if (found.damaged) {
        return true;
      }
    }
    return false;
  }

  /**
   * Put the real key where the page put the fake key, for the one real request: in every
   * key place of the provider that holds it, and only at an exact model address, so a page
   * that sends the key twice sends the real key twice. Header names and the body never
   * change, and a change the page made to the key is kept around the real key, so the
   * provider sees what the page would do to a visitor's key.
   *
   * :param record: The RequestRecord.
   * :param fake: The visit's fake key.
   * :param provider: The ProviderEntry, or its id.
   * :param real: The runner's key.
   * :return: {headers, url, damaged}: headers (a copy with the key values changed) when a
   *   header place held the key, url when the url-key place did, and damaged when the page
   *   changed the key in any place; or null when the address is not a model address or no
   *   key place holds the fake key.
   */
  swap(record, fake, provider, real) {
    const entry = typeof provider === "string" ? this.provider(provider) : provider;
    if (!record || !entry || typeof real !== "string" || real === "") {
      return null;
    }
    if (!this.isModelAddress(entry, record.url)) {
      return null;
    }
    const held = this.heldPlaces(record, fake, entry);
    if (!held.length) {
      return null;
    }
    const swapped = {
      damaged: false,
    };
    const changes = new Map();
    for (const found of held) {
      const from = found.whole ? fake : fake.slice(0, found.cut);
      // A cut key stays cut: the provider gets the same start of the real key, never all of it.
      const to = found.whole ? real : real.slice(0, Math.max(Math.min(found.cut, real.length - 1), 0));
      if (found.damaged) {
        swapped.damaged = true;
      }
      if (found.place === "url-key") {
        swapped.url = KeyVault.swapQueryKey(record.url, from, to);
      } else {
        changes.set(found.name, {
          from: from,
          to: to,
        });
      }
    }
    if (changes.size) {
      const headers = {};
      for (const [name, value] of Object.entries(record.headers || {})) {
        const change = changes.get(name.toLowerCase());
        headers[name] = change === undefined ? value : String(value).split(change.from).join(change.to);
      }
      swapped.headers = headers;
    }
    return swapped;
  }

  /**
   * Find the files whose bytes hold any of the keys, raw, URL-encoded or in base64. A folder
   * is searched with everything in it; links are never followed.
   *
   * :param paths: The files or folders to search.
   * :param keys: The keys, such as vault.realKeys(), or a KeyVault.
   * :return: The paths of the files that hold a key.
   */
  static async scanFiles(paths, keys) {
    const needles = KeyVault.byteNeedles(keys);
    if (needles.length === 0) {
      return [];
    }
    const files = await KeyVault.listFiles(paths);
    const found = [];
    for (const file of files) {
      let data = null;
      try {
        data = await readFile(file);
      } catch (error) {
        continue;
      }
      if (KeyVault.holdsAny(data, needles)) {
        found.push(file);
      }
    }
    return found;
  }

  /**
   * Find the files that hold any of the keys, as scanFiles() does, and delete each one. It
   * works synchronously, for a signal hook that runs while the process is ending.
   *
   * :param paths: The files or folders to search.
   * :param keys: The keys, or a KeyVault.
   * :return: The paths of the files that held a key (each one deleted).
   */
  static scanFilesSync(paths, keys) {
    const needles = KeyVault.byteNeedles(keys);
    if (needles.length === 0) {
      return [];
    }
    const found = [];
    for (const file of KeyVault.listFilesSync(paths)) {
      let data = null;
      try {
        data = readFileSync(file);
      } catch (error) {
        continue;
      }
      if (KeyVault.holdsAny(data, needles)) {
        found.push(file);
        try {
          rmSync(file, {
            force: true,
          });
        } catch (error) {
          // The caller still names the file, so a failed delete is not hidden.
        }
      }
    }
    return found;
  }

  /**
   * Replace every real key, raw, URL-encoded or in base64, with <runner key>.
   *
   * :param text: The text, which may hold site text or a provider's message.
   * :return: The masked text, or "" for null.
   */
  mask(text) {
    if (text === null || text === undefined) {
      return "";
    }
    let masked = String(text);
    for (const needle of this.#needles) {
      if (masked.includes(needle)) {
        masked = masked.split(needle).join(KeyVault.MASK);
      }
    }
    return masked;
  }

  /**
   * Give the origin of a URL or origin text.
   *
   * :param value: The URL or origin.
   * :return: The origin, or null when it is not an http(s) URL.
   */
  static originOf(value) {
    if (typeof value !== "string" || value === "") {
      return null;
    }
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }
      return parsed.origin;
    } catch (error) {
      return null;
    }
  }

  /**
   * List the texts a key can be found as: raw, URL-encoded, and base64 (standard and
   * URL-safe) at each of the three byte alignments. Alignment 0 also finds the key alone.
   *
   * :param key: The key.
   * :return: [{encoding, text}], each text once.
   */
  static needles(key) {
    const needles = [];
    const seen = new Set();
    KeyVault.addNeedle(needles, seen, "raw", key);
    KeyVault.addNeedle(needles, seen, "url", encodeURIComponent(key));
    const bytes = Buffer.from(key, "utf8");
    for (let shift = 0; shift < 3; shift += 1) {
      const text = Buffer.concat([Buffer.alloc(shift), bytes]).toString("base64");
      const total = shift + bytes.length;
      // Skip the characters that also depend on the bytes before the key, and keep only
      // the characters of a last, partial group that the key's own bits decide.
      const start = [0, 2, 3][shift];
      const end = Math.floor(total / 3) * 4 + (total % 3);
      const standard = text.slice(start, end);
      KeyVault.addNeedle(needles, seen, "base64", standard);
      KeyVault.addNeedle(needles, seen, "base64", standard.replaceAll("+", "-").replaceAll("/", "_"));
    }
    return needles;
  }

  /**
   * Add a needle once.
   *
   * :param needles: The list to add to.
   * :param seen: The texts already in the list.
   * :param encoding: "raw", "url" or "base64".
   * :param text: The needle's text.
   */
  static addNeedle(needles, seen, encoding, text) {
    if (text === "" || seen.has(text)) {
      return;
    }
    seen.add(text);
    needles.push({
      encoding: encoding,
      text: text,
    });
  }

  /**
   * List the encodings of a key found in a text.
   *
   * :param text: The text.
   * :param needles: The key's needles.
   * :return: The encodings found, each once, in the order raw, url, base64.
   */
  static foundEncodings(text, needles) {
    const found = [];
    for (const needle of needles) {
      if (!found.includes(needle.encoding) && text.includes(needle.text)) {
        found.push(needle.encoding);
      }
    }
    return found;
  }

  /**
   * Find the query parameter whose value holds a key.
   *
   * :param url: The URL.
   * :param needles: The key's needles.
   * :return: The parameter's name, or null when the key is elsewhere in the URL.
   */
  static queryNameHolding(url, needles) {
    for (const part of KeyVault.queryParts(url)) {
      const value = part.raw.slice(part.raw.indexOf("=") + 1);
      if (part.raw.includes("=") && KeyVault.foundEncodings(value, needles).length > 0) {
        return part.name;
      }
    }
    return null;
  }

  /**
   * Find the cookie whose value holds a key.
   *
   * :param header: The Cookie header's value.
   * :param needles: The key's needles.
   * :return: The cookie's name, or null.
   */
  static cookieHolding(header, needles) {
    for (const piece of header.split(";")) {
      const at = piece.indexOf("=");
      if (at > 0 && KeyVault.foundEncodings(piece.slice(at + 1), needles).length > 0) {
        return piece.slice(0, at).trim();
      }
    }
    return null;
  }

  /**
   * Split a URL's query into its parameters.
   *
   * :param url: The URL.
   * :return: [{raw, name}]: each parameter as written and its decoded name.
   */
  static queryParts(url) {
    const text = typeof url === "string" ? url : "";
    const hashAt = text.indexOf("#");
    const beforeHash = hashAt >= 0 ? text.slice(0, hashAt) : text;
    const queryAt = beforeHash.indexOf("?");
    if (queryAt < 0) {
      return [];
    }
    const parts = [];
    for (const raw of beforeHash.slice(queryAt + 1).split("&")) {
      const at = raw.indexOf("=");
      parts.push({
        raw: raw,
        name: KeyVault.decodePart(at >= 0 ? raw.slice(0, at) : raw),
      });
    }
    return parts;
  }

  /**
   * Decode one URL-encoded query part, as a form is decoded.
   *
   * :param text: The part.
   * :return: The decoded text, or the text as written when it is not valid.
   */
  static decodePart(text) {
    try {
      return decodeURIComponent(text.replaceAll("+", " "));
    } catch (error) {
      return text;
    }
  }

  /**
   * Read one query parameter's decoded value.
   *
   * :param url: The URL.
   * :param name: The parameter's name.
   * :return: The first value, or null when the parameter is missing.
   */
  static queryValue(url, name) {
    for (const part of KeyVault.queryParts(url)) {
      if (part.name === name && part.raw.includes("=")) {
        return KeyVault.decodePart(part.raw.slice(part.raw.indexOf("=") + 1));
      }
    }
    return null;
  }

  /**
   * Replace a key in every "key" query parameter, and nowhere else in the URL.
   *
   * :param url: The URL.
   * :param from: The text to replace.
   * :param to: The text to put in its place.
   * :return: The new URL.
   */
  static swapQueryKey(url, from, to) {
    const hashAt = url.indexOf("#");
    const beforeHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
    const hash = hashAt >= 0 ? url.slice(hashAt) : "";
    const queryAt = beforeHash.indexOf("?");
    if (queryAt < 0) {
      return url;
    }
    const parts = [];
    for (const raw of beforeHash.slice(queryAt + 1).split("&")) {
      const at = raw.indexOf("=");
      if (at >= 0 && KeyVault.decodePart(raw.slice(0, at)) === "key") {
        const value = KeyVault.decodePart(raw.slice(at + 1));
        parts.push(`${raw.slice(0, at)}=${encodeURIComponent(value.split(from).join(to))}`);
      } else {
        parts.push(raw);
      }
    }
    return `${beforeHash.slice(0, queryAt + 1)}${parts.join("&")}${hash}`;
  }

  /**
   * Find a header's value, ignoring case in its name.
   *
   * :param headers: The headers, an object of name to value.
   * :param name: The header's name, in lower case.
   * :return: The value, or null.
   */
  static headerOf(headers, name) {
    if (!headers || typeof headers !== "object") {
      return null;
    }
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === name) {
        return String(value);
      }
    }
    return null;
  }

  /**
   * Read the value of one key place in a request.
   *
   * :param record: The RequestRecord.
   * :param place: "bearer", "x-api-key", "x-goog-api-key" or "url-key".
   * :return: {name, value}: the header or parameter name and its value, or null.
   */
  static placeValue(record, place) {
    if (place === "url-key") {
      const value = KeyVault.queryValue(record.url, "key");
      return value === null ? null : {
        name: "key",
        value: value,
      };
    }
    const header = KeyVault.PLACE_HEADERS[place];
    if (typeof header !== "string") {
      return null;
    }
    const value = KeyVault.headerOf(record.headers, header);
    return value === null ? null : {
      name: header,
      value: value,
    };
  }

  /**
   * Say whether the page changed the key value it sent, spaces around the value aside. A
   * Bearer value must read "Bearer <fake>" (the scheme in any case, any spaces between);
   * any other place must hold exactly the fake key.
   *
   * :param place: The key place.
   * :param value: The value the page sent there.
   * :param fake: The fake key.
   * :return: True when the key was changed.
   */
  static isDamaged(place, value, fake) {
    const text = value.trim();
    if (place === "bearer") {
      const match = /^bearer\s+(.*)$/i.exec(text);
      return match === null || match[1] !== fake;
    }
    return text !== fake;
  }

  /**
   * Find how much of the fake key's start a value holds when the whole key is not there,
   * such as a key cut by a field's length limit or split by a space.
   *
   * :param value: The value.
   * :param fake: The fake key.
   * :param entry: The ProviderEntry, for the prefix's length.
   * :return: The length of the longest start of the key in the value, or null when it
   *   keeps less than the prefix, the mark and MIN_CUT_RANDOM characters.
   */
  static cutOf(value, fake, entry) {
    const prefix = typeof entry.fakePrefix === "string" ? entry.fakePrefix : "";
    const shortest = prefix.length + KeyVault.FAKE_MARK.length + KeyVault.MIN_CUT_RANDOM;
    for (let length = fake.length - 1; length >= shortest; length -= 1) {
      if (value.includes(fake.slice(0, length))) {
        return length;
      }
    }
    return null;
  }

  /**
   * Turn keys into the byte sequences the last scan searches for.
   *
   * :param keys: A list of keys, or a KeyVault.
   * :return: Buffers, each once.
   */
  static byteNeedles(keys) {
    const list = keys && typeof keys.realKeys === "function" ? keys.realKeys() : keys;
    const needles = [];
    const seen = new Set();
    for (const key of Array.isArray(list) ? list : []) {
      if (typeof key !== "string" || key === "") {
        continue;
      }
      for (const needle of KeyVault.needles(key)) {
        if (!seen.has(needle.text)) {
          seen.add(needle.text);
          needles.push(Buffer.from(needle.text, "utf8"));
        }
      }
    }
    return needles;
  }

  /**
   * Say whether some bytes hold any of the needles.
   *
   * :param data: The file's bytes.
   * :param needles: The Buffers to look for.
   * :return: True when one is there.
   */
  static holdsAny(data, needles) {
    for (const needle of needles) {
      if (data.indexOf(needle) >= 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * List the regular files under some paths, without following links.
   *
   * :param paths: Files or folders.
   * :return: The file paths, at most MAX_SCAN_FILES.
   */
  static async listFiles(paths) {
    const files = [];
    const pending = Array.isArray(paths) ? paths.slice() : [];
    // A cursor, not shift(), so a folder of many files is walked in linear time.
    let next = 0;
    while (next < pending.length && files.length < KeyVault.MAX_SCAN_FILES) {
      const item = String(pending[next]);
      next += 1;
      let info = null;
      try {
        info = await lstat(item);
      } catch (error) {
        continue;
      }
      if (info.isFile()) {
        files.push(item);
      } else if (info.isDirectory()) {
        let names = [];
        try {
          names = await readdir(item);
        } catch (error) {
          continue;
        }
        for (const name of names) {
          pending.push(path.join(item, name));
        }
      }
    }
    return files;
  }

  /**
   * List the regular files under some paths synchronously, without following links.
   *
   * :param paths: Files or folders.
   * :return: The file paths, at most MAX_SCAN_FILES.
   */
  static listFilesSync(paths) {
    const files = [];
    const pending = Array.isArray(paths) ? paths.slice() : [];
    // A cursor, not shift(), so a folder of many files is walked in linear time.
    let next = 0;
    while (next < pending.length && files.length < KeyVault.MAX_SCAN_FILES) {
      const item = String(pending[next]);
      next += 1;
      let info = null;
      try {
        info = lstatSync(item);
      } catch (error) {
        continue;
      }
      if (info.isFile()) {
        files.push(item);
      } else if (info.isDirectory()) {
        let names = [];
        try {
          names = readdirSync(item);
        } catch (error) {
          continue;
        }
        for (const name of names) {
          pending.push(path.join(item, name));
        }
      }
    }
    return files;
  }
}
