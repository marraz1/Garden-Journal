// Builds the scripted model's tool arguments from a tool's JSON Schema.

/**
 * Builds tool arguments from a JSON Schema, the same way every time.
 *
 * Each required property gets the first value of these rules: a matching
 * value from an earlier tool result in the same request, a value the schema gives
 * (const, enum, default, examples), the first usable choice of anyOf or oneOf, and else
 * a fixed value for its type, such as the date 2027-02-15 or the text "Stage 1 check".
 * Dates it makes run forward in the order the fields are built: each is the day after
 * the latest date already in the arguments, or 2027-02-15 when that is earlier.
 *
 * Nothing is random and nothing depends on the time, so the same input always gives the
 * same arguments. Every method is static. Schemas and results come from the site: they
 * are only read, and their sizes and depths are capped.
 */
export class ToolArguments {
  /**
   * The value of a string with format date. A later date in the same arguments is the day
   * after the date before it, so a range such as check-in and check-out is valid.
   */
  static DATE = "2027-02-15";

  /**
   * The last day a date can move on from; a date made after it starts again at DATE.
   */
  static LAST_DAY = "9999-12-31";

  /**
   * One day, in milliseconds.
   */
  static DAY_MS = 86400000;

  /**
   * The value of a string with format time.
   */
  static TIME = "12:00";

  /**
   * The value of a string with format date-time.
   */
  static DATE_TIME = "2027-02-15T12:00:00Z";

  /**
   * The value of an email address; the .invalid domain never receives mail.
   */
  static EMAIL = "check@example.invalid";

  /**
   * The value of an address; the .invalid domain never resolves.
   */
  static URI = "https://example.invalid/";

  /**
   * The value of a string with format uuid.
   */
  static UUID = "00000000-0000-4000-8000-000000000000";

  /**
   * The value of any other string.
   */
  static TEXT = "Stage 1 check";

  /**
   * The value of a phone number, from the range kept for fiction.
   */
  static PHONE = "+15555550100";

  /**
   * How deep objects, arrays and $ref chains are followed. Deeper objects are empty.
   */
  static MAX_DEPTH = 5;

  /**
   * How deep an earlier result is searched for a value.
   */
  static HARVEST_DEPTH = 6;

  /**
   * The most items an array gets.
   */
  static MAX_ITEMS = 50;

  /**
   * The most values one build() makes; past it, arrays and objects stop growing. A site's
   * schema can nest wide arrays, and building runs in the check's own process.
   */
  static MAX_VALUES = 1000;

  /**
   * About the most characters of values one build() returns; past it, a value from a
   * result or the schema is not used and the type's own value is.
   */
  static MAX_CHARS = 1000000;

  /**
   * The longest a string is padded for a minLength.
   */
  static MAX_TEXT = 10000;

  /**
   * The most scalar entries read from one earlier result.
   */
  static MAX_KEYS = 10000;

  /**
   * The properties that take the turn's message in an agent or partner call, in order.
   */
  static REQUEST_FIELDS = ["request", "input", "query", "message", "prompt", "text", "question"];

  /**
   * The string formats that give an address.
   */
  static URI_FORMATS = ["uri", "url", "uri-reference", "iri"];

  /**
   * The email addresses the reference runtime accepts for format email.
   */
  static EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /**
   * The dates the reference runtime accepts for format date.
   */
  static DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  /**
   * Build the arguments for a capability.
   *
   * :param schema: The tool's JSON Schema.
   * :param results: The request's earlier tool results, [{name, text}], most recent first.
   * :return: The arguments: for an object schema, its required properties in the order
   *   required lists them. A missing schema, or one that is not an object, gives {}.
   */
  static build(schema, results) {
    if (!ToolArguments.isPlain(schema)) {
      return {};
    }
    // Each result is parsed once, and values and characters are counted against limits.
    // lastDate is the latest date placed so far, so the next date made comes after it.
    const context = {
      root: schema,
      index: ToolArguments.indexResults(results),
      values: 0,
      chars: 0,
      lastDate: null,
    };
    return ToolArguments.valueFor(schema, null, context, 0, true);
  }

  /**
   * Build the arguments for an agent or partner call: build(), then the turn's message in
   * the first of REQUEST_FIELDS the schema declares as a string, or in request.
   *
   * :param schema: The tool's JSON Schema.
   * :param requestText: The turn's message.
   * :return: The arguments.
   */
  static forHandOff(schema, requestText) {
    const built = ToolArguments.build(schema, []);
    const args = ToolArguments.isPlain(built) ? built : {};
    ToolArguments.put(args, ToolArguments.requestField(schema), requestText);
    return args;
  }

  /**
   * List the values earlier results offer for a property: scalars whose key equals the
   * property's name, ignoring case, "_" and "-", or whose key of 4 or more characters
   * ends it ("version" fills "expectedVersion").
   *
   * :param results: The earlier tool results, [{name, text}], most recent first.
   * :param name: The property's name.
   * :return: The values, most recent result first; within a result, equal keys first,
   *   each in breadth-first order.
   */
  static harvest(results, name) {
    return ToolArguments.harvestFrom(ToolArguments.indexResults(results), name);
  }

  /**
   * Read each earlier result once into its scalar entries, for harvestFrom().
   *
   * :param results: The earlier tool results, [{name, text}], most recent first.
   * :return: One list per result that parses as JSON, most recent first, of {key, value}:
   *   each scalar's key as keyOf() gives it, in breadth-first order, at most MAX_KEYS.
   */
  static indexResults(results) {
    const index = [];
    for (const result of Array.isArray(results) ? results : []) {
      if (!ToolArguments.isPlain(result) || typeof result.text !== "string") {
        continue;
      }
      const parsed = ToolArguments.parse(result.text);
      if (parsed === undefined) {
        continue;
      }
      const entries = [];
      // A reference-runtime receipt holds the action's own data in result, so that is
      // read first, then the rest of the receipt.
      if (ToolArguments.isPlain(parsed) && Object.hasOwn(parsed, "result")) {
        const inner = typeof parsed.result === "string" ? ToolArguments.parse(parsed.result) : parsed.result;
        ToolArguments.walk(inner, entries, null);
        ToolArguments.walk(parsed, entries, "result");
      } else {
        ToolArguments.walk(parsed, entries, null);
      }
      index.push(entries);
    }
    return index;
  }

  /**
   * List the values indexed results offer for a property (rule 1).
   *
   * :param index: The indexResults() list.
   * :param name: The property's name.
   * :return: The values, most recent result first; within a result, equal keys first,
   *   then keys that end the name, each in breadth-first order.
   */
  static harvestFrom(index, name) {
    const values = [];
    const wanted = ToolArguments.keyOf(name);
    if (!wanted) {
      return values;
    }
    for (const entries of index) {
      const ending = [];
      for (const entry of entries) {
        if (entry.key === wanted) {
          values.push(entry.value);
        } else if (entry.key.length >= 4 && wanted.endsWith(entry.key)) {
          ending.push(entry.value);
        }
      }
      for (const value of ending) {
        values.push(value);
      }
    }
    return values;
  }

  /**
   * Say whether a value fits a schema: its type, enum, const, minLength, maxLength,
   * minimum and maximum (exclusive ones too), and the date and email formats the
   * reference runtime checks.
   *
   * :param schema: The schema.
   * :param value: The value.
   * :return: True when the value fits.
   */
  static fits(schema, value) {
    return ToolArguments.fitsAt(schema, value, 0);
  }

  /**
   * Check a value against a schema whose choices may nest; choices nested deeper than
   * MAX_DEPTH are not checked, so a site's schema can't nest them without end.
   *
   * :param schema: The schema.
   * :param value: The value.
   * :param depth: How deep in nested choices the schema is.
   * :return: True when the value fits.
   */
  static fitsAt(schema, value, depth) {
    if (!ToolArguments.isPlain(schema) || depth > ToolArguments.MAX_DEPTH) {
      return true;
    }
    const choices = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf;
    if (Array.isArray(choices) && choices.length) {
      let any = false;
      for (const choice of choices) {
        if (ToolArguments.fitsAt(choice, value, depth + 1)) {
          any = true;
          break;
        }
      }
      if (!any) {
        return false;
      }
    }
    for (const part of Array.isArray(schema.allOf) ? schema.allOf : []) {
      if (!ToolArguments.fitsAt(part, value, depth + 1)) {
        return false;
      }
    }
    if (!ToolArguments.fitsType(schema.type, value)) {
      return false;
    }
    if (Object.hasOwn(schema, "const") && !ToolArguments.same(schema.const, value)) {
      return false;
    }
    if (Array.isArray(schema.enum) && !ToolArguments.inList(schema.enum, value)) {
      return false;
    }
    if (typeof value === "string") {
      return ToolArguments.fitsString(schema, value);
    }
    if (typeof value === "number") {
      return ToolArguments.fitsNumber(schema, value);
    }
    return true;
  }

  /**
   * Work out one value by the class's rules, in order.
   *
   * :param schema: The value's schema.
   * :param name: The property's name, or null for an array item or the top level.
   * :param context: {root, index, values, chars, lastDate}: the tool's whole schema, for
   *   $ref, the indexed results, the values and characters made so far, and the latest
   *   date placed.
   * :param depth: How deep the value is; the arguments themselves are 0.
   * :param top: True for the arguments themselves, which are an object when the schema
   *   names no type.
   * :return: The value.
   */
  static valueFor(schema, name, context, depth, top) {
    context.values += 1;
    const own = ToolArguments.resolveRef(schema, context.root);
    const chosen = ToolArguments.chosen(own, context.root);
    // 1. An earlier result. A schema whose only choices are null fits only null.
    if (name !== null) {
      const fitting = chosen === null ? { type: "null" } : chosen;
      for (const value of ToolArguments.harvestFrom(context.index, name)) {
        if (ToolArguments.fits(fitting, value) && ToolArguments.spend(context, value)) {
          ToolArguments.noteDate(context, value);
          return value;
        }
      }
    }
    // 2. A value the schema gives, on the property's own schema, then on its choice. It
    // is copied, so a caller that changes the arguments leaves the schema as it was.
    let given = ToolArguments.given(own);
    if (!given.found && chosen !== null && chosen !== own) {
      given = ToolArguments.given(chosen);
    }
    if (given.found && ToolArguments.spend(context, given.value)) {
      ToolArguments.noteDate(context, given.value);
      return given.value !== null && typeof given.value === "object" ? structuredClone(given.value) : given.value;
    }
    // 3. The choices were taken above; with only null choices, null is the one value.
    if (chosen === null) {
      return null;
    }
    // 4. The type.
    return ToolArguments.byType(chosen, name, context, depth, top);
  }

  /**
   * Work out a value from a schema's type (rule 4).
   *
   * :param schema: The schema, with $ref and choices resolved.
   * :param name: The property's name, or null.
   * :param context: {root, index, values, chars}.
   * :param depth: How deep the value is.
   * :param top: True for the arguments themselves.
   * :return: The value.
   */
  static byType(schema, name, context, depth, top) {
    const type = ToolArguments.typeOf(schema);
    if (type === null) {
      if (top || ToolArguments.isPlain(schema.properties)) {
        return ToolArguments.objectValue(schema, context, depth);
      }
      return ToolArguments.TEXT;
    }
    switch (type) {
      case "string": {
        const text = ToolArguments.stringValue(schema, name, context);
        context.chars += text.length;
        return text;
      }
      case "integer":
        return ToolArguments.numberValue(schema, true);
      case "number":
        return ToolArguments.numberValue(schema, false);
      case "boolean":
        return false;
      case "null":
        return null;
      case "array":
        return ToolArguments.arrayValue(schema, context, depth);
      case "object":
        return ToolArguments.objectValue(schema, context, depth);
      default:
        return ToolArguments.TEXT;
    }
  }

  /**
   * Build an object's required properties, in the order required lists them.
   *
   * :param schema: The object's schema.
   * :param context: {root, index, values, chars}.
   * :param depth: How deep the object is.
   * :return: The object; {} deeper than MAX_DEPTH, so a schema that refers to itself ends.
   *   It stops growing once MAX_VALUES values are made.
   */
  static objectValue(schema, context, depth) {
    const value = {};
    if (depth > ToolArguments.MAX_DEPTH) {
      return value;
    }
    const properties = ToolArguments.isPlain(schema.properties) ? schema.properties : {};
    for (const key of Array.isArray(schema.required) ? schema.required : []) {
      if (context.values >= ToolArguments.MAX_VALUES) {
        break;
      }
      if (typeof key !== "string" || Object.hasOwn(value, key)) {
        continue;
      }
      const property = Object.hasOwn(properties, key) ? properties[key] : {};
      ToolArguments.put(value, key, ToolArguments.valueFor(property, key, context, depth + 1, false));
    }
    return value;
  }

  /**
   * Build an array of minItems items, at most MAX_ITEMS.
   *
   * :param schema: The array's schema.
   * :param context: {root, index, values, chars}.
   * :param depth: How deep the array is.
   * :return: The array; [] deeper than MAX_DEPTH. It stops growing once MAX_VALUES
   *   values are made.
   */
  static arrayValue(schema, context, depth) {
    const items = [];
    if (depth > ToolArguments.MAX_DEPTH) {
      return items;
    }
    const wanted = Number.isFinite(schema.minItems) ? Math.floor(schema.minItems) : 0;
    const count = Math.min(Math.max(wanted, 0), ToolArguments.MAX_ITEMS);
    for (let index = 0; index < count && context.values < ToolArguments.MAX_VALUES; index += 1) {
      items.push(ToolArguments.valueFor(ToolArguments.itemSchema(schema, index), null, context, depth + 1, false));
    }
    return items;
  }

  /**
   * Return the schema of an array's item at a position.
   *
   * :param schema: The array's schema.
   * :param index: The item's position.
   * :return: prefixItems' or a list items' schema at that position, else items, else {}.
   */
  static itemSchema(schema, index) {
    if (Array.isArray(schema.prefixItems) && index < schema.prefixItems.length) {
      return schema.prefixItems[index];
    }
    if (Array.isArray(schema.items)) {
      if (index < schema.items.length) {
        return schema.items[index];
      }
      return ToolArguments.isPlain(schema.additionalItems) ? schema.additionalItems : {};
    }
    return ToolArguments.isPlain(schema.items) ? schema.items : {};
  }

  /**
   * Make a string from its format, or else from its property's name, then pad it with
   * "." to minLength and cut it to maxLength. A pattern is never used to make values.
   *
   * :param schema: The string's schema.
   * :param name: The property's name, or null.
   * :param context: {root, index, values, chars, lastDate}: the characters made so far
   *   limit the padding, and lastDate sets the next date.
   * :return: The string, padded to at most MAX_TEXT characters and the room left.
   */
  static stringValue(schema, name, context) {
    const format = typeof schema.format === "string" ? schema.format.toLowerCase() : "";
    let text = ToolArguments.TEXT;
    if (format === "date") {
      text = ToolArguments.nextDate(context, false);
    } else if (format === "time") {
      text = ToolArguments.TIME;
    } else if (format === "date-time") {
      text = ToolArguments.nextDate(context, true);
    } else if (format === "email") {
      text = ToolArguments.EMAIL;
    } else if (ToolArguments.URI_FORMATS.includes(format)) {
      text = ToolArguments.URI;
    } else if (format === "uuid") {
      text = ToolArguments.UUID;
    } else {
      text = ToolArguments.textForName(name, context);
    }
    // A site's minLength can be huge, so padding stops at MAX_TEXT and the room left.
    const room = ToolArguments.MAX_CHARS - context.chars;
    const minimum = Number.isFinite(schema.minLength) ? schema.minLength : 0;
    text = text.padEnd(Math.min(minimum, ToolArguments.MAX_TEXT, Math.max(room, text.length)), ".");
    if (Number.isFinite(schema.maxLength) && text.length > schema.maxLength) {
      text = text.slice(0, Math.max(0, schema.maxLength));
    }
    return text;
  }

  /**
   * Count a value from a result or the schema against the characters build() may
   * return, when it fits in the room left.
   *
   * :param context: {root, index, values, chars}, whose chars grows here.
   * :param value: The value.
   * :return: True when the value fits and was counted; false when it is too large.
   */
  static spend(context, value) {
    const room = ToolArguments.MAX_CHARS - context.chars;
    const size = ToolArguments.sizeOf(value, room);
    if (size > room) {
      return false;
    }
    context.chars += size;
    return true;
  }

  /**
   * Measure about how many characters a value takes as JSON, stopping past a limit.
   *
   * :param value: The value.
   * :param limit: Where to stop counting.
   * :return: The size, or a number over the limit once it passes it.
   */
  static sizeOf(value, limit) {
    let size = 0;
    const stack = [value];
    while (stack.length && size <= limit) {
      const item = stack.pop();
      if (typeof item === "string") {
        size += item.length + 2;
      } else if (Array.isArray(item)) {
        size += 2;
        for (const entry of item) {
          stack.push(entry);
        }
      } else if (ToolArguments.isPlain(item)) {
        size += 2;
        for (const key of Object.keys(item)) {
          size += key.length + 4;
          stack.push(item[key]);
        }
      } else {
        size += 8;
      }
    }
    return size;
  }

  /**
   * Pick a string for a property with no known format, from words in its name.
   *
   * :param name: The property's name, or null.
   * :param context: {..., lastDate}, which sets the next date.
   * :return: The email, phone, date or address value, or TEXT.
   */
  static textForName(name, context) {
    const lower = typeof name === "string" ? name.toLowerCase() : "";
    if (lower.includes("email")) {
      return ToolArguments.EMAIL;
    }
    if (lower.includes("phone") || lower.includes("tel")) {
      return ToolArguments.PHONE;
    }
    if (lower.includes("date")) {
      return ToolArguments.nextDate(context, false);
    }
    if (lower.includes("url") || lower.includes("uri") || lower.includes("link")) {
      return ToolArguments.URI;
    }
    return ToolArguments.TEXT;
  }

  /**
   * Give the next date this build makes: the day after the latest date already in the
   * arguments, or DATE when there is none or it is earlier than DATE. So dates in one
   * call run forward, as a stay's check-in and check-out must.
   *
   * :param context: {..., lastDate}, whose lastDate becomes the date made.
   * :param withTime: True for a date-time, which keeps DATE_TIME's time of day.
   * :return: The date, such as "2027-02-16", or the date-time.
   */
  static nextDate(context, withTime) {
    let day = ToolArguments.DATE;
    const last = context.lastDate;
    if (last !== null && last >= ToolArguments.DATE && last < ToolArguments.LAST_DAY) {
      day = ToolArguments.addDays(last, 1);
    }
    context.lastDate = day;
    return withTime ? `${day}${ToolArguments.DATE_TIME.slice(ToolArguments.DATE.length)}` : day;
  }

  /**
   * Remember a date taken from an earlier result or the schema, so a date made after it
   * is later.
   *
   * :param context: {..., lastDate}.
   * :param value: The value placed in the arguments.
   */
  static noteDate(context, value) {
    const day = ToolArguments.dayOf(value);
    if (day !== null && (context.lastDate === null || day > context.lastDate)) {
      context.lastDate = day;
    }
  }

  /**
   * Read the day of a date or date-time text.
   *
   * :param value: Any value.
   * :return: The day as "YYYY-MM-DD" when the value is a real date, alone or followed by a
   *   time; else null.
   */
  static dayOf(value) {
    if (typeof value !== "string" || value.length < ToolArguments.DATE.length) {
      return null;
    }
    const day = value.slice(0, ToolArguments.DATE.length);
    const rest = value.slice(ToolArguments.DATE.length);
    if (!ToolArguments.DATE_PATTERN.test(day) || (rest !== "" && !/^[Tt ]\d/.test(rest))) {
      return null;
    }
    // Date.parse moves a day that doesn't exist, such as 2027-02-30, so it must come back the same.
    const time = Date.parse(`${day}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, ToolArguments.DATE.length) === day ? day : null;
  }

  /**
   * Add days to a date.
   *
   * :param day: A real date, "YYYY-MM-DD", before LAST_DAY.
   * :param count: How many days to add.
   * :return: The new date, "YYYY-MM-DD".
   */
  static addDays(day, count) {
    const time = Date.parse(`${day}T00:00:00Z`) + count * ToolArguments.DAY_MS;
    return new Date(time).toISOString().slice(0, ToolArguments.DATE.length);
  }

  /**
   * Make a number: 1, raised to the minimum (or just above an exclusive one), lowered to
   * the maximum, then rounded up to a multipleOf.
   *
   * :param schema: The number's schema.
   * :param integer: True for an integer.
   * :return: The number.
   */
  static numberValue(schema, integer) {
    let value = 1;
    const minimum = ToolArguments.finiteOr(schema.minimum);
    const maximum = ToolArguments.finiteOr(schema.maximum);
    // An older schema marks its minimum or maximum exclusive with true.
    const exclusiveMinimum = schema.exclusiveMinimum === true ? minimum : ToolArguments.finiteOr(schema.exclusiveMinimum);
    const exclusiveMaximum = schema.exclusiveMaximum === true ? maximum : ToolArguments.finiteOr(schema.exclusiveMaximum);
    if (minimum !== null && schema.exclusiveMinimum !== true && value < minimum) {
      value = integer ? Math.ceil(minimum) : minimum;
    }
    if (exclusiveMinimum !== null && value <= exclusiveMinimum) {
      value = integer ? Math.floor(exclusiveMinimum) + 1 : exclusiveMinimum + 1;
    }
    if (maximum !== null && schema.exclusiveMaximum !== true && value > maximum) {
      value = integer ? Math.floor(maximum) : maximum;
    }
    if (exclusiveMaximum !== null && value >= exclusiveMaximum) {
      value = integer ? Math.ceil(exclusiveMaximum) - 1 : exclusiveMaximum - 1;
    }
    const step = ToolArguments.finiteOr(schema.multipleOf);
    if (step !== null && step > 0) {
      value = ToolArguments.roundUp(value, step, maximum);
    }
    return value;
  }

  /**
   * Round a number up to a multiple of a step; down instead when up passes the maximum.
   *
   * :param value: The number.
   * :param step: The step.
   * :param maximum: The maximum, or null.
   * :return: The multiple.
   */
  static roundUp(value, step, maximum) {
    // The small margins keep a value that already is a multiple from moving.
    const up = Number((Math.ceil(value / step - 1e-9) * step).toPrecision(12));
    if (maximum === null || up <= maximum) {
      return up;
    }
    return Number((Math.floor(value / step + 1e-9) * step).toPrecision(12));
  }

  /**
   * Follow a schema's local $ref, keeping the keys written next to it.
   *
   * :param schema: The schema.
   * :param root: The tool's whole schema.
   * :return: The schema it refers to, merged with its own other keys; {} when the $ref
   *   does not resolve within MAX_DEPTH steps.
   */
  static resolveRef(schema, root) {
    let current = ToolArguments.isPlain(schema) ? schema : {};
    for (let step = 0; step < ToolArguments.MAX_DEPTH && typeof current.$ref === "string"; step += 1) {
      const target = ToolArguments.pointer(root, current.$ref);
      if (target === null) {
        return {};
      }
      // A $ref with nothing next to it is the target itself, with no copy to make.
      if (Object.keys(current).length === 1) {
        current = target;
        continue;
      }
      const merged = {
        ...target,
      };
      for (const key of Object.keys(current)) {
        if (key !== "$ref") {
          merged[key] = current[key];
        }
      }
      current = merged;
    }
    return typeof current.$ref === "string" ? {} : current;
  }

  /**
   * Find the schema a local JSON pointer such as "#/$defs/Item" names.
   *
   * :param root: The tool's whole schema.
   * :param ref: The $ref text.
   * :return: The schema, or null when the pointer is not local or names nothing.
   */
  static pointer(root, ref) {
    if (ref !== "#" && !ref.startsWith("#/")) {
      return null;
    }
    let current = root;
    const steps = ref === "#" ? [] : ref.slice(2).split("/");
    for (const raw of steps) {
      let step = raw.replaceAll("~1", "/").replaceAll("~0", "~");
      try {
        step = decodeURIComponent(step);
      } catch (error) {
        return null;
      }
      if (Array.isArray(current) && /^\d+$/.test(step)) {
        current = current[Number(step)];
      } else if (ToolArguments.isPlain(current) && Object.hasOwn(current, step)) {
        current = current[step];
      } else {
        return null;
      }
    }
    return ToolArguments.isPlain(current) ? current : null;
  }

  /**
   * Resolve a schema's choices (rule 3): anyOf or oneOf take their first choice that is
   * not {"type": "null"}, merged with the schema's own keys; allOf merges its schemas.
   *
   * :param schema: The schema, with its $ref resolved.
   * :param root: The tool's whole schema.
   * :return: The resolved schema, or null when every choice is null.
   */
  static chosen(schema, root) {
    let current = schema;
    for (let step = 0; step <= ToolArguments.MAX_DEPTH; step += 1) {
      current = ToolArguments.resolveRef(current, root);
      const choices = Array.isArray(current.anyOf) ? current.anyOf : current.oneOf;
      if (Array.isArray(choices)) {
        const pick = ToolArguments.firstChoice(choices, root);
        if (pick === null) {
          return null;
        }
        current = ToolArguments.merge(ToolArguments.without(current, ["anyOf", "oneOf"]), pick);
      } else if (Array.isArray(current.allOf)) {
        let merged = ToolArguments.without(current, ["allOf"]);
        for (const part of current.allOf) {
          merged = ToolArguments.merge(merged, ToolArguments.resolveRef(part, root));
        }
        current = merged;
      } else {
        return current;
      }
    }
    return current;
  }

  /**
   * Return the first choice that is not {"type": "null"}.
   *
   * :param choices: The choices.
   * :param root: The tool's whole schema.
   * :return: The choice with its $ref resolved, or null when every choice is null.
   */
  static firstChoice(choices, root) {
    for (const choice of choices) {
      const resolved = ToolArguments.resolveRef(choice, root);
      if (ToolArguments.typeOf(resolved) !== "null") {
        return resolved;
      }
    }
    return null;
  }

  /**
   * Merge two schemas: properties are joined, required lists are joined, and any other
   * key of the second replaces the first's.
   *
   * :param first: The first schema.
   * :param second: The second schema.
   * :return: The merged schema.
   */
  static merge(first, second) {
    const merged = {
      ...first,
    };
    if (!ToolArguments.isPlain(second)) {
      return merged;
    }
    for (const key of Object.keys(second)) {
      if (key === "properties" && ToolArguments.isPlain(merged.properties) && ToolArguments.isPlain(second.properties)) {
        merged.properties = {
          ...merged.properties,
          ...second.properties,
        };
      } else if (key === "required" && Array.isArray(merged.required) && Array.isArray(second.required)) {
        const required = merged.required.slice();
        for (const item of second.required) {
          if (!required.includes(item)) {
            required.push(item);
          }
        }
        merged.required = required;
      } else {
        merged[key] = second[key];
      }
    }
    return merged;
  }

  /**
   * Copy a schema without some keys.
   *
   * :param schema: The schema.
   * :param keys: The keys to leave out.
   * :return: The copy.
   */
  static without(schema, keys) {
    const copy = {};
    for (const key of Object.keys(schema)) {
      if (!keys.includes(key)) {
        copy[key] = schema[key];
      }
    }
    return copy;
  }

  /**
   * Return a value the schema itself gives (rule 2): const, else the first enum value,
   * else default, else the first of examples, else example.
   *
   * :param schema: The schema.
   * :return: {found, value}, the value as the schema holds it.
   */
  static given(schema) {
    let value;
    let found = true;
    if (Object.hasOwn(schema, "const")) {
      value = schema.const;
    } else if (Array.isArray(schema.enum) && schema.enum.length) {
      value = schema.enum[0];
    } else if (Object.hasOwn(schema, "default")) {
      value = schema.default;
    } else if (Array.isArray(schema.examples) && schema.examples.length) {
      value = schema.examples[0];
    } else if (Object.hasOwn(schema, "example")) {
      value = schema.example;
    } else {
      found = false;
    }
    return {
      found: found,
      value: value,
    };
  }

  /**
   * Return a schema's type: the first of its types that is not null, in lower case.
   *
   * :param schema: The schema.
   * :return: The type; "null" when null is its only type; null when it names none.
   */
  static typeOf(schema) {
    const raw = schema.type;
    let list = [];
    if (Array.isArray(raw)) {
      list = raw;
    } else if (typeof raw === "string") {
      list = [raw];
    }
    let onlyNull = false;
    for (const item of list) {
      if (typeof item !== "string") {
        continue;
      }
      // Google's schemas write types in capitals, such as "OBJECT".
      const type = item.toLowerCase();
      if (type === "null") {
        onlyNull = true;
      } else {
        return type;
      }
    }
    return onlyNull ? "null" : null;
  }

  /**
   * Say whether a value has one of a schema's types.
   *
   * :param type: The schema's type field.
   * :param value: The value.
   * :return: True when it does, or when no type is named.
   */
  static fitsType(type, value) {
    let list = [];
    if (Array.isArray(type)) {
      list = type;
    } else if (typeof type === "string") {
      list = [type];
    }
    if (!list.length) {
      return true;
    }
    for (const item of list) {
      if (typeof item === "string" && ToolArguments.hasType(item.toLowerCase(), value)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a value has one JSON Schema type.
   *
   * :param type: The type, in lower case.
   * :param value: The value.
   * :return: True when it has that type.
   */
  static hasType(type, value) {
    switch (type) {
      case "string":
        return typeof value === "string";
      case "integer":
        return Number.isInteger(value);
      case "number":
        return typeof value === "number" && Number.isFinite(value);
      case "boolean":
        return typeof value === "boolean";
      case "null":
        return value === null;
      case "array":
        return Array.isArray(value);
      case "object":
        return ToolArguments.isPlain(value);
      default:
        return false;
    }
  }

  /**
   * Check a string's length and its date or email format.
   *
   * :param schema: The schema.
   * :param value: The string.
   * :return: True when it fits.
   */
  static fitsString(schema, value) {
    if (Number.isFinite(schema.minLength) && value.length < schema.minLength) {
      return false;
    }
    if (Number.isFinite(schema.maxLength) && value.length > schema.maxLength) {
      return false;
    }
    const format = typeof schema.format === "string" ? schema.format.toLowerCase() : "";
    if (format === "email") {
      return ToolArguments.EMAIL_PATTERN.test(value);
    }
    if (format === "date") {
      return ToolArguments.DATE_PATTERN.test(value) && Number.isFinite(Date.parse(value))
        && new Date(value).toISOString().slice(0, 10) === value;
    }
    return true;
  }

  /**
   * Check a number's bounds.
   *
   * :param schema: The schema.
   * :param value: The number.
   * :return: True when it fits.
   */
  static fitsNumber(schema, value) {
    const minimum = ToolArguments.finiteOr(schema.minimum);
    const maximum = ToolArguments.finiteOr(schema.maximum);
    if (minimum !== null && (value < minimum || (schema.exclusiveMinimum === true && value === minimum))) {
      return false;
    }
    if (maximum !== null && (value > maximum || (schema.exclusiveMaximum === true && value === maximum))) {
      return false;
    }
    const exclusiveMinimum = ToolArguments.finiteOr(schema.exclusiveMinimum);
    if (exclusiveMinimum !== null && value <= exclusiveMinimum) {
      return false;
    }
    const exclusiveMaximum = ToolArguments.finiteOr(schema.exclusiveMaximum);
    return exclusiveMaximum === null || value < exclusiveMaximum;
  }

  /**
   * Say whether two JSON values are equal.
   *
   * :param first: One value.
   * :param second: The other value.
   * :return: True when their JSON texts are equal, as the reference runtime compares enums.
   */
  static same(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  /**
   * Say whether a list holds a JSON value.
   *
   * :param list: The list.
   * :param value: The value.
   * :return: True when an item equals it.
   */
  static inList(list, value) {
    for (const item of list) {
      if (ToolArguments.same(item, value)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Pick the property that takes the turn's message in an agent or partner call.
   *
   * :param schema: The tool's JSON Schema.
   * :return: The first of REQUEST_FIELDS the schema declares as a string, else "request".
   */
  static requestField(schema) {
    if (!ToolArguments.isPlain(schema)) {
      return "request";
    }
    const resolved = ToolArguments.chosen(schema, schema);
    const properties = resolved !== null && ToolArguments.isPlain(resolved.properties) ? resolved.properties : {};
    for (const field of ToolArguments.REQUEST_FIELDS) {
      if (!Object.hasOwn(properties, field)) {
        continue;
      }
      const property = ToolArguments.chosen(ToolArguments.resolveRef(properties[field], schema), schema);
      if (property !== null && ToolArguments.allowsString(property)) {
        return field;
      }
    }
    return "request";
  }

  /**
   * Say whether a schema lists string among its types.
   *
   * :param schema: The schema.
   * :return: True when it does.
   */
  static allowsString(schema) {
    let list = [];
    if (Array.isArray(schema.type)) {
      list = schema.type;
    } else if (typeof schema.type === "string") {
      list = [schema.type];
    }
    for (const item of list) {
      if (typeof item === "string" && item.toLowerCase() === "string") {
        return true;
      }
    }
    return false;
  }

  /**
   * Walk a parsed result breadth-first to HARVEST_DEPTH and collect its scalars with
   * their keys, until the result has MAX_KEYS of them.
   *
   * :param root: The value to walk.
   * :param entries: The result's entries so far, {key, value}, added to here.
   * :param skipKey: A key of the root to leave out, since it was walked already, or null.
   */
  static walk(root, entries, skipKey) {
    const queue = [
      {
        value: root,
        depth: 0,
      },
    ];
    for (let head = 0; head < queue.length && entries.length < ToolArguments.MAX_KEYS; head += 1) {
      const value = queue[head].value;
      const depth = queue[head].depth;
      // A container's entries are one level deeper than it, and none deeper than the limit counts.
      if (depth >= ToolArguments.HARVEST_DEPTH) {
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== null && typeof item === "object") {
            ToolArguments.enqueue(queue, item, depth + 1);
          }
        }
        continue;
      }
      if (!ToolArguments.isPlain(value)) {
        continue;
      }
      for (const key of Object.keys(value)) {
        if (head === 0 && key === skipKey) {
          continue;
        }
        const item = value[key];
        if (ToolArguments.isScalar(item)) {
          if (entries.length >= ToolArguments.MAX_KEYS) {
            break;
          }
          entries.push({
            key: ToolArguments.keyOf(key),
            value: item,
          });
        } else if (item !== null && typeof item === "object") {
          ToolArguments.enqueue(queue, item, depth + 1);
        }
      }
    }
  }

  /**
   * Add a container to the walk's queue.
   *
   * :param queue: The queue.
   * :param value: The container.
   * :param depth: Its depth.
   */
  static enqueue(queue, value, depth) {
    queue.push({
      value: value,
      depth: depth,
    });
  }

  /**
   * Return a key or property name as it is compared: lower case, without "_" and "-".
   *
   * :param name: The key or name.
   * :return: The compared form.
   */
  static keyOf(name) {
    return String(name ?? "").toLowerCase().replace(/[_-]/g, "");
  }

  /**
   * Say whether a value is a scalar an argument may take: a string, a finite number or a
   * boolean.
   *
   * :param value: The value.
   * :return: True for a scalar.
   */
  static isScalar(value) {
    return typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
  }

  /**
   * Parse a result's text as JSON.
   *
   * :param text: The text.
   * :return: The value, or undefined when it is not JSON.
   */
  static parse(text) {
    try {
      return JSON.parse(text);
    } catch (error) {
      return undefined;
    }
  }

  /**
   * Set a property as the object's own, even for a name such as "__proto__".
   *
   * :param object: The object.
   * :param key: The property's name.
   * :param value: The value.
   */
  static put(object, key, value) {
    Object.defineProperty(object, key, {
      value: value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  /**
   * Return a value when it is a finite number, else null.
   *
   * :param value: The value.
   * :return: The number or null.
   */
  static finiteOr(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  /**
   * Say whether a value is a plain object: not null and not a list.
   *
   * :param value: The value.
   * :return: True for an object.
   */
  static isPlain(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
}
