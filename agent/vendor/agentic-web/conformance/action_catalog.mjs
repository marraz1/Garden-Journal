// Reads the site actions an agent-manifest.json declares, in the forms sites use.

/**
 * Finds the site actions a manifest declares, and the names that mark a site action.
 *
 * The spec defines a site action (§1.2) but says neither how a network names one nor
 * which manifest field lists one. So Stage 1 accepts the forms sites use: a name with a
 * prefix such as website_, a name or a named object in an agentTools list, or the name of
 * an action object in a list. It reads the manifest's top-level values and one level
 * inside them.
 *
 * It also reads the effect labels the manifest states in explicit fields, for the page
 * check: an action object's effect or irreversible: true, and lists of names grouped by
 * effect, such as actions.effects.irreversible. A name alone is never a label.
 */
export class ActionCatalog {
  /**
   * The effects a label can state, in lower case.
   */
  static EFFECTS = [
    "read",
    "write",
    "irreversible",
  ];

  /**
   * The words that mark a key as holding names grouped by effect, such as "effects".
   */
  static EFFECT_WORDS = [
    "effect",
    "effects",
  ];

  /**
   * Prefixes that mark a tool name as a site action, such as website_find_trips.
   */
  static PREFIXES = [
    "website_",
    "action:",
    "site_action:",
    "site_action_",
  ];

  /**
   * Keys of the lists that offer site actions to agents, at the top level or one level
   * down, such as actions.agentTools.
   */
  static TOOL_LISTS = [
    "agentTools",
    "agent_tools",
  ];

  /**
   * The one agentTools list the reference runtime reads. It gives agents a website_<name>
   * tool only for the names written as strings in it.
   */
  static REFERENCE_LIST = "actions.agentTools";

  /**
   * Keys that point at action code or pages, which the reference runtime reads.
   */
  static SOURCE_KEYS = [
    "module",
    "modules",
    "catalog",
    "pages",
    "hostPage",
  ];

  /**
   * The words that mark a key as holding site actions, such as "x-site-actions".
   */
  static ACTION_WORDS = [
    "action",
    "actions",
  ];

  /**
   * Keys longer than this are not split into words. No action key is this long.
   */
  static MAX_KEY_LENGTH = 200;

  /**
   * Read the site actions a manifest declares.
   *
   * :param manifest: The parsed manifest.
   */
  constructor(manifest) {
    // Lists that offer actions to agents, such as actions.agentTools: {source, names,
    // strings}. strings holds the names written as strings, not as objects.
    this.offered = [];
    // Lists of action objects, such as x-site-actions: {source, names}.
    this.declared = [];
    // Action code or pages, such as 'actions.module "./site-actions.js"'.
    this.sources = [];
    // Every name in offered and declared, so knows() takes the same time for any list size.
    this.known = new Set();
    // The explicit effect labels, from name to {name, effect, source}, in the order found.
    this.labelMap = new Map();
    for (const key of Object.keys(manifest)) {
      this.readValue(key, manifest[key]);
    }
  }

  /**
   * Say whether a tool name has a prefix that marks a site action.
   *
   * :param ref: A tool name from an agent's tools.
   * :return: True for names such as website_find_trips or action:save_note.
   */
  static isPrefixed(ref) {
    if (typeof ref !== "string") {
      return false;
    }
    for (const prefix of ActionCatalog.PREFIXES) {
      if (ref.startsWith(prefix) && ref.length > prefix.length) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a value is a plain object.
   *
   * :param value: Any value.
   * :return: True for an object that is not null or a list.
   */
  static isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Say whether a key names site actions: one of its words is "action" or "actions". So
   * "siteActions" and "x-site-actions" name site actions, but "transactions" does not.
   *
   * :param key: A manifest key.
   * :return: True when a word of the key, in any case, is "action" or "actions".
   */
  static isActionKey(key) {
    for (const word of ActionCatalog.keyWords(key)) {
      if (ActionCatalog.ACTION_WORDS.includes(word.toLowerCase())) {
        return true;
      }
    }
    return false;
  }

  /**
   * Split a key into its words at "-", "_", "." and camelCase boundaries. A key longer
   * than MAX_KEY_LENGTH stays one word.
   *
   * :param key: A manifest key, such as "siteActions".
   * :return: The words, such as ["site", "Actions"].
   */
  static keyWords(key) {
    if (key.length > ActionCatalog.MAX_KEY_LENGTH) {
      return [key];
    }
    // Split before the capital that starts a word, as in "siteActions" and "XMLActions".
    // Each pattern looks at a fixed number of characters, so the split is linear.
    const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])(?=[A-Z][a-z])/g, "$1 ");
    return spaced.split(/[\s._-]+/);
  }

  /**
   * Read one top-level value of the manifest.
   *
   * :param key: The value's key.
   * :param value: The value.
   */
  readValue(key, value) {
    const actionKey = ActionCatalog.isActionKey(key);
    if (Array.isArray(value)) {
      if (ActionCatalog.TOOL_LISTS.includes(key)) {
        this.readToolList(value, key);
        return;
      }
      this.readActionObjects(value, key, actionKey);
      return;
    }
    if (!ActionCatalog.isObject(value)) {
      return;
    }
    // Names grouped by effect: under an action key, as actions.irreversible, or under an
    // effect key, as effects.irreversible.
    const grouped = actionKey || ActionCatalog.isEffectKey(key);
    for (const inner of Object.keys(value)) {
      const item = value[inner];
      const source = `${key}.${inner}`;
      if (ActionCatalog.TOOL_LISTS.includes(inner) && Array.isArray(item)) {
        this.readToolList(item, source);
        continue;
      }
      if (Array.isArray(item)) {
        this.readActionObjects(item, source, actionKey || ActionCatalog.isActionKey(inner));
        if (grouped) {
          this.readEffectGroup(item, ActionCatalog.effectOf(inner), source);
        }
      }
      if (actionKey && ActionCatalog.SOURCE_KEYS.includes(inner)) {
        this.readSource(item, source);
      }
      // One level down, such as actions.effects.irreversible.
      if (ActionCatalog.isObject(item) && ActionCatalog.isEffectKey(inner)) {
        this.readEffectGroups(item, source);
      }
    }
  }

  /**
   * Say whether a key holds names grouped by effect: one of its words is "effect" or
   * "effects", as in "effects" or "actionEffects".
   *
   * :param key: A manifest key.
   * :return: True when a word of the key, in any case, is in EFFECT_WORDS.
   */
  static isEffectKey(key) {
    for (const word of ActionCatalog.keyWords(key)) {
      if (ActionCatalog.EFFECT_WORDS.includes(word.toLowerCase())) {
        return true;
      }
    }
    return false;
  }

  /**
   * Read an effect as a label states it.
   *
   * :param value: The value of an effect field, or a key of a grouped map.
   * :return: "read", "write" or "irreversible", from any case, or null for anything else.
   */
  static effectOf(value) {
    if (typeof value !== "string") {
      return null;
    }
    const effect = value.trim().toLowerCase();
    return ActionCatalog.EFFECTS.includes(effect) ? effect : null;
  }

  /**
   * Keep the labels of a map whose keys are effects, each with a list of names, such as
   * {"read": ["get_menu"], "irreversible": ["place_order"]}.
   *
   * :param map: The object.
   * :param source: Where it is, such as "actions.effects".
   */
  readEffectGroups(map, source) {
    for (const key of Object.keys(map)) {
      if (Array.isArray(map[key])) {
        this.readEffectGroup(map[key], ActionCatalog.effectOf(key), `${source}.${key}`);
      }
    }
  }

  /**
   * Keep the labels of one list of names that share an effect.
   *
   * :param names: The list, whose strings are action names.
   * :param effect: The effect its key states, or null when the key is not an effect.
   * :param source: Where the list is, such as "actions.effects.irreversible".
   */
  readEffectGroup(names, effect, source) {
    if (effect === null) {
      return;
    }
    for (const name of names) {
      if (typeof name === "string" && name.trim()) {
        this.addLabel(name, effect, source);
      }
    }
  }

  /**
   * Keep the labels an action object states: its effect, and irreversible: true.
   *
   * :param item: The action object, which has a name.
   * :param path: Where it is, such as "actions[3]".
   */
  readLabels(item, path) {
    const effect = ActionCatalog.effectOf(item.effect);
    if (effect !== null) {
      this.addLabel(item.name, effect, `${path}.effect`);
    }
    if (item.irreversible === true) {
      this.addLabel(item.name, "irreversible", `${path}.irreversible`);
    }
  }

  /**
   * Keep one label. When a name already has one, irreversible wins over another effect,
   * and otherwise the first label stays.
   *
   * :param name: The action's name.
   * :param effect: "read", "write" or "irreversible".
   * :param source: Where the label is, such as "actions.effects.irreversible".
   */
  addLabel(name, effect, source) {
    const known = this.labelMap.get(name);
    if (known !== undefined && (effect !== "irreversible" || known.effect === "irreversible")) {
      return;
    }
    this.labelMap.set(name, {
      name: name,
      effect: effect,
      source: source,
    });
  }

  /**
   * Return the effect labels the manifest states in explicit fields.
   *
   * :return: One {name, effect, source} per name, in the order the names were found.
   */
  labels() {
    const labels = [];
    for (const label of this.labelMap.values()) {
      labels.push({
        name: label.name,
        effect: label.effect,
        source: label.source,
      });
    }
    return labels;
  }

  /**
   * Return every action name the manifest declares, in an agentTools list or as an
   * action object.
   *
   * :return: The names, each once, in the order they were found.
   */
  names() {
    const names = [];
    for (const name of this.known) {
      names.push(name);
    }
    return names;
  }

  /**
   * Keep the action names in an agentTools list: each name written as a string, and the
   * name of each object that has one.
   *
   * :param list: The list.
   * :param source: Where the list is, such as "actions.agentTools" or "agentTools".
   */
  readToolList(list, source) {
    const names = [];
    const strings = [];
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index];
      if (typeof item === "string" && item.trim()) {
        names.push(item);
        strings.push(item);
      } else if (ActionCatalog.isObject(item) && typeof item.name === "string" && item.name.trim()) {
        names.push(item.name);
        this.readLabels(item, `${source}[${index}]`);
      }
    }
    if (names.length) {
      this.offered.push({
        source: source,
        names: names,
        strings: strings,
      });
      this.remember(names);
    }
  }

  /**
   * Add names to the set that knows() reads.
   *
   * :param names: The names.
   */
  remember(names) {
    for (const name of names) {
      this.known.add(name);
    }
  }

  /**
   * Keep the names of the action objects in a list.
   *
   * :param list: The list.
   * :param source: Where the list is, such as "x-site-actions".
   * :param actionKey: True when the list's key, or the key of the object that holds it, has the word "action" or "actions".
   */
  readActionObjects(list, source, actionKey) {
    const names = [];
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index];
      if (!ActionCatalog.isObject(item) || typeof item.name !== "string" || !item.name.trim()) {
        continue;
      }
      // An object with an effect is an action wherever it is. Elsewhere the key must say so.
      if (actionKey || typeof item.effect === "string") {
        names.push(item.name);
        this.readLabels(item, `${source}[${index}]`);
      }
    }
    if (names.length) {
      this.declared.push({
        source: source,
        names: names,
      });
      this.remember(names);
    }
  }

  /**
   * Keep a pointer to action code or pages, such as actions.module.
   *
   * :param value: The value: a path, a list of paths, or true.
   * :param source: Where it is, such as "actions.module".
   */
  readSource(value, source) {
    if (value === true) {
      this.sources.push(source);
      return;
    }
    if (typeof value === "string" && value.trim()) {
      this.sources.push(`${source} "${value}"`);
      return;
    }
    if (!Array.isArray(value)) {
      return;
    }
    const paths = [];
    for (const path of value) {
      if (typeof path === "string" && path.trim()) {
        paths.push(`"${path}"`);
      }
    }
    if (paths.length) {
      this.sources.push(`${source} ${paths.join(", ")}`);
    }
  }

  /**
   * Say whether the manifest declares a site action by this name.
   *
   * :param name: A tool name from an agent's tools.
   * :return: True when an agentTools list or a list of action objects has the name.
   */
  knows(name) {
    return this.known.has(name);
  }

  /**
   * Return, for each list other than actions.agentTools, the names that actions.agentTools
   * does not hold as strings. The reference runtime gives agents no tool for these names.
   *
   * :return: The {source, names} lists that have such names, each name once per list.
   */
  offeredOnlyElsewhere() {
    // The names the reference runtime gives tools for.
    const given = new Set();
    for (const list of this.offered) {
      if (list.source === ActionCatalog.REFERENCE_LIST) {
        for (const name of list.strings) {
          given.add(name);
        }
      }
    }
    const others = [];
    for (const list of this.offered) {
      if (list.source === ActionCatalog.REFERENCE_LIST) {
        continue;
      }
      const names = [];
      const seen = new Set();
      for (const name of list.names) {
        if (!given.has(name) && !seen.has(name)) {
          seen.add(name);
          names.push(name);
        }
      }
      if (names.length) {
        others.push({
          source: list.source,
          names: names,
        });
      }
    }
    return others;
  }

  /**
   * Return the names that actions.agentTools gives only as objects. The reference runtime
   * matches only names written as strings there, so it gives agents no tool for these.
   *
   * :return: The names, each once and in list order, or [] when there are none.
   */
  referenceObjectNames() {
    const found = [];
    for (const list of this.offered) {
      if (list.source !== ActionCatalog.REFERENCE_LIST) {
        continue;
      }
      // The same name written as a string as well is a tool the reference runtime gives.
      const seen = new Set(list.strings);
      for (const name of list.names) {
        if (!seen.has(name)) {
          seen.add(name);
          found.push(name);
        }
      }
    }
    return found;
  }

  /**
   * Say whether the manifest declares site actions in any way.
   *
   * :return: True when it lists action objects or points at action code or pages.
   */
  declaresActions() {
    return this.declared.length > 0 || this.sources.length > 0;
  }

  /**
   * Describe the declared actions and action code for a message.
   *
   * :return: Text such as 'x-site-actions: get_facts; actions.module "./actions.js"'.
   */
  describeDeclared() {
    const parts = [];
    for (const list of this.declared) {
      parts.push(`${list.source}: ${list.names.join(", ")}`);
    }
    for (const source of this.sources) {
      parts.push(source);
    }
    return parts.join("; ");
  }
}
