// The scripts the page check runs inside a page's isolated world, and the search it prints.

/**
 * Holds the watcher, the script installed in every page and frame, and the small builders
 * that call it.
 *
 * The watcher runs in its own isolated world, so page scripts cannot see it or change it,
 * and it reads only the DOM, never the page's own JavaScript objects. Page text never
 * becomes code: arguments go in through JSON.stringify, and every function returns plain
 * data that call() turns into JSON text, which PageDriver parses with a size cap.
 *
 * The word lists of the search live here too, so the watcher, PageDriver and the guide's
 * printed search all use the same ones.
 */
export class DriverScripts {
  /**
   * The isolated world the watcher runs in.
   */
  static WORLD = "stage1check";

  /**
   * The binding the watcher reports dialogs through. It exists only in WORLD.
   */
  static BINDING = "__stage1q";

  /**
   * The global, in WORLD, that holds the watcher's functions.
   */
  static GLOBAL = "__stage1";

  /**
   * The roles a page can mark with the data-agent-check attribute.
   */
  static MARKS = ["key", "key-save", "input", "send", "start"];

  /**
   * The most elements one scan reads.
   */
  static MAX_ELEMENTS = 5000;

  /**
   * The most characters of text one scan or one question keeps (200 KB).
   */
  static MAX_TEXT = 204800;

  /**
   * The most elements a walk visits to find the ones it reads.
   */
  static MAX_VISITS = 50000;

  /**
   * One over the part of a scan's budget kept for buttons and links: text boxes and the
   * other controls may use all but a tenth of the elements and text.
   */
  static BUTTON_PART = 10;

  /**
   * The most characters of text the marker search reads.
   */
  static MAX_SEARCH = 4194304;

  /**
   * The most element references the watcher hands out in one document.
   */
  static MAX_REFS = 200000;

  /**
   * How close to a bottom corner, in CSS pixels, a fixed icon button counts as a launcher.
   */
  static CORNER_PX = 120;

  /**
   * The most visible buttons a panel question may hold.
   */
  static PANEL_MAX_BUTTONS = 6;

  /**
   * How long, in seconds, a click waits for its element to show, stop moving and have
   * nothing drawn over it. PageDriver's STEADY_LIMIT_MS is this in milliseconds.
   */
  static STEADY_SECONDS = 3;

  /**
   * The most buttons the check presses to show a hidden part of the reference panel.
   */
  static MAX_REVEAL_PRESSES = 3;

  /**
   * The most words a launcher or settings button may say when the check presses it to show
   * a hidden panel, so a card or a prompt that only mentions the assistant isn't pressed.
   */
  static OPENER_WORDS = 5;

  /**
   * The reference panel's selectors (runtime/ui.js and runtime/index.js).
   */
  static REFERENCE = {
    key: "#ns-key",
    apply: "#ns-apply",
    input: "#ns-input",
    send: "#ns-send",
    inputBar: ".ns-inputbar",
    settings: "details.ns-settings",
    badge: ".ns-llmbadge",
    inUse: "#ns-in-use",
    actionList: ".ns-action-status .ns-action-list",
    connectOtari: "#ns-connect-otari",
    connectOpenRouter: "#ns-connect-openrouter",
  };

  /**
   * The reference panel's profile hint, read when the key was not saved.
   */
  static PROFILE_HINT = "#ns-profile-hint";

  /**
   * Words that make a field a key field.
   */
  static KEY_WORDS = ["api key", "key", "token", "secret"];

  /**
   * Key prefixes a key field may show.
   */
  static KEY_PREFIXES = ["sk-", "otk_", "AIza", "hf_", "gsk_"];

  /**
   * Words in a label, placeholder or aria-label that suggest a message box.
   */
  static MESSAGE_WORDS = ["ask", "message", "chat", "question", "prompt", "type", "say", "write", "request"];

  /**
   * Words in a container's id, class, aria-label or role that suggest a chat.
   */
  static CHAT_CONTAINER_WORDS = ["chat", "assistant", "agent", "bot", "conversation", "messages", "copilot"];

  /**
   * Words that make a field something other than a message box.
   */
  static AVOID_FIELD_WORDS = ["name", "email", "address", "phone", "search", "coupon", "promo", "newsletter", "zip", "postal", "city", "card"];

  /**
   * Words of a send-like button.
   */
  static SEND_WORDS = ["send", "submit", "ask", "go", "enter"];

  /**
   * Words of a button that saves a typed key.
   */
  static SAVE_WORDS = ["save", "apply", "use", "start", "set", "ok", "continue", "done", "submit"];

  /**
   * The save words that win over the others, so "Save" is pressed before "Use ..." next to it.
   */
  static SAVING_WORDS = ["save", "apply", "submit"];

  /**
   * Words of a button that turns the key off rather than saving it, such as "Use Zero-Key
   * Mode".
   */
  static KEYLESS_WORDS = ["zero key", "no key", "without a key", "without key", "keyless", "demo", "clear", "reset", "forget", "skip"];

  /**
   * Words of a chat launcher.
   */
  static LAUNCHER_WORDS = ["chat", "ask", "assistant", "help", "talk", "support"];

  /**
   * Words of a start button.
   */
  static START_WORDS = ["run", "start", "ask", "generate", "analyse", "analyze", "audit", "plan", "try", "check", "go", "begin", "search"];

  /**
   * Words of a summary or button that opens settings.
   */
  static SETTINGS_WORDS = ["settings", "api key", "model", "set up", "setup", "configure", "preferences"];

  /**
   * Words of a box to tick when the send button stays disabled.
   */
  static AGREE_WORDS = ["agree", "accept", "terms", "consent"];

  /**
   * Words of a field that holds an email address or a user name, for sign-in forms.
   */
  static USER_WORDS = ["email", "e mail", "user", "username", "user name", "login"];

  /**
   * What the check never clicks.
   */
  static NEVER_CLICK = ["sign in", "log in", "login", "sign up", "signup", "log out", "logout", "register", "create account", "pay", "purchase", "buy", "checkout", "order now", "delete", "remove", "subscribe", "unsubscribe", "connect with"];

  /**
   * A button text that starts with a refusal word.
   */
  static NEGATIVE = /^(no|cancel|decline|deny|don'?t|do not|not now|keep|back|close|stop|reject|dismiss|never mind)\b/i;

  /**
   * Page titles that start a bot challenge.
   */
  static CHALLENGE_TITLES = ["Just a moment", "Attention Required", "Checking your browser", "Vercel Security Checkpoint", "DDoS-Guard", "Access denied", "Please wait"];

  /**
   * The watcher: defines globalThis.__stage1 in WORLD and reports dialogs through
   * the binding. It installs only where the binding exists, which is only in WORLD.
   */
  static WATCHER = DriverScripts.watcherSource();

  /**
   * Build an expression that runs one watcher function in the isolated world and gives its
   * result as JSON text, or null when the watcher is missing.
   *
   * :param name: The function's name, such as "scan".
   * :param args: Its arguments, as JSON-safe values.
   * :return: The expression, for Runtime.evaluate.
   */
  static call(name, args = []) {
    const parts = [String(name)];
    for (const arg of args) {
      parts.push(arg === undefined ? null : arg);
    }
    // The name and arguments are one JSON array, so page text can only ever be data.
    return `(function (s, c) { if (!s || typeof s[c[0]] !== "function") { return null; } var v = s[c[0]].apply(s, c.slice(1)); return v === undefined ? null : JSON.stringify(v); })(globalThis.${DriverScripts.GLOBAL}, ${DriverScripts.codeLiteral(parts)})`;
  }

  /**
   * The characters JSON leaves as they are that other code contexts treat specially, such
   * as "</script>" in HTML, with the escape that stands for each inside a JSON string.
   */
  static UNSAFE_CODE_CHARS = {
    "<": "\\u003c",
    ">": "\\u003e",
    "/": "\\u002f",
    "\u2028": "\\u2028",
    "\u2029": "\\u2029",
  };

  /**
   * Write a value as a JavaScript literal: its JSON, with UNSAFE_CODE_CHARS escaped. Those
   * characters only appear inside JSON strings, where the escapes read back the same.
   *
   * :param value: A JSON-safe value.
   * :return: The literal.
   */
  static codeLiteral(value) {
    return JSON.stringify(value).replace(/[<>\/\u2028\u2029]/g, DriverScripts.escapeCodeChar);
  }

  /**
   * Give the escape of one character from UNSAFE_CODE_CHARS.
   *
   * :param found: The character.
   * :return: Its escape.
   */
  static escapeCodeChar(found) {
    return DriverScripts.UNSAFE_CODE_CHARS[found];
  }

  /**
   * Give the parameters that install the watcher in every new document of a target.
   *
   * :return: Parameters for Page.addScriptToEvaluateOnNewDocument.
   */
  static scriptParams() {
    return {
      source: DriverScripts.WATCHER,
      worldName: DriverScripts.WORLD,
      runImmediately: true,
    };
  }

  /**
   * Give the parameters that add the watcher's binding to its world only.
   *
   * :return: Parameters for Runtime.addBinding.
   */
  static bindingParams() {
    return {
      name: DriverScripts.BINDING,
      executionContextName: DriverScripts.WORLD,
    };
  }

  /**
   * Describe the search for the key field, the message box and the start button, as plain
   * lines for the guide and for page.runs messages.
   *
   * :return: The lines, in the order the search runs.
   */
  static searchText() {
    return [
      `Marks: elements with data-agent-check set to ${DriverScripts.listText(DriverScripts.MARKS, "or")} are used first; a missing mark falls back to the steps below.`,
      `The reference layout: ${DriverScripts.REFERENCE.key}, ${DriverScripts.REFERENCE.apply}, ${DriverScripts.REFERENCE.input} and ${DriverScripts.REFERENCE.send}. When the key field or the message box is hidden or off screen, the check presses up to ${DriverScripts.MAX_REVEAL_PRESSES} buttons until it shows, each on screen, never one of the panel's own and never one saying close or a word like it: first a button or link that names its hidden part of the page (by aria-controls, data-target, data-bs-target or a #link), then a button close to it, in the nearest part of the page that shows, saying ${DriverScripts.listText(DriverScripts.SETTINGS_WORDS, "or")}, then anywhere a button of at most ${DriverScripts.OPENER_WORDS} words saying one of those, then a launcher of at most ${DriverScripts.OPENER_WORDS} words (see No box). For the message box, the launcher comes before the settings button. When the key field still doesn't show, a key field the page shows instead, found as below, is used.`,
      `Key field: a visible password field, or a field whose label, name, id, placeholder, aria-label or autocomplete says ${DriverScripts.listText(DriverScripts.KEY_WORDS, "or")}, or that shows a key prefix (${DriverScripts.KEY_PREFIXES.join(", ")}). Search and email fields never count, nor a password field in a form with an email or user-name field. When none shows, the check opens one closed <details>, or presses up to 3 buttons, saying ${DriverScripts.listText(DriverScripts.SETTINGS_WORDS, "or")}, and looks again.`,
      `Saving the key: a <select> next to the key field that names the key's provider is set, then the nearest button saying ${DriverScripts.listText(DriverScripts.SAVE_WORDS, "or")} is pressed, or Enter. Among buttons equally near, one saying ${DriverScripts.listText(DriverScripts.SAVING_WORDS, "or")} comes first, and one saying ${DriverScripts.listText(DriverScripts.KEYLESS_WORDS, "or")} is never pressed. When the save reloads a page whose chat a launcher opened, the search for the message box runs again on the new page.`,
      `Message box: the visible text field, textarea, editable area or textbox with the best score of 2 or more, in the page, its frames and open shadow roots: +3 when its label, placeholder or aria-label says ${DriverScripts.listText(DriverScripts.MESSAGE_WORDS, "or")}; +2 for a textarea or an editable area; +2 inside a container named ${DriverScripts.listText(DriverScripts.CHAT_CONTAINER_WORDS, "or")}; +1 with a send-like button next to it; -3 for a ${DriverScripts.listText(DriverScripts.AVOID_FIELD_WORDS, "or")} field, or one in a form with such fields.`,
      `No box: one launcher (a button or link saying ${DriverScripts.listText(DriverScripts.LAUNCHER_WORDS, "or")}, or an icon-only button fixed near a bottom corner) is pressed and the search runs again; else one start button (${DriverScripts.listText(DriverScripts.START_WORDS, "or")}). At most 3 clicks, then once more at phone size (390 x 844).`,
      "Sending: the check types the message and presses Enter. When no model request goes out within 5 seconds and the message is still in the box, it presses the send button (when that button is disabled, it ticks one agree, accept, terms or consent box next to the chat, once); either way it waits 10 seconds more. When a box gives no request at all, it tries the next one (at most 3).",
      `Clicking: before it types into a field or presses a button, the check opens each closed <details> around it by its summary. It then waits up to ${DriverScripts.STEADY_SECONDS} seconds for the element to show, stop moving and have nothing drawn over its center, and clicks there.`,
      `Never clicked: ${DriverScripts.listText(DriverScripts.NEVER_CLICK, "or")}.`,
    ];
  }

  /**
   * Join words into a plain list, such as "a, b or c".
   *
   * :param words: The words.
   * :param last: The word before the last item, such as "or".
   * :return: The list as text.
   */
  static listText(words, last) {
    if (words.length < 2) {
      return words.join("");
    }
    return `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
  }

  /**
   * Build the watcher's source from its parts and the constants it needs.
   *
   * :return: The script's source text.
   */
  static watcherSource() {
    const config = {
      global: DriverScripts.GLOBAL,
      binding: DriverScripts.BINDING,
      marks: DriverScripts.MARKS,
      maxElements: DriverScripts.MAX_ELEMENTS,
      maxText: DriverScripts.MAX_TEXT,
      maxVisits: DriverScripts.MAX_VISITS,
      buttonPart: DriverScripts.BUTTON_PART,
      maxSearch: DriverScripts.MAX_SEARCH,
      maxRefs: DriverScripts.MAX_REFS,
      corner: DriverScripts.CORNER_PX,
      panelMax: DriverScripts.PANEL_MAX_BUTTONS,
      reference: DriverScripts.REFERENCE,
      profileHint: DriverScripts.PROFILE_HINT,
      negative: DriverScripts.NEGATIVE.source,
      challenge: DriverScripts.CHALLENGE_TITLES,
      userWords: DriverScripts.USER_WORDS,
    };
    return [
      "(function (C) {",
      "  \"use strict\";",
      "  if (globalThis[C.global] !== undefined) { return; }",
      "  var notify = globalThis[C.binding];",
      "  // The binding exists only in the check's own world, so without it this is the page's world.",
      "  if (typeof notify !== \"function\") { return; }",
      "  var NEGATIVE = new RegExp(C.negative, \"i\");",
      "  var TEXT_TYPES = [\"text\", \"search\", \"email\", \"url\", \"tel\", \"password\", \"number\"];",
      "  var BUTTON_TYPES = [\"button\", \"submit\", \"reset\", \"image\"];",
      "  var OPTS = { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: [\"open\", \"style\", \"class\", \"hidden\", \"role\", \"aria-modal\", \"aria-hidden\"] };",
      "  var elements = [];",
      "  var refs = new WeakMap();",
      "  var firstSeen = new WeakMap();",
      "  var entries = [];",
      "  var reported = new WeakMap();",
      "  var roots = [];",
      "  var pendingDialogs = [];",
      "  var sweep = true;",
      "  var baselined = false;",
      "  var quietEntries = [];",
      "  var observed = new WeakSet();",
      "  var inputBox = null;",
      "  var seq = 0;",
      "  var budget = 0;",
      "",
      "  function clip(text, max) {",
      "    var value = text === null || text === undefined ? \"\" : String(text);",
      "    value = value.replace(/\\s+/g, \" \").trim();",
      "    if (value.length > max) { value = value.slice(0, max); }",
      "    budget += value.length;",
      "    return value;",
      "  }",
      "  function refOf(el) {",
      "    var ref = refs.get(el);",
      "    if (ref !== undefined) { return ref; }",
      "    if (elements.length >= C.maxRefs) { return -1; }",
      "    ref = elements.length;",
      "    elements.push(el);",
      "    refs.set(el, ref);",
      "    if (!firstSeen.has(el)) { firstSeen.set(el, Date.now()); }",
      "    return ref;",
      "  }",
      "  function byRef(ref) {",
      "    if (typeof ref !== \"number\" || ref < 0 || ref >= elements.length) { return null; }",
      "    var el = elements[ref];",
      "    return el && el.isConnected ? el : null;",
      "  }",
      "  function tagOf(el) { return String(el && el.tagName ? el.tagName : \"\").toLowerCase(); }",
      "  function attr(el, name) {",
      "    var value = el && el.getAttribute ? el.getAttribute(name) : null;",
      "    return value === null || value === undefined ? \"\" : String(value);",
      "  }",
      "  function hasClass(el, name) { return (\" \" + attr(el, \"class\") + \" \").replace(/\\s+/g, \" \").indexOf(\" \" + name + \" \") >= 0; }",
      "  function winOf(el) {",
      "    var doc = el && el.ownerDocument ? el.ownerDocument : null;",
      "    return doc && doc.defaultView ? doc.defaultView : window;",
      "  }",
      "  function frameOf(el) {",
      "    var win = winOf(el);",
      "    if (win === window) { return null; }",
      "    try { return win.frameElement || null; } catch (error) { return null; }",
      "  }",
      "  function parentOf(node) {",
      "    if (node.parentElement) { return node.parentElement; }",
      "    var root = node.getRootNode ? node.getRootNode() : null;",
      "    return root && root.host ? root.host : null;",
      "  }",
      "  function styleOf(el) {",
      "    try { return winOf(el).getComputedStyle(el); } catch (error) { return null; }",
      "  }",
      "  function shown(el) {",
      "    if (!el || !el.isConnected || !el.getBoundingClientRect) { return false; }",
      "    var r = el.getBoundingClientRect();",
      "    if (!(r.width > 0 && r.height > 0)) { return false; }",
      "    if (typeof el.checkVisibility === \"function\") { return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); }",
      "    var style = styleOf(el);",
      "    return !style || (style.visibility !== \"hidden\" && style.display !== \"none\" && style.opacity !== \"0\");",
      "  }",
      "  function visible(el) {",
      "    if (!shown(el)) { return false; }",
      "    var frame = frameOf(el);",
      "    var guard = 0;",
      "    while (frame && guard < 10) {",
      "      if (!shown(frame)) { return false; }",
      "      frame = frameOf(frame);",
      "      guard += 1;",
      "    }",
      "    return true;",
      "  }",
      "  function offsetOf(el) {",
      "    var x = 0;",
      "    var y = 0;",
      "    var frame = frameOf(el);",
      "    var guard = 0;",
      "    while (frame && guard < 10) {",
      "      var r = frame.getBoundingClientRect();",
      "      var style = styleOf(frame);",
      "      x += r.left + (frame.clientLeft || 0) + (style ? parseFloat(style.paddingLeft) || 0 : 0);",
      "      y += r.top + (frame.clientTop || 0) + (style ? parseFloat(style.paddingTop) || 0 : 0);",
      "      frame = frameOf(frame);",
      "      guard += 1;",
      "    }",
      "    return { x: x, y: y };",
      "  }",
      "  function rectOf(el) {",
      "    var r = el.getBoundingClientRect();",
      "    var offset = offsetOf(el);",
      "    return { x: Math.round(r.left + offset.x), y: Math.round(r.top + offset.y), width: Math.round(r.width), height: Math.round(r.height) };",
      "  }",
      "  function observe(root) {",
      "    if (!root || observed.has(root)) { return; }",
      "    observed.add(root);",
      "    try { observer.observe(root, OPTS); } catch (error) { return; }",
      "  }",
      "  // Visit the elements under one root in document order, open shadow roots right after their host.",
      "  function walkTree(root, state) {",
      "    var stack = [];",
      "    var child = root.lastElementChild;",
      "    while (child) { stack.push(child); child = child.previousElementSibling; }",
      "    while (stack.length > 0 && state.count < state.limit && !state.stop) {",
      "      var node = stack.pop();",
      "      state.count += 1;",
      "      state.visit(node, state);",
      "      var kid = node.lastElementChild;",
      "      while (kid) { stack.push(kid); kid = kid.previousElementSibling; }",
      "      if (node.shadowRoot) {",
      "        observe(node.shadowRoot);",
      "        var inner = node.shadowRoot.lastElementChild;",
      "        while (inner) { stack.push(inner); inner = inner.previousElementSibling; }",
      "      }",
      "      if (state.frames && (node.tagName === \"IFRAME\" || node.tagName === \"FRAME\")) {",
      "        var doc = null;",
      "        try { doc = node.contentDocument; } catch (error) { doc = null; }",
      "        if (doc) { state.frames.push(doc); }",
      "      }",
      "    }",
      "  }",
      "  // Walk the document, then each same-origin frame, so the top document comes first.",
      "  function walkAll(visit, limit, withFrames) {",
      "    var state = { count: 0, limit: limit, visit: visit, frames: withFrames ? [] : null, doc: document, stop: false };",
      "    walkTree(document, state);",
      "    if (withFrames) {",
      "      for (var i = 0; i < state.frames.length && state.count < limit && !state.stop; i += 1) {",
      "        state.doc = state.frames[i];",
      "        walkTree(state.frames[i], state);",
      "      }",
      "    }",
      "    return state;",
      "  }",
      "  function walkUnder(root, visit, limit) {",
      "    var state = { count: 0, limit: limit, visit: visit, frames: null, doc: document, stop: false };",
      "    walkTree(root, state);",
      "    return state;",
      "  }",
      "  // A frame is covered when the top document's world reaches it through same-origin frames.",
      "  function covered() {",
      "    if (window === window.top) { return false; }",
      "    var win = window;",
      "    var guard = 0;",
      "    while (win !== win.top && guard < 20) {",
      "      var owner = null;",
      "      try { owner = win.frameElement; } catch (error) { owner = null; }",
      "      if (!owner) { return false; }",
      "      win = win.parent;",
      "      guard += 1;",
      "    }",
      "    return true;",
      "  }",
      "  function isButton(el) {",
      "    var tag = tagOf(el);",
      "    if (tag === \"button\") { return true; }",
      "    if (tag === \"input\") { return BUTTON_TYPES.indexOf(attr(el, \"type\").toLowerCase()) >= 0; }",
      "    return attr(el, \"role\").toLowerCase() === \"button\";",
      "  }",
      "  function textOf(el) {",
      "    if (tagOf(el) === \"input\") { return clip(el.value || attr(el, \"value\"), 100); }",
      "    return clip(el.textContent, 100);",
      "  }",
      "  function labelOf(el) {",
      "    var parts = [];",
      "    var aria = attr(el, \"aria-label\");",
      "    if (aria) { parts.push(aria); }",
      "    var by = attr(el, \"aria-labelledby\");",
      "    if (by && el.ownerDocument) {",
      "      var ids = by.split(/\\s+/);",
      "      for (var i = 0; i < ids.length && i < 5; i += 1) {",
      "        var target = ids[i] ? el.ownerDocument.getElementById(ids[i]) : null;",
      "        if (target) { parts.push(target.textContent); }",
      "      }",
      "    }",
      "    var labels = el.labels;",
      "    if (labels) {",
      "      for (var j = 0; j < labels.length && j < 5; j += 1) { parts.push(labels[j].textContent); }",
      "    }",
      "    var title = attr(el, \"title\");",
      "    if (title) { parts.push(title); }",
      "    return clip(parts.join(\" \"), 200);",
      "  }",
      "  function contextOf(el, max) {",
      "    var parts = [];",
      "    var node = parentOf(el);",
      "    for (var depth = 0; node && depth < 8; depth += 1) {",
      "      if (node.nodeType === 1) { parts.push(attr(node, \"id\"), attr(node, \"class\"), attr(node, \"aria-label\"), attr(node, \"role\")); }",
      "      node = parentOf(node);",
      "    }",
      "    return clip(parts.join(\" \"), max);",
      "  }",
      "  function ancestor(el, depth) {",
      "    var node = el;",
      "    for (var i = 0; i < depth; i += 1) {",
      "      var up = parentOf(node);",
      "      if (!up || tagOf(up) === \"body\" || tagOf(up) === \"html\") { break; }",
      "      node = up;",
      "    }",
      "    return node;",
      "  }",
      "  function closestWith(el, test) {",
      "    var node = el;",
      "    for (var guard = 0; node && guard < 60; guard += 1) {",
      "      if (node.nodeType === 1 && test(node)) { return node; }",
      "      node = parentOf(node);",
      "    }",
      "    return null;",
      "  }",
      "  function disabledOf(el) {",
      "    return el.disabled === true || el.readOnly === true || attr(el, \"aria-disabled\") === \"true\";",
      "  }",
      "  function fieldWords(el) {",
      "    return clip([tagOf(el) === \"input\" ? attr(el, \"type\") || \"text\" : tagOf(el), attr(el, \"name\"), attr(el, \"id\"), attr(el, \"autocomplete\"), labelOf(el), attr(el, \"placeholder\")].join(\" \"), 160);",
      "  }",
      "  function isFieldTag(el) {",
      "    var tag = tagOf(el);",
      "    if (tag === \"textarea\" || tag === \"select\") { return true; }",
      "    return tag === \"input\" && TEXT_TYPES.indexOf((attr(el, \"type\") || \"text\").toLowerCase()) >= 0;",
      "  }",
      "  function formOf(el) {",
      "    var form = el.form || closestWith(el, function (node) { return tagOf(node) === \"form\"; });",
      "    var out = [];",
      "    if (!form) { return out; }",
      "    walkUnder(form, function (node, state) {",
      "      if (node !== el && isFieldTag(node)) { out.push(fieldWords(node)); }",
      "      if (out.length >= 20) { state.stop = true; }",
      "    }, 300);",
      "    return out;",
      "  }",
      "  function buttonsIn(container, limit) {",
      "    var out = [];",
      "    walkUnder(container, function (node, state) {",
      "      if (isButton(node)) { out.push(node); }",
      "      if (out.length >= limit) { state.stop = true; }",
      "    }, 2000);",
      "    return out;",
      "  }",
      "  function nearTexts(el, depth) {",
      "    var list = buttonsIn(ancestor(el, depth), 20);",
      "    var out = [];",
      "    for (var i = 0; i < list.length; i += 1) { out.push(textOf(list[i]) || labelOf(list[i])); }",
      "    return out;",
      "  }",
      "  function fixedCorner(el, rect) {",
      "    var fixed = false;",
      "    var node = el;",
      "    for (var depth = 0; node && depth < 6 && !fixed; depth += 1) {",
      "      var style = node.nodeType === 1 ? styleOf(node) : null;",
      "      if (style && style.position === \"fixed\") { fixed = true; }",
      "      node = parentOf(node);",
      "    }",
      "    if (!fixed) { return false; }",
      "    var width = window.innerWidth || 0;",
      "    var height = window.innerHeight || 0;",
      "    var nearBottom = rect.y + rect.height >= height - C.corner;",
      "    return nearBottom && (rect.x <= C.corner || rect.x + rect.width >= width - C.corner);",
      "  }",
      "  function editableRoot(el) {",
      "    if (!el.isContentEditable) { return false; }",
      "    var up = parentOf(el);",
      "    return !(up && up.isContentEditable);",
      "  }",
      "  function query(selector) {",
      "    try { return document.querySelector(selector); } catch (error) { return null; }",
      "  }",
      "  function summaryOf(details) {",
      "    for (var kid = details.firstElementChild; kid; kid = kid.nextElementSibling) { if (tagOf(kid) === \"summary\") { return kid; } }",
      "    return null;",
      "  }",
      "  function fieldRecord(el, frame) {",
      "    var tag = tagOf(el);",
      "    var editable = !(tag === \"input\" || tag === \"textarea\");",
      "    var type = tag === \"input\" ? (attr(el, \"type\") || \"text\").toLowerCase() : (tag === \"textarea\" ? \"textarea\" : \"editable\");",
      "    return { ref: refOf(el), tag: tag, type: type, label: labelOf(el), name: clip(attr(el, \"name\"), 100), id: clip(attr(el, \"id\"), 100),",
      "      placeholder: clip(attr(el, \"placeholder\") || attr(el, \"aria-placeholder\") || attr(el, \"data-placeholder\"), 200),",
      "      autocomplete: clip(attr(el, \"autocomplete\"), 60), context: contextOf(el, 300), form: formOf(el), visible: visible(el),",
      "      disabled: disabledOf(el), rect: rectOf(el), seen: firstSeen.get(el) || Date.now(), editable: editable, near: nearTexts(el, 3), frame: frame };",
      "  }",
      "  function buttonRecord(el) {",
      "    var tag = tagOf(el);",
      "    var rect = rectOf(el);",
      "    var text = textOf(el);",
      "    return { ref: refOf(el), tag: tag, type: (attr(el, \"type\") || \"\").toLowerCase(), text: text, label: labelOf(el), context: tag === \"a\" ? \"\" : contextOf(el, 120),",
      "      visible: visible(el), disabled: disabledOf(el), rect: rect, fixedCorner: fixedCorner(el, rect), iconOnly: text === \"\",",
      "      href: tag === \"a\" ? clip(attr(el, \"href\"), 300) : \"\", offside: offside(el), id: clip(attr(el, \"id\"), 100) };",
      "  }",
      "  // Whether an element lies wholly left or right of its window, as in a drawer moved off screen: pages rarely scroll sideways, so a visitor can't reach it.",
      "  function offside(el) {",
      "    var r = el.getBoundingClientRect();",
      "    var width = winOf(el).innerWidth || 0;",
      "    return r.width > 0 && (r.left + r.width <= 0 || r.left >= width);",
      "  }",
      "  // Whether any part of an element's box is inside its window.",
      "  function inView(el) {",
      "    var r = el.getBoundingClientRect();",
      "    var win = winOf(el);",
      "    return r.width > 0 && r.height > 0 && r.left + r.width > 0 && r.top + r.height > 0 && r.left < (win.innerWidth || 0) && r.top < (win.innerHeight || 0);",
      "  }",
      "  function markOf(marks, key) { return marks[key] ? refOf(marks[key]) : null; }",
      "  function scan() {",
      "    budget = 0;",
      "    var title = clip(document.title, 300);",
      "    if (covered()) { return { url: location.href, title: title, covered: true }; }",
      "    var found = { fields: [], checks: [], selects: [], details: [], frames: [], buttons: [], links: [], marks: {} };",
      "    var state = walkAll(function (node, walk) {",
      "      var tag = tagOf(node);",
      "      var mark = attr(node, \"data-agent-check\");",
      "      if (mark && C.marks.indexOf(mark) >= 0 && !found.marks[mark] && visible(node)) { found.marks[mark] = node; }",
      "      var inFrame = walk.doc !== document;",
      "      if (tag === \"input\") {",
      "        var type = (attr(node, \"type\") || \"text\").toLowerCase();",
      "        if (type === \"checkbox\") { found.checks.push(node); }",
      "        else if (TEXT_TYPES.indexOf(type) >= 0) { found.fields.push([node, inFrame]); }",
      "        else if (BUTTON_TYPES.indexOf(type) >= 0) { found.buttons.push(node); }",
      "      } else if (tag === \"textarea\") { found.fields.push([node, inFrame]); }",
      "      else if (tag === \"select\") { found.selects.push(node); }",
      "      else if (tag === \"button\") { found.buttons.push(node); }",
      "      else if (tag === \"a\") { if (attr(node, \"role\").toLowerCase() === \"button\") { found.buttons.push(node); } else if (node.hasAttribute && node.hasAttribute(\"href\")) { found.links.push(node); } }",
      "      else if (tag === \"details\") { found.details.push(node); }",
      "      else if (tag === \"iframe\" || tag === \"frame\") { found.frames.push(node); }",
      "      else {",
      "        var role = attr(node, \"role\").toLowerCase();",
      "        if (role === \"button\") { found.buttons.push(node); }",
      "        else if (role === \"textbox\" || editableRoot(node)) { found.fields.push([node, inFrame]); }",
      "      }",
      "    }, C.maxVisits, true);",
      "    var out = { url: location.href, title: title, covered: false,",
      "      marks: { key: markOf(found.marks, \"key\"), keySave: markOf(found.marks, \"key-save\"), input: markOf(found.marks, \"input\"), send: markOf(found.marks, \"send\"), start: markOf(found.marks, \"start\") },",
      "      reference: referenceRefs(), fields: [], buttons: [], selects: [], details: [], frames: [], checks: [], signIn: false, challengeTitle: false,",
      "      truncated: state.count >= C.maxVisits };",
      "    var count = 0;",
      "    // Fields and the other controls leave a part of the budget, so buttons and links, where launchers and start buttons are, always get some of it, while a big form still fits.",
      "    var shareCount = C.maxElements - Math.floor(C.maxElements / C.buttonPart);",
      "    var shareText = C.maxText - Math.floor(C.maxText / C.buttonPart);",
      "    function room(maxCount, maxText) {",
      "      if (count >= maxCount || budget >= maxText) { out.truncated = true; return false; }",
      "      count += 1;",
      "      return true;",
      "    }",
      "    var i = 0;",
      "    for (i = 0; i < found.fields.length && room(shareCount, shareText); i += 1) { out.fields.push(fieldRecord(found.fields[i][0], found.fields[i][1])); }",
      "    for (i = 0; i < found.checks.length && room(shareCount, shareText); i += 1) {",
      "      var check = found.checks[i];",
      "      out.checks.push({ ref: refOf(check), label: labelOf(check), checked: check.checked === true, visible: visible(check), disabled: disabledOf(check), context: contextOf(check, 120) });",
      "    }",
      "    for (i = 0; i < found.selects.length && room(shareCount, shareText); i += 1) {",
      "      var select = found.selects[i];",
      "      var options = [];",
      "      var list = select.options || [];",
      "      for (var k = 0; k < list.length && k < 50; k += 1) { options.push(clip(list[k].textContent, 80)); }",
      "      out.selects.push({ ref: refOf(select), options: options, context: contextOf(select, 120), visible: visible(select) });",
      "    }",
      "    for (i = 0; i < found.details.length && room(shareCount, shareText); i += 1) {",
      "      var details = found.details[i];",
      "      var summary = summaryOf(details);",
      "      out.details.push({ ref: refOf(details), summary: summary ? clip(summary.textContent, 100) : \"\", summaryRef: summary ? refOf(summary) : null, open: details.open === true, visible: visible(details) });",
      "    }",
      "    for (i = 0; i < found.frames.length && room(shareCount, shareText); i += 1) {",
      "      var frame = found.frames[i];",
      "      var reachable = null;",
      "      try { reachable = frame.contentDocument; } catch (error) { reachable = null; }",
      "      out.frames.push({ src: clip(frame.src || attr(frame, \"src\"), 300), crossOrigin: !reachable, visible: visible(frame), rect: rectOf(frame) });",
      "    }",
      "    for (i = 0; i < found.buttons.length && room(C.maxElements, C.maxText); i += 1) { out.buttons.push(buttonRecord(found.buttons[i])); }",
      "    for (i = 0; i < found.links.length && room(C.maxElements, C.maxText); i += 1) { out.buttons.push(buttonRecord(found.links[i])); }",
      "    out.signIn = signInForm(out.fields);",
      "    var lower = title.toLowerCase();",
      "    for (i = 0; i < C.challenge.length; i += 1) { if (lower.indexOf(C.challenge[i].toLowerCase()) === 0) { out.challengeTitle = true; } }",
      "    return out;",
      "  }",
      "  function signInForm(fields) {",
      "    for (var i = 0; i < fields.length; i += 1) {",
      "      var field = fields[i];",
      "      if (field.type !== \"password\" || !field.visible) { continue; }",
      "      for (var j = 0; j < field.form.length; j += 1) {",
      "        var words = \" \" + field.form[j].toLowerCase().replace(/[^a-z0-9]+/g, \" \") + \" \";",
      "        for (var k = 0; k < C.userWords.length; k += 1) { if (words.indexOf(\" \" + C.userWords[k] + \" \") >= 0) { return true; } }",
      "      }",
      "    }",
      "    return false;",
      "  }",
      "  function referenceRefs() {",
      "    var R = C.reference;",
      "    var settings = query(R.settings);",
      "    var summary = settings ? summaryOf(settings) : null;",
      "    var key = query(R.key);",
      "    var apply = query(R.apply);",
      "    var input = query(R.input);",
      "    var send = query(R.send);",
      "    return { key: key ? refOf(key) : null, apply: apply ? refOf(apply) : null, input: input ? refOf(input) : null, send: send ? refOf(send) : null,",
      "      settings: summary ? refOf(summary) : null, settingsOpen: settings ? settings.open === true : false };",
      "  }",
      "  // The box of an element, scrolled into view first unless scroll is false, with whether it shows and whether a click at its center would reach it.",
      "  function rect(ref, scroll) {",
      "    var el = byRef(ref);",
      "    if (!el) { return null; }",
      "    // An instant scroll, so a page with smooth scrolling has the element in place before its box is read and clicked.",
      "    if (scroll !== false) { try { el.scrollIntoView({ block: \"center\", inline: \"center\", behavior: \"instant\" }); } catch (error) { error = null; } }",
      "    var out = rectOf(el);",
      "    out.visible = visible(el);",
      "    out.hits = hitsAt(el);",
      "    return out;",
      "  }",
      "  // Whether the element at the center of el's box is el, a part of it, or its label, so a click there reaches el, not a cover drawn over it.",
      "  function hitsAt(el) {",
      "    var r = el.getBoundingClientRect();",
      "    if (!(r.width > 0 && r.height > 0)) { return false; }",
      "    var root = el.getRootNode ? el.getRootNode() : null;",
      "    if (!root || typeof root.elementFromPoint !== \"function\") { root = el.ownerDocument; }",
      "    var hit = null;",
      "    try { hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); } catch (error) { hit = null; }",
      "    for (var guard = 0; hit && guard < 60; guard += 1) {",
      "      if (hit === el || (tagOf(hit) === \"label\" && hit.control === el)) { return true; }",
      "      hit = parentOf(hit);",
      "    }",
      "    return false;",
      "  }",
      "  // The closed <details> around an element, outermost first, with their summaries. A details whose summary holds the element is left out, since its summary shows while it is closed.",
      "  function closedAround(ref) {",
      "    var el = byRef(ref);",
      "    var out = [];",
      "    if (!el) { return out; }",
      "    for (var node = parentOf(el), guard = 0; node && guard < 60; node = parentOf(node), guard += 1) {",
      "      if (tagOf(node) !== \"details\" || node.open === true) { continue; }",
      "      var summary = summaryOf(node);",
      "      if (!(summary && summary.contains(el))) { out.unshift({ ref: refOf(node), summary: summary ? refOf(summary) : null }); }",
      "    }",
      "    return out.slice(0, 5);",
      "  }",
      "  // Whether a visitor could see an element: it shows, and once scrolled to, part of it is in its window. Null when it is gone.",
      "  function showing(ref) {",
      "    var el = byRef(ref);",
      "    if (!el) { return null; }",
      "    if (!visible(el)) { return false; }",
      "    try { el.scrollIntoView({ block: \"center\", inline: \"center\", behavior: \"instant\" }); } catch (error) { error = null; }",
      "    return inView(el);",
      "  }",
      "  // The buttons and links that name a hidden or off-screen part around the element, or the element itself: by aria-controls, data-target, data-bs-target or an href of #id. They open that part on many pages; one naming a part that shows only scrolls.",
      "  function controlsOf(ref) {",
      "    var el = byRef(ref);",
      "    var out = [];",
      "    if (!el) { return out; }",
      "    var ids = {};",
      "    for (var node = el, guard = 0; node && guard < 60; node = parentOf(node), guard += 1) {",
      "      var id = node.nodeType === 1 ? attr(node, \"id\") : \"\";",
      "      if (id && (!visible(node) || offside(node))) { ids[id] = true; }",
      "    }",
      "    walkAll(function (item, state) {",
      "      var tag = tagOf(item);",
      "      if (!isButton(item) && !(tag === \"a\" && item.hasAttribute && item.hasAttribute(\"href\"))) { return; }",
      "      var names = attr(item, \"aria-controls\").split(/\\s+/);",
      "      var targets = [attr(item, \"data-target\"), attr(item, \"data-bs-target\"), tag === \"a\" ? attr(item, \"href\") : \"\"];",
      "      for (var t = 0; t < targets.length; t += 1) { if (targets[t].charAt(0) === \"#\") { names.push(targets[t].slice(1)); } }",
      "      for (var n = 0; n < names.length; n += 1) {",
      "        if (names[n] && Object.prototype.hasOwnProperty.call(ids, names[n])) {",
      "          var text = textOf(item);",
      "          out.push({ ref: refOf(item), text: text, label: labelOf(item), visible: visible(item), disabled: disabledOf(item), offside: offside(item), iconOnly: text === \"\", id: clip(attr(item, \"id\"), 100) });",
      "          break;",
      "        }",
      "      }",
      "      if (out.length >= 10) { state.stop = true; }",
      "    }, C.maxVisits, false);",
      "    return out;",
      "  }",
      "  function activeOf(el) {",
      "    var root = el.getRootNode ? el.getRootNode() : el.ownerDocument;",
      "    return root && root.activeElement === el;",
      "  }",
      "  function focus(ref) {",
      "    var el = byRef(ref);",
      "    if (!el) { return false; }",
      "    try { el.focus({ preventScroll: true }); } catch (error) { return false; }",
      "    return activeOf(el);",
      "  }",
      "  function isFocused(ref) {",
      "    var el = byRef(ref);",
      "    return el ? activeOf(el) : false;",
      "  }",
      "  function value(ref) {",
      "    var el = byRef(ref);",
      "    if (!el) { return null; }",
      "    var tag = tagOf(el);",
      "    var text = tag === \"input\" || tag === \"textarea\" ? el.value : el.textContent;",
      "    text = text === null || text === undefined ? \"\" : String(text);",
      "    return text.length > C.maxText ? text.slice(0, C.maxText) : text;",
      "  }",
      "  function selectAll(ref) {",
      "    var el = byRef(ref);",
      "    if (!el) { return false; }",
      "    var tag = tagOf(el);",
      "    try {",
      "      if (tag === \"input\" || tag === \"textarea\") { el.select(); return true; }",
      "      var selection = winOf(el).getSelection();",
      "      selection.selectAllChildren(el);",
      "      return true;",
      "    } catch (error) { return false; }",
      "  }",
      "  function setSelect(ref, optionText) {",
      "    var el = byRef(ref);",
      "    if (!el || tagOf(el) !== \"select\") { return false; }",
      "    var wanted = String(optionText).toLowerCase();",
      "    var list = el.options || [];",
      "    for (var i = 0; i < list.length; i += 1) {",
      "      if (String(list[i].textContent).toLowerCase().indexOf(wanted) >= 0) {",
      "        el.value = list[i].value;",
      "        el.dispatchEvent(new Event(\"input\", { bubbles: true }));",
      "        el.dispatchEvent(new Event(\"change\", { bubbles: true }));",
      "        return true;",
      "      }",
      "    }",
      "    return false;",
      "  }",
      "  function openDetails(ref) {",
      "    var el = byRef(ref);",
      "    if (!el || tagOf(el) !== \"details\") { return false; }",
      "    el.open = true;",
      "    return el.open === true;",
      "  }",
      "  function dialogLike(el) {",
      "    if (tagOf(el) === \"dialog\") { return true; }",
      "    var role = attr(el, \"role\").toLowerCase();",
      "    return role === \"dialog\" || role === \"alertdialog\" || attr(el, \"aria-modal\") === \"true\";",
      "  }",
      "  function isOpenEl(el) {",
      "    if (!el || !el.isConnected) { return false; }",
      "    if (tagOf(el) === \"dialog\") { return el.open === true; }",
      "    return visible(el);",
      "  }",
      "  // A silent entry is page furniture: it is remembered, so it is not reported later, but never asked about.",
      "  function addEntry(el, kind, silent) {",
      "    var old = reported.get(el);",
      "    if (old && !old.gone) { return; }",
      "    var entry = { el: el, kind: kind, seq: 0, seen: Date.now(), gone: false, silent: silent === true };",
      "    reported.set(el, entry);",
      "    if (entry.silent) {",
      "      quietEntries.push(entry);",
      "      if (quietEntries.length > 300) { quietEntries.shift(); }",
      "      return;",
      "    }",
      "    seq += 1;",
      "    entry.seq = seq;",
      "    entries.push(entry);",
      "    if (entries.length > 200) { entries.shift(); }",
      "    try { notify(JSON.stringify({ type: \"question\", kind: kind, seq: seq, seen: entry.seen })); } catch (error) { return; }",
      "  }",
      "  function noteDialog(el) {",
      "    if (tagOf(el) === \"dialog\") {",
      "      if (el.open === true) { addEntry(el, \"dialog\"); }",
      "      return;",
      "    }",
      "    if (visible(el)) { addEntry(el, \"dialog\"); return; }",
      "    if (pendingDialogs.length < 100 && pendingDialogs.indexOf(el) < 0) { pendingDialogs.push(el); }",
      "  }",
      "  function noteDialogsIn(el) {",
      "    if (dialogLike(el)) { noteDialog(el); }",
      "    walkUnder(el, function (node) { if (dialogLike(node)) { noteDialog(node); } }, 500);",
      "  }",
      "  function noteRoot(el) {",
      "    if (sweep) { return; }",
      "    if (roots.length >= 200) { sweep = true; roots = []; return; }",
      "    if (roots.indexOf(el) < 0) { roots.push(el); }",
      "    if (el.shadowRoot) { observe(el.shadowRoot); }",
      "  }",
      "  function onMutations(records) {",
      "    for (var i = 0; i < records.length; i += 1) {",
      "      var record = records[i];",
      "      if (record.type === \"attributes\") {",
      "        var target = record.target;",
      "        // An old value of null means the open attribute was just added, even if the dialog closed again since.",
      "        if (tagOf(target) === \"dialog\" && record.attributeName === \"open\") {",
      "          if (record.oldValue === null) { addEntry(target, \"dialog\"); }",
      "        } else {",
      "          noteRoot(target);",
      "          if (dialogLike(target)) { noteDialog(target); }",
      "        }",
      "      } else {",
      "        var added = record.addedNodes || [];",
      "        for (var j = 0; j < added.length; j += 1) {",
      "          if (added[j].nodeType === 1) { noteRoot(added[j]); noteDialogsIn(added[j]); }",
      "        }",
      "      }",
      "    }",
      "  }",
      "  // A panel's refusal button shows its word; an icon-only close button is page furniture.",
      "  function refusal(el) {",
      "    var label = textOf(el);",
      "    return label !== \"\" && NEGATIVE.test(label);",
      "  }",
      "  function visibleButtons(container, limit) {",
      "    var list = buttonsIn(container, 40);",
      "    var count = 0;",
      "    for (var i = 0; i < list.length && count < limit; i += 1) { if (visible(list[i])) { count += 1; } }",
      "    return count;",
      "  }",
      "  function hasRefusal(container) {",
      "    var list = buttonsIn(container, 40);",
      "    for (var i = 0; i < list.length; i += 1) { if (visible(list[i]) && refusal(list[i])) { return true; } }",
      "    return false;",
      "  }",
      "  function qualifies(node) {",
      "    if (!visible(node)) { return false; }",
      "    if (closestWith(node, dialogLike)) { return false; }",
      "    if (closestWith(node, function (up) { return hasClass(up, \"ns-inputbar\") || tagOf(up) === \"nav\"; })) { return false; }",
      "    return !holdsInput(node);",
      "  }",
      "  function panelAround(button, silent) {",
      "    var node = parentOf(button);",
      "    for (var depth = 0; node && depth < 5; depth += 1) {",
      "      var tag = tagOf(node);",
      "      if (tag === \"body\" || tag === \"html\") { return; }",
      "      var count = visibleButtons(node, C.panelMax + 1);",
      "      if (count >= 2) {",
      "        if (count <= C.panelMax && qualifies(node)) { addEntry(node, \"panel\", silent); }",
      "        return;",
      "      }",
      "      node = parentOf(node);",
      "    }",
      "  }",
      "  function panelsFrom(root, silent) {",
      "    var tag = tagOf(root);",
      "    if (tag !== \"body\" && tag !== \"html\") {",
      "      var count = visibleButtons(root, C.panelMax + 1);",
      "      if (count >= 2 && count <= C.panelMax && hasRefusal(root) && qualifies(root)) { addEntry(root, \"panel\", silent); return; }",
      "    }",
      "    if (isButton(root)) { if (visible(root) && refusal(root)) { panelAround(root, silent); } return; }",
      "    walkUnder(root, function (node) { if (isButton(node) && visible(node) && refusal(node)) { panelAround(node, silent); } }, 2000);",
      "  }",
      "  // Panels found by the first look, or by a look the check asks for after its own clicks, are page furniture.",
      "  function processPending(silent) {",
      "    var quiet = silent === true || !baselined;",
      "    baselined = true;",
      "    var keep = [];",
      "    for (var i = 0; i < pendingDialogs.length; i += 1) {",
      "      var candidate = pendingDialogs[i];",
      "      if (!candidate.isConnected) { continue; }",
      "      if (visible(candidate)) { addEntry(candidate, \"dialog\"); } else { keep.push(candidate); }",
      "    }",
      "    pendingDialogs = keep;",
      "    for (var j = 0; j < entries.length; j += 1) { if (!entries[j].gone && !isOpenEl(entries[j].el)) { entries[j].gone = true; } }",
      "    for (var q = 0; q < quietEntries.length; q += 1) { if (!quietEntries[q].gone && !isOpenEl(quietEntries[q].el)) { quietEntries[q].gone = true; } }",
      "    if (sweep) {",
      "      sweep = false;",
      "      roots = [];",
      "      walkAll(function (node) { if (isButton(node) && visible(node) && refusal(node)) { panelAround(node, quiet); } }, C.maxVisits, false);",
      "      return;",
      "    }",
      "    var list = roots;",
      "    roots = [];",
      "    for (var k = 0; k < list.length; k += 1) {",
      "      var root = list[k];",
      "      if (!root.isConnected) { continue; }",
      "      var inner = false;",
      "      for (var up = parentOf(root); up && !inner; up = parentOf(up)) { if (list.indexOf(up) >= 0) { inner = true; } }",
      "      if (!inner) { panelsFrom(root, quiet); }",
      "    }",
      "  }",
      "  function declineMarked(el) {",
      "    var data = attr(el, \"data-d\").toLowerCase();",
      "    if (data === \"decline\" || data === \"cancel\") { return true; }",
      "    return /(decline|cancel|dismiss|reject|deny)/i.test(attr(el, \"class\"));",
      "  }",
      "  function specialOf(el) {",
      "    if (closestWith(el, function (node) { return hasClass(node, \"ns-action-window\"); })) { return \"partner-window\"; }",
      "    if (closestWith(el, function (node) { return hasClass(node, \"ns-linker\"); })) { return \"link\"; }",
      "    return null;",
      "  }",
      "  // The whole text, closed <details> included, with a space between text nodes, so words of",
      "  // different elements stay apart.",
      "  function spacedText(el, max) {",
      "    var parts = [];",
      "    var size = 0;",
      "    var stack = [el];",
      "    for (var guard = 0; stack.length > 0 && size < max && guard < 20000; guard += 1) {",
      "      var node = stack.pop();",
      "      if (node.nodeType === 3) {",
      "        var piece = String(node.nodeValue || \"\");",
      "        if (piece.trim() !== \"\") { parts.push(piece); size += piece.length + 1; }",
      "        continue;",
      "      }",
      "      var kids = node.childNodes || [];",
      "      for (var i = kids.length - 1; i >= 0; i -= 1) { stack.push(kids[i]); }",
      "    }",
      "    var text = parts.join(\" \").replace(/\\s+/g, \" \").trim();",
      "    return text.length > max ? text.slice(0, max) : text;",
      "  }",
      "  function describe(entry) {",
      "    var el = entry.el;",
      "    var list = buttonsIn(el, 12);",
      "    var buttons = [];",
      "    for (var i = 0; i < list.length; i += 1) {",
      "      buttons.push({ ref: refOf(list[i]), text: textOf(list[i]), label: labelOf(list[i]), visible: visible(list[i]), disabled: disabledOf(list[i]), decline: declineMarked(list[i]) });",
      "    }",
      "    return { ref: refOf(el), kind: entry.kind, seq: entry.seq, seen: entry.seen, text: spacedText(el, C.maxText), buttons: buttons, open: isOpenEl(el),",
      "      special: specialOf(el), holdsInput: holdsInput(el) };",
      "  }",
      "  // A dialog or panel that holds the message box is the chat itself, not a question.",
      "  function holdsInput(el) {",
      "    var input = query(C.reference.input);",
      "    if (!el.contains) { return false; }",
      "    return Boolean((input && el.contains(input)) || (inputBox && el.contains(inputBox)));",
      "  }",
      "  function baseline() {",
      "    processPending(true);",
      "    return true;",
      "  }",
      "  // At most 20 entries, and their JSON text under maxChars: the rest come in the next call. The first entry always comes, its text cut to fit.",
      "  function questions(since, maxChars) {",
      "    processPending(false);",
      "    var after = typeof since === \"number\" ? since : 0;",
      "    var cap = typeof maxChars === \"number\" && maxChars > 0 ? maxChars : Infinity;",
      "    var out = [];",
      "    var size = 2;",
      "    for (var i = 0; i < entries.length && out.length < 20; i += 1) {",
      "      if (entries[i].seq <= after) { continue; }",
      "      var entry = describe(entries[i]);",
      "      var length = JSON.stringify(entry).length + 1;",
      "      if (size + length > cap) {",
      "        if (out.length > 0) { break; }",
      "        entry = fitText(entry, cap - size);",
      "        length = JSON.stringify(entry).length + 1;",
      "      }",
      "      out.push(entry);",
      "      size += length;",
      "    }",
      "    return out;",
      "  }",
      "  function fitText(entry, room) {",
      "    while (entry.text.length > 0 && JSON.stringify(entry).length > room) { entry.text = entry.text.slice(0, Math.floor(entry.text.length / 2)); }",
      "    return entry;",
      "  }",
      "  function isOpen(ref) { return isOpenEl(byRef(ref)); }",
      "  function usable(ref) {",
      "    var el = byRef(ref);",
      "    return el ? visible(el) && !disabledOf(el) : false;",
      "  }",
      "  function markInput(ref) {",
      "    inputBox = byRef(ref);",
      "    return inputBox !== null;",
      "  }",
      "  function text(max) {",
      "    var limit = typeof max === \"number\" && max >= 0 ? Math.min(max, C.maxText) : C.maxText;",
      "    var parts = [];",
      "    var size = 0;",
      "    if (document.body) { parts.push(String(document.body.innerText || \"\")); size += parts[0].length; }",
      "    walkAll(function (node, state) {",
      "      if (node.shadowRoot && size < limit) {",
      "        for (var kid = node.shadowRoot.firstElementChild; kid; kid = kid.nextElementSibling) {",
      "          var piece = String(kid.innerText || \"\");",
      "          parts.push(piece);",
      "          size += piece.length;",
      "        }",
      "      }",
      "      if (size >= limit) { state.stop = true; }",
      "    }, C.maxVisits, false);",
      "    var all = parts.join(\"\\n\");",
      "    return all.length > limit ? all.slice(0, limit) : all;",
      "  }",
      "  // How many copies of a text are visible: in text nodes and in field values.",
      "  function countText(needle) {",
      "    var wanted = String(needle);",
      "    if (!wanted) { return 0; }",
      "    var read = 0;",
      "    var count = 0;",
      "    walkAll(function (node, state) {",
      "      var tag = tagOf(node);",
      "      if ((tag === \"textarea\" || tag === \"input\") && typeof node.value === \"string\" && node.value.indexOf(wanted) >= 0 && visible(node)) { count += copiesIn(node.value, wanted); }",
      "      for (var kid = node.firstChild; kid && tag !== \"textarea\"; kid = kid.nextSibling) {",
      "        if (kid.nodeType === 3) {",
      "          var chunk = String(kid.nodeValue || \"\");",
      "          read += chunk.length;",
      "          if (chunk.indexOf(wanted) >= 0 && visible(node)) { count += copiesIn(chunk, wanted); }",
      "        }",
      "      }",
      "      if (read >= C.maxSearch) { state.stop = true; }",
      "    }, C.maxVisits, true);",
      "    return count;",
      "  }",
      "  function copiesIn(text, wanted) {",
      "    var copies = 0;",
      "    for (var at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) { copies += 1; }",
      "    return copies;",
      "  }",
      "  function actionList() {",
      "    var el = query(C.reference.actionList);",
      "    return el ? clip(el.textContent, 2000) : null;",
      "  }",
      "  function textAt(selector) {",
      "    var el = query(selector);",
      "    return el ? clip(el.textContent, 300) : null;",
      "  }",
      "  function referenceState() {",
      "    var bar = query(C.reference.inputBar);",
      "    var active = bar && bar.hasAttribute && bar.hasAttribute(\"data-turn-active\") ? attr(bar, \"data-turn-active\") : null;",
      "    return { badge: textAt(C.reference.badge), inUse: textAt(C.reference.inUse), turnActive: active, profileHint: textAt(C.profileHint), hasSend: query(C.reference.send) !== null };",
      "  }",
      "  // The buttons around an element's nearest part that shows, two levels up from it, such as a drawer's tabs in a header beside its hidden settings. None when that part is the whole page.",
      "  function buttonsAround(ref) {",
      "    var el = byRef(ref);",
      "    if (!el) { return []; }",
      "    var node = parentOf(el);",
      "    for (var guard = 0; node && guard < 60 && !visible(node); guard += 1) { node = parentOf(node); }",
      "    if (!node || tagOf(node) === \"body\" || tagOf(node) === \"html\") { return []; }",
      "    var list = buttonsIn(ancestor(node, 2), 60);",
      "    var out = [];",
      "    for (var i = 0; i < list.length; i += 1) {",
      "      var text = textOf(list[i]);",
      "      out.push({ ref: refOf(list[i]), text: text, label: labelOf(list[i]), disabled: disabledOf(list[i]), visible: visible(list[i]), offside: offside(list[i]), iconOnly: text === \"\", id: clip(attr(list[i], \"id\"), 100) });",
      "    }",
      "    return out;",
      "  }",
      "  function nearButtons(ref, depth) {",
      "    var el = byRef(ref);",
      "    if (!el) { return []; }",
      "    var list = buttonsIn(ancestor(el, typeof depth === \"number\" ? depth : 3), 40);",
      "    var out = [];",
      "    for (var i = 0; i < list.length; i += 1) {",
      "      var item = list[i];",
      "      var label = textOf(item);",
      "      out.push({ ref: refOf(item), text: label, label: labelOf(item), disabled: disabledOf(item), visible: visible(item), offside: offside(item),",
      "        submit: (attr(item, \"type\") || (tagOf(item) === \"button\" ? \"submit\" : \"\")).toLowerCase() === \"submit\", iconOnly: label === \"\" });",
      "    }",
      "    return out;",
      "  }",
      "  function nearChecks(ref, depth) {",
      "    var el = byRef(ref);",
      "    if (!el) { return []; }",
      "    var out = [];",
      "    walkUnder(ancestor(el, typeof depth === \"number\" ? depth : 6), function (node, state) {",
      "      if (tagOf(node) === \"input\" && attr(node, \"type\").toLowerCase() === \"checkbox\") {",
      "        out.push({ ref: refOf(node), label: labelOf(node), checked: node.checked === true, visible: visible(node), disabled: disabledOf(node) });",
      "      }",
      "      if (out.length >= 20) { state.stop = true; }",
      "    }, 2000);",
      "    return out;",
      "  }",
      "  function nearSelects(ref, depth) {",
      "    var el = byRef(ref);",
      "    if (!el) { return []; }",
      "    var out = [];",
      "    walkUnder(ancestor(el, typeof depth === \"number\" ? depth : 3), function (node, state) {",
      "      if (tagOf(node) === \"select\") {",
      "        var options = [];",
      "        var list = node.options || [];",
      "        for (var i = 0; i < list.length && i < 50; i += 1) { options.push(clip(list[i].textContent, 80)); }",
      "        out.push({ ref: refOf(node), options: options, visible: visible(node) });",
      "      }",
      "      if (out.length >= 10) { state.stop = true; }",
      "    }, 2000);",
      "    return out;",
      "  }",
      "  function boxes() {",
      "    var all = scan();",
      "    var out = [];",
      "    var fields = all.fields || [];",
      "    for (var i = 0; i < fields.length; i += 1) { if (fields[i].visible && fields[i].type !== \"password\") { out.push(fields[i]); } }",
      "    return out;",
      "  }",
      "  function info() {",
      "    return { url: location.href, title: clip(document.title, 300), covered: covered(), readyState: document.readyState };",
      "  }",
      "  var observer = new MutationObserver(onMutations);",
      "  observe(document);",
      "  globalThis[C.global] = { scan: scan, rect: rect, closedAround: closedAround, showing: showing, controlsOf: controlsOf, buttonsAround: buttonsAround, focus: focus, isFocused: isFocused, value: value, selectAll: selectAll, setSelect: setSelect,",
      "    openDetails: openDetails, questions: questions, baseline: baseline, isOpen: isOpen, usable: usable, markInput: markInput, text: text, countText: countText, actionList: actionList,",
      "    referenceState: referenceState, nearButtons: nearButtons, nearChecks: nearChecks, nearSelects: nearSelects, boxes: boxes, info: info };",
      `})(${JSON.stringify(config)});`,
    ].join("\n");
  }
}
