// Finds API keys left in a site's public files.

/**
 * Looks for well-known API key formats in text.
 *
 * A key in a public file can be read and used by anyone. The patterns need a long run
 * of key characters after each prefix, so placeholders such as "sk-proj-..." do not
 * match. Found keys are shown masked, and maskText() masks every key in a message or a
 * URL, so reports can be shared.
 *
 * A Google key in a Firebase web config is marked, since Firebase documents those keys
 * as safe to publish. In JSON, or in a network file the caller has parsed, that is only
 * the apiKey of an object that also has an authDomain or a web appId. In other text, it
 * is a key with "authDomain" close by. The scan itself parses only JSON, which cannot
 * stall it; the caller decides how to report a marked key.
 */
export class SecretScan {
  /**
   * Key formats, by provider. Order matters: the first pattern that matches a key names it.
   * noun says what the match is, a key or a token. firebase marks the format a Firebase
   * web config uses for its apiKey.
   */
  static PATTERNS = [
    {
      name: "Anthropic",
      noun: "key",
      pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
    },
    {
      name: "OpenRouter",
      noun: "key",
      pattern: /\bsk-or-v1-[A-Za-z0-9]{32,}/g,
    },
    {
      name: "OpenAI",
      noun: "key",
      pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/g,
    },
    {
      name: "OpenAI (older format)",
      noun: "key",
      pattern: /\bsk-[A-Za-z0-9]{32,}\b/g,
    },
    {
      name: "Google",
      noun: "key",
      pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
      firebase: true,
    },
    {
      name: "Google (AQ. format)",
      noun: "key",
      pattern: /\bAQ\.[A-Za-z0-9_-]{30,}/g,
    },
    {
      name: "Groq",
      noun: "key",
      pattern: /\bgsk_[A-Za-z0-9]{40,}/g,
    },
    {
      name: "Otari",
      noun: "key",
      pattern: /\botk_[A-Za-z0-9_]{20,}/g,
    },
    {
      name: "Hugging Face",
      noun: "key",
      pattern: /\bhf_[A-Za-z0-9]{30,}/g,
    },
    {
      name: "xAI",
      noun: "key",
      pattern: /\bxai-[A-Za-z0-9]{40,}/g,
    },
    {
      name: "GitHub",
      noun: "key",
      pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
    },
    {
      // Only the token matches, after "Bearer " in an "authorization" value, so the mask
      // shows the token's start.
      name: "Bearer",
      noun: "token",
      pattern: /(?<="authorization"\s*:\s*"Bearer )[A-Za-z0-9._~+\/-]{20,}=*(?=")/gi,
    },
  ];

  /**
   * How many characters of a key to show.
   */
  static VISIBLE = 8;

  /**
   * The appId of a Firebase web app, such as "1:1234567890:web:abc123def456".
   */
  static FIREBASE_APP_ID = /^1:[0-9]+:web:[0-9a-f]+$/i;

  /**
   * The Firebase web config field that marks a key in text that is not parsed as data.
   */
  static FIREBASE_FIELD = /\bauthDomain\b/;

  /**
   * How many characters on each side of a key to search for FIREBASE_FIELD.
   */
  static FIREBASE_REACH = 300;

  /**
   * How many levels of a JSON value to walk. Deeper parts are skipped, so a crafted,
   * deeply nested file cannot stop the check.
   */
  static MAX_DEPTH = 64;

  /**
   * Find the keys in one text.
   *
   * :param text: The text to search.
   * :param value: What the caller parsed the text to, such as a network file's config,
   *   or undefined to read the text as JSON here.
   * :return: The keys found, each with the provider's name, its noun ("key" or "token"),
   *   a masked copy, and firebase: true when the key sits in a Firebase web config.
   */
  static scan(text, value) {
    const source = String(text);
    const matches = SecretScan.matches(source);
    const counts = SecretScan.countTexts(matches);
    // Only a key in the Firebase format can be marked, so the text is parsed only then.
    let data = null;
    let configKeys = new Map();
    const found = [];
    for (const match of matches) {
      let firebase = false;
      if (match.entry.firebase === true && data === null) {
        data = SecretScan.dataOf(source, value);
        configKeys = data.parsed ? SecretScan.firebaseConfigKeys(data.value) : new Map();
      }
      if (match.entry.firebase === true && data.parsed) {
        // Each place the key is written must be a config's apiKey. A key that is also
        // written elsewhere, such as under llm_router, is used for more than Firebase.
        firebase = configKeys.has(match.text) && configKeys.get(match.text) >= counts.get(match.text);
      } else if (match.entry.firebase === true) {
        firebase = SecretScan.nearFirebaseField(source, match.index, match.text.length);
      }
      found.push({
        name: match.entry.name,
        noun: match.entry.noun,
        masked: SecretScan.mask(match.text),
        firebase: firebase,
      });
    }
    return found;
  }

  /**
   * Mask every key in a text, such as a message or a URL with a key in its query.
   *
   * :param text: The text.
   * :return: The text with each key cut to its first VISIBLE characters and "…".
   */
  static maskText(text) {
    let masked = String(text);
    for (const entry of SecretScan.PATTERNS) {
      let out = "";
      let last = 0;
      for (const match of masked.matchAll(entry.pattern)) {
        out += masked.slice(last, match.index) + SecretScan.mask(match[0]);
        last = match.index + match[0].length;
      }
      masked = out + masked.slice(last);
    }
    return masked;
  }

  /**
   * Find every key in the text, each once.
   *
   * :param text: The text to search.
   * :return: Matches, each with entry (its PATTERNS entry), text and index.
   */
  static matches(text) {
    const found = [];
    const seen = new Set();
    for (const entry of SecretScan.PATTERNS) {
      for (const match of text.matchAll(entry.pattern)) {
        // An OpenAI key also matches later, looser patterns; report each key once.
        if (seen.has(match.index)) {
          continue;
        }
        seen.add(match.index);
        found.push({
          entry: entry,
          text: match[0],
          index: match.index,
        });
      }
    }
    return found;
  }

  /**
   * Count how often each key's text was found.
   *
   * :param matches: Matches from matches().
   * :return: A Map from key text to its count.
   */
  static countTexts(matches) {
    const counts = new Map();
    for (const match of matches) {
      counts.set(match.text, (counts.get(match.text) || 0) + 1);
    }
    return counts;
  }

  /**
   * Return the data a text holds: what the caller parsed it to, or else the text read as JSON.
   *
   * :param text: The text, which may or may not be JSON.
   * :param value: What the caller parsed the text to, or undefined.
   * :return: parsed (true when there is data) and value.
   */
  static dataOf(text, value) {
    if (value !== undefined) {
      return {
        parsed: true,
        value: value,
      };
    }
    return SecretScan.parseJson(text);
  }

  /**
   * Parse text as JSON.
   *
   * :param text: The text, which may or may not be JSON.
   * :return: parsed (true when the text is JSON) and value.
   */
  static parseJson(text) {
    try {
      return {
        parsed: true,
        value: JSON.parse(text),
      };
    } catch (error) {
      return {
        parsed: false,
        value: null,
      };
    }
  }

  /**
   * Find the apiKey of every Firebase web config in a parsed value. The walk uses its own
   * stack, not recursion, and skips what is nested deeper than MAX_DEPTH levels.
   *
   * :param value: Any JSON or HOCON value.
   * :return: A Map from each config's apiKey to how many configs have it.
   */
  static firebaseConfigKeys(value) {
    const keys = new Map();
    const stack = [];
    if (value !== null && typeof value === "object") {
      stack.push({
        value: value,
        depth: 1,
      });
    }
    while (stack.length) {
      const item = stack.pop();
      if (SecretScan.isFirebaseConfig(item.value)) {
        keys.set(item.value.apiKey, (keys.get(item.value.apiKey) || 0) + 1);
      }
      if (item.depth >= SecretScan.MAX_DEPTH) {
        continue;
      }
      // Object.values gives the items of a list and the values of an object alike.
      for (const child of Object.values(item.value)) {
        if (child !== null && typeof child === "object") {
          stack.push({
            value: child,
            depth: item.depth + 1,
          });
        }
      }
    }
    return keys;
  }

  /**
   * Say whether a JSON value is a Firebase web config: an object with an apiKey string
   * and also an authDomain string or a web appId.
   *
   * :param value: A JSON object or list.
   * :return: True for a Firebase web config.
   */
  static isFirebaseConfig(value) {
    if (Array.isArray(value) || !Object.hasOwn(value, "apiKey") || typeof value.apiKey !== "string") {
      return false;
    }
    if (Object.hasOwn(value, "authDomain") && typeof value.authDomain === "string") {
      return true;
    }
    return Object.hasOwn(value, "appId") && typeof value.appId === "string" && SecretScan.FIREBASE_APP_ID.test(value.appId);
  }

  /**
   * Say whether "authDomain" is written close to a key in text that is not parsed as data.
   *
   * :param text: The whole text.
   * :param index: Where the key starts.
   * :param length: The key's length.
   * :return: True when "authDomain" is within FIREBASE_REACH characters of the key.
   */
  static nearFirebaseField(text, index, length) {
    const start = Math.max(0, index - SecretScan.FIREBASE_REACH);
    return SecretScan.FIREBASE_FIELD.test(text.slice(start, index + length + SecretScan.FIREBASE_REACH));
  }

  /**
   * Hide all but the start of a key.
   *
   * :param value: The key.
   * :return: The first few characters followed by "…".
   */
  static mask(value) {
    return `${value.slice(0, SecretScan.VISIBLE)}…`;
  }
}
