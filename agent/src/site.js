// Mounts the assistant in the page and owns the confirmation dialog for the irreversible
// action (spec §6.4, AW-24). Shape follows the skill's templates/site.js; what is ours:
//   - the dialog lists every task that will be written (date, plant and variety, type, reason),
//     read from the page's own read-only pre-check, so the dialog cannot disagree with the write;
//   - buttons are named by effect ("Add 14 tasks" / "Don't add");
//   - copy comes from the en/lt dictionaries, in the visitor's language.
// No rule is copied here: staleness, selection and the 200-task cap all live in App.page.
import { formatDate, plural, t } from "./i18n.js";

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

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { App } = await import("./page.js");
      if (!App.page) throw new Error(App.error ?? "garden page is not available");
      AssistantMount.page = App.page;
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      AssistantMount.setStatus(needsKey ? "assistant.status.needsKey" : "assistant.status.ready");
      if (!needsKey) AssistantMount.greet();
      return booted.engine;
    } catch (error) {
      // The page keeps working without the assistant.
      AssistantMount.setStatus("assistant.status.failed");
      console.error("Assistant startup failed", error);
      return null;
    }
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
