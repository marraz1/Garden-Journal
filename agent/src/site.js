// Mounts the assistant in the page and owns the confirmation dialog for the irreversible
// action (spec §6.4, AW-24). Shape follows the skill's templates/site.js; what is ours:
//   - the dialog lists every task that will be written (date, plant and variety, type, reason),
//     read from the page's own read-only pre-check, so the dialog cannot disagree with the write;
//   - buttons are named by effect ("Add 14 tasks" / "Don't add");
//   - copy comes from the en/lt dictionaries, in the visitor's language.
// No rule is copied here: staleness, selection and the 200-task cap all live in App.page.
import { ABOUT_MODELS } from "./about-models.js";
import { safeHref } from "./regions/plan.js";
import { dictionaries, formatDate, getLocale, plural, t } from "./i18n.js";
import { LlmSettings } from "./llm-settings.js";

/** Where the plan check finds the page. Set by start(); tests set it directly. */
const refs = { page: null };

/**
 * The confirmation dialog's words for each irreversible action. Values may be functions of the
 * details so the words follow the count and the visitor's language.
 */
const DIALOGS = {
  apply_care_plan: {
    title: () => t("dialog.title"),
    sentence: (details) =>
      t("dialog.sentence", { count: plural("dialog.countTasks", details.count ?? 0) }),
    confirm: (details) => plural("dialog.addTasks", details.count ?? 0),
    decline: () => t("dialog.decline"),
  },
};

/** The sample questions, in the order shown. Their words are the assistant.chip.* copy. */
const CHIP_KEYS = [
  "assistant.chip.plan",
  "assistant.chip.apple",
  "assistant.chip.pear",
  "assistant.chip.overdue",
];

/** First line "<action>: <status>", then raw JSON: the runtime's action-receipt bubble. */
const RECEIPT_BUBBLE = /^[\w.-]+: [^\n]*\n\s*[[{"]/;

/** The refusal text the agent gets when the page's own check says no. */
function refusalText(check) {
  return check.detail ? `${check.reason}: ${check.detail}` : String(check.reason);
}

/**
 * Boots the browser runtime in the page's assistant section and reviews irreversible actions.
 */
export class AssistantMount {
  static DIALOGS = DIALOGS;

  /** The first chat message once the visitor has a key. */
  static get GREETING() {
    return t("assistant.greeting");
  }

  static get page() {
    return refs.page;
  }

  static set page(value) {
    refs.page = value;
  }

  /**
   * Show a status line in the visitor's language. The key stays on the element so a language
   * switch re-translates it.
   *
   * :param key: A dictionary key.
   */
  static setStatus(key) {
    const status = document.querySelector("#assistant-status");
    if (!status) return;
    status.dataset.i18n = key;
    status.textContent = t(key);
  }

  /** How long the runtime gets to start before the page gives up on it. */
  static bootTimeoutMs = 10_000;

  /**
   * Wait for a promise, but not longer than a deadline.
   *
   * :param promise: What to wait for.
   * :param ms: The deadline in milliseconds.
   * :return: The promise's value.
   * :raises Error: A "BootTimeout" error when the deadline passes first.
   */
  static withTimeout(promise, ms) {
    let timer;
    const late = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`The assistant did not start within ${ms} ms`);
        error.name = "BootTimeout";
        reject(error);
      }, ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  /** Longest the runtime waits for the garden to render before it loads anyway (AW-37). */
  static renderWaitMs = 3000;

  /**
   * Resolve once the garden, tasks and plan have rendered and the browser has painted them, so
   * the runtime (about 2 MB of module files) never competes with the first render (AW-37).
   * ui.js raises `garden-rendered`; a timeout stops a broken ui.js from holding the assistant
   * back forever. Outside a browser it resolves at once.
   */
  static async afterFirstPaint() {
    const root = typeof document === "undefined" ? null : document.documentElement;
    if (!root || typeof requestAnimationFrame !== "function") return;
    if (root.dataset?.gardenRendered !== "1") {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, AssistantMount.renderWaitMs);
        document.addEventListener(
          "garden-rendered",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
    // requestAnimationFrame runs before the paint, the timeout after it. A hidden tab never
    // runs animation frames, so a plain timer is the fallback.
    await new Promise((resolve) => {
      const fallback = setTimeout(resolve, 250);
      requestAnimationFrame(() =>
        setTimeout(() => {
          clearTimeout(fallback);
          resolve();
        }, 0),
      );
    });
  }

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const siteBase = new URL("./", import.meta.url).href;
    // Which step is running, so a failure can say why the assistant is offline.
    let stage = "page";
    try {
      const { App } = await import("./page.js");
      if (!App.page) throw new Error(App.error ?? "garden page is not available");
      AssistantMount.page = App.page;
      stage = "runtime";
      await AssistantMount.afterFirstPaint();
      // The import is bounded too: a slow or stalled module fetch gets the same escape as boot().
      const { boot } = await AssistantMount.withTimeout(
        import("./runtime/index.js"),
        AssistantMount.bootTimeoutMs,
      );
      // A saved provider that accepts the connection and never answers stops boot() before the
      // panel exists (the runtime asks it for its manifest with no timeout), so the visitor
      // could not even delete the setup. Give boot a deadline and offer a way out.
      const booted = await AssistantMount.withTimeout(
        boot("#agent-app", {
          originUrl: siteBase,
          sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
        }),
        AssistantMount.bootTimeoutMs,
      );
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      // AW-56: chat form wording, status line, Cancel and Delete setup, from outside the runtime.
      // These are additions: if one fails the assistant itself still works.
      try {
        LlmSettings.attach(booted.engine, {
          root: document.querySelector("#agent-app"),
          needsKey,
          setStatus: AssistantMount.setStatus,
          byok: await import("./runtime/byok.js"),
        });
      } catch (error) {
        console.error("Could not add the chat form extras", error);
      }
      await LlmSettings.showNetwork(siteBase);
      AssistantMount.setStatus(needsKey ? "assistant.status.needsKey" : "assistant.status.ready");
      if (!needsKey) AssistantMount.greet();
      AssistantMount.renderChips();
      AssistantMount.renderModelGuide();
      AssistantMount.watchLanguage();
      AssistantMount.announceReplies();
      return booted.engine;
    } catch (error) {
      // The page keeps working without the assistant: say why, and hide the empty panel.
      AssistantMount.showOffline(error?.name === "BootTimeout" ? "timeout" : stage);
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Explain that the assistant is offline and hide what cannot work without it.
   *
   * :param stage: "page" when the garden data was missing, "runtime" when the runtime failed,
   *   "timeout" when it did not start in time (then the saved setup can be cleared).
   */
  static showOffline(stage) {
    const keys = {
      page: "assistant.status.failed.page",
      timeout: "assistant.status.failed.timeout",
    };
    AssistantMount.setStatus(keys[stage] ?? "assistant.status.failed.runtime");
    if (stage === "timeout") LlmSettings.offerRecovery(() => import("./runtime/byok.js"));
    // The settings panel is hidden too, so the notes about choosing a provider and key would mislead.
    for (const id of [
      "#agent-app",
      "#assistant-chips",
      "#assistant-models",
      "#assistant-note",
      "#assistant-key-note",
      "#assistant-network",
    ]) {
      const el = document.querySelector(id);
      if (el) el.hidden = true;
    }
  }

  /**
   * Show the sample questions. A chip puts its question in the chat box and focuses it; the
   * visitor presses Send, so a click never spends the visitor's key and the text can be edited.
   * The chip text is translated by the page shell (data-i18n) when the language changes.
   */
  static renderChips() {
    const box = document.querySelector("#assistant-chips");
    const list = document.querySelector("#assistant-chip-list");
    if (!box || !list) return;
    const items = CHIP_KEYS.map((key) => {
      const item = document.createElement("li");
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "assistant-chip";
      chip.dataset.i18n = key;
      chip.textContent = t(key);
      chip.addEventListener("click", AssistantMount.askSample.bind(null, key));
      item.append(chip);
      return item;
    });
    list.replaceChildren(...items);
    box.hidden = false;
  }

  /**
   * Put a sample question in the chat box.
   *
   * :param key: The chip's dictionary key.
   */
  static askSample(key) {
    const input = document.querySelector("#ns-input");
    if (!input) return;
    // Never overwrite what the visitor typed: only an empty box or another chip's text is replaced.
    const own = [...Object.keys(dictionaries)].flatMap((lang) =>
      CHIP_KEYS.map((chip) => t(chip, {}, lang)),
    );
    if (!input.value || own.includes(input.value)) input.value = t(key);
    input.focus();
  }

  /**
   * Show which models to use (about-models.js) in the visitor's language. The text is plain
   * data there, so it is drawn again by watchLanguage() when the language changes.
   */
  static renderModelGuide() {
    const box = document.querySelector("#assistant-models");
    const summary = document.querySelector("#assistant-models-summary");
    const body = document.querySelector("#assistant-models-body");
    if (!box || !summary || !body) return;
    const words = ABOUT_MODELS.text[getLocale()] ?? ABOUT_MODELS.text.en;
    summary.textContent = words.heading;
    body.replaceChildren(
      ...[words.recommended, words.fallback, words.status].map((text) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = text;
        return paragraph;
      }),
    );
    box.hidden = false;
  }

  /** Redraw the model text when the page shell changes the document language. */
  static watchLanguage() {
    if (typeof MutationObserver === "undefined") return;
    let shown = getLocale();
    new MutationObserver(() => {
      if (getLocale() === shown) return;
      shown = getLocale();
      AssistantMount.renderModelGuide();
      LlmSettings.refresh();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  /**
   * Announce the assistant's replies. The runtime's message list is not a live region (only its
   * short "working" line is), so a screen reader would not hear an answer. Each reply it adds is
   * copied into the page's own log (#assistant-live, role=log: new lines are read, nothing is
   * read twice). The "working" line, consent cards, private notes, action receipts (raw JSON) and the visitor's own messages are skipped.
   */
  static announceReplies() {
    const messages = document.querySelector("#ns-msgs");
    const log = document.querySelector("#assistant-live");
    if (!messages || !log || typeof MutationObserver === "undefined") return;
    new MutationObserver((records) => {
      // The settings code (llm-settings.js) may make the runtime's own list a log; then the
      // replies are announced there and a copy would be read twice.
      if (messages.getAttribute("role") === "log") return;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.matches(".ns-msg.bot")) continue;
          if (node.matches(".ns-turn-status, .ns-consent, .ns-linker, .ns-private-note")) continue;
          const text = node.textContent.trim();
          // The runtime's action-receipt bubble has no class of its own: "<action>: <status>"
          // then the raw JSON result (ui.js, runUserTurn). It is data, not a reply.
          if (!text || RECEIPT_BUBBLE.test(text)) continue;
          const line = document.createElement("p");
          line.textContent = text;
          log.append(line);
        }
      }
      // Old lines are of no use to a reader that already heard them.
      while (log.children.length > 5) log.firstElementChild.remove();
    }).observe(messages, { childList: true });
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer (same test as the
   * runtime's "API key required" badge).
   */
  static needsKey(engine) {
    return (
      !engine.mockLLM &&
      !engine.publisherFundedLLM &&
      (!engine.byokKey || engine.byokKey === "demo")
    );
  }

  /** Replace the runtime's general first chat message with GREETING. */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }

  /**
   * Ask the visitor to confirm actions before they run. This page's actions listed in DIALOGS
   * get this page's dialog; anything else (a partner's action) gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation: action, origin, effect, arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason when its own check refuses the action, or when a chat form
   *   bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // A bundle would skip both this dialog and the site's own check, so nothing runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(DIALOGS, item.action)) {
          const content = AssistantMount.dialogContent(item);
          throw new Error(t("dialog.separateConfirm", { label: content.confirm }));
        }
      }
    }
    // A partner's action may share a name with ours; it gets the runtime's dialog, which names
    // the partner's origin, and this page's check never runs for it.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // No dialog: it would offer a button that cannot work. The runtime runs nothing and
        // hands the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   *
   * :param info: What the card shows.
   * :return: The card's answer, unchanged: "allow", "always" or "decline".
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /** Name the newest consent card after its title and focus that title (skill template logic). */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) return;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) return;
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action. Plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation: action, origin, effect, arguments.
   * :return: title, sentence, confirm, decline, details, the exact call text and the refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then shows the exact call and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    const words = DIALOGS[item.action];
    return {
      title: words.title(details),
      sentence: words.sentence(details),
      confirm: words.confirm(details),
      decline: words.decline(details),
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action from the page's own read-only check.
   * When that check refuses the call, return {refusal: reason} and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: {count, tasks} for apply_care_plan, {refusal}, or {} for an action without details.
   */
  static reviewDetails(action, args) {
    if (action !== "apply_care_plan") return {};
    const check = refs.page.reviewApplyCarePlan(args);
    if (!check.ok) return { refusal: refusalText(check) };
    // Everything already in the calendar: applying would write nothing, so there is nothing to ask.
    if (check.count === 0) return { refusal: t("dialog.nothingToAdd") };
    return { count: check.count, tasks: check.tasks };
  }

  /**
   * Open the confirmation dialog: a question, one sentence, the list of tasks, the exact call
   * under "Technical details", and two buttons named by effect. It is a native modal dialog:
   * the page behind it is inert, Escape declines, and it is announced as a dialog named by its
   * heading. Focus starts on the heading, which Enter cannot activate, so a stray Enter confirms
   * nothing, and Tab wraps inside the dialog.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    dialog.setAttribute("aria-describedby", "assistant-review-sentence");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.id = "assistant-review-sentence";
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);

    const tasks = content.details.tasks ?? [];
    if (tasks.length) {
      const list = document.createElement("ul");
      list.className = "review-tasks";
      list.setAttribute("aria-label", t("dialog.tasks"));
      // A long plan scrolls; tabindex lets a keyboard visitor scroll it.
      list.tabIndex = 0;
      for (const task of tasks) list.append(AssistantMount.taskItem(task));
      dialog.append(list);
    }

    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = t("dialog.technical");
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    // Without readable details, open the exact call so the visitor still sees what will run.
    if (!tasks.length) exact.open = true;

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className = "assistant-confirm";
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.type = "button";
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    const actions = document.createElement("div");
    actions.className = "review-actions";
    actions.append(confirmButton, declineButton);

    dialog.addEventListener("keydown", AssistantMount.wrapTab.bind(null, dialog));
    // Escape fires "cancel" and closes without "confirm", which finishDialog reads as a decline.
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, actions);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * One task row of the dialog: when, which plant, what kind of work, and why.
   *
   * :param task: A task from reviewApplyCarePlan: dueDate, plantLabel, type, title, reason.
   * :return: The list item.
   */
  static taskItem(task) {
    const item = document.createElement("li");
    item.className = "review-task";
    const head = document.createElement("p");
    head.className = "review-task-head";
    const when = document.createElement("time");
    when.setAttribute("datetime", task.dueDate);
    when.textContent = formatDate(task.dueDate);
    const plant = document.createElement("strong");
    plant.textContent = task.plantLabel;
    head.append(when, " · ", plant);
    const what = document.createElement("p");
    what.className = "review-task-what";
    what.textContent = `${t(`taskType.${task.type}`)}: ${task.title}`;
    item.append(head, what);
    if (task.reason) {
      const why = document.createElement("p");
      why.className = "review-task-reason";
      why.textContent = task.reason;
      item.append(why);
    }
    // The label notice of a spraying task and the source: the visitor confirms with both in view.
    if (task.safetyNotice) {
      const notice = document.createElement("p");
      notice.className = "review-task-safety";
      notice.textContent = task.safetyNotice;
      item.append(notice);
    }
    const sourceRow = document.createElement("p");
    sourceRow.className = "review-task-source";
    const href = safeHref(task.sourceUrl);
    if (href) {
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = task.source;
      const hint = document.createElement("span");
      hint.className = "plan-visually-hidden";
      hint.textContent = ` (${t("plan.opensNewTab")})`;
      link.append(hint);
      sourceRow.append(`${t("dialog.source")}: `, link);
    } else {
      sourceRow.append(`${t("dialog.source")}: ${task.source}`);
    }
    item.append(sourceRow);
    return item;
  }

  /**
   * Keep Tab inside the dialog. The native modal already makes the page inert; this stops focus
   * from leaving into the browser's own controls.
   *
   * :param dialog: The open dialog.
   * :param event: The keydown event.
   */
  static wrapTab(dialog, event) {
    if (event.key !== "Tab") return;
    const stops = [...dialog.querySelectorAll("button, summary, [tabindex='0']")].filter(
      (el) => !el.disabled,
    );
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    // From the heading (tabindex -1) a plain Tab goes to the first stop, Shift+Tab to the last.
    if (event.shiftKey && (active === first || active === dialog.firstElementChild)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /** Put focus back in the chat input when a dialog left it on the page body. */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
