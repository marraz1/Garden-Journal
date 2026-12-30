// The visitor-facing side of the runtime's AI model settings and chat form (AW-56, #98).
//
// The runtime (public/agent/runtime/, vendored, never edited) already builds the settings panel,
// the key field, Save and start, Connect with Otari/OpenRouter, the chat form and the provider
// errors. This module only adds what the runtime lacks, from outside it:
//   - the chat input's placeholder and name, and the Send/Update/New chat labels, in Lithuanian;
//   - a status line (no key / configured / each error) in the visitor's language, fed by the
//     structured errors the runtime throws (HTTP status, error name), never by its wording;
//   - a Cancel button for a running turn (the runtime has none);
//   - "Delete setup" also forgetting the key this tab is using (the runtime leaves its
//     sessionStorage copy), through the runtime's own byok.js functions;
//   - the network's name and agent count, read from the published manifest and network JSON.
// The key is never read, copied or shown here: only compared with the one being deleted.
import { getLocale, plural, t } from "./i18n.js";

/** The runtime's own English texts, which this module shows in the visitor's language. */
const RUNTIME_TEXT = {
  "Type a request…": "assistant.input.idle",
  "Add guidance while the agents work…": "assistant.input.steer",
  Send: "assistant.send",
  Update: "assistant.update",
  "New chat": "assistant.newChat",
};

/**
 * The conformance page check's roles (data-agent-check, AW-40 #82) and the runtime control that
 * plays each one. The check finds the chat through these marks first, so a runtime markup change
 * cannot silently hide the message box from it. Values are the check's own vocabulary.
 */
export const CHECK_MARKS = {
  "#ns-key": "key",
  "#ns-apply": "key-save",
  "#ns-input": "input",
  "#ns-send": "send",
};

/** Error kinds with their own status text (assistant.status.error.<kind>). */
export const ERROR_KINDS = [
  "auth",
  "rate",
  "network",
  "timeout",
  "cancelled",
  "empty",
  "dropped",
  "other",
];

/** Everything the module tracks for the one chat on the page. */
const state = {
  root: null,
  needsKey: false,
  setStatus: () => {},
  turnActive: false,
  current: "",
  stop: null,
  cancelled: false,
  before: null,
  engine: null,
  byok: null,
  observers: [],
};

/** Reloads the page; replaced in tests. */
export const page = { reload: () => globalThis.location.reload() };

/** A signal that aborts when either input does, with that one's reason, and a release function. */
function eitherSignal(a, b) {
  const either = new AbortController();
  const follow = () => either.abort(a.aborted ? a.reason : b.reason);
  if (a.aborted || b.aborted) follow();
  else {
    a.addEventListener("abort", follow, { once: true });
    b.addEventListener("abort", follow, { once: true });
  }
  return {
    signal: either.signal,
    release: () => {
      a.removeEventListener("abort", follow);
      b.removeEventListener("abort", follow);
    },
  };
}

export class LlmSettings {
  /**
   * Sort an error from a model call into one of ERROR_KINDS. It reads the properties the
   * runtime sets (ProviderHttpError.status, ProviderError.code, TimeoutError, our own stop),
   * not the message text.
   *
   * :param error: What the model call threw.
   * :return: One of ERROR_KINDS.
   */
  static classify(error) {
    if (!error) return "other";
    if (error.name === "StoppedError") return "cancelled";
    if (error.name === "TimeoutError") return "timeout";
    if (error.status === 401 || error.status === 403) return "auth";
    if (error.status === 429) return "rate";
    if (error.code === "LLM_NETWORK_ERROR") return "network";
    // The runtime wraps a failed connection in ProviderError (code above). A bare TypeError
    // out of chat() is the browser's own "network error" from a reply already under way.
    if (error.name === "TypeError") return "dropped";
    return "other";
  }

  /**
   * Hook the chat into the page. Safe to call once, after the runtime has booted.
   *
   * :param engine: The booted runtime engine.
   * :param options: root (the #agent-app element), needsKey, setStatus(key), byok (the
   *   runtime's byok.js functions).
   */
  static attach(engine, { root, needsKey, setStatus, byok }) {
    Object.assign(state, { engine, root, needsKey, setStatus, byok });
    LlmSettings.markForCheck();
    LlmSettings.polishChat();
    LlmSettings.addCancel();
    LlmSettings.announceHints();
    LlmSettings.wrapModelCalls(engine);
    LlmSettings.followDelete();
  }

  /** Put the page check's data-agent-check marks on the runtime's key field, Save, box and Send. */
  static markForCheck() {
    for (const [selector, role] of Object.entries(CHECK_MARKS)) {
      const element = state.root?.querySelector(selector);
      if (element && element.getAttribute("data-agent-check") !== role)
        element.setAttribute("data-agent-check", role);
    }
  }

  /** The chat form in the visitor's language, with an accessible name and a hint when no key. */
  static polishChat() {
    const bar = state.root?.querySelector(".ns-inputbar");
    const input = state.root?.querySelector("#ns-input");
    if (!bar || !input) return;
    const apply = () => LlmSettings.refresh();
    LlmSettings.watch(bar, { attributes: true, attributeFilter: ["data-turn-active"] }, apply);
    LlmSettings.watch(input, { attributes: true, attributeFilter: ["placeholder"] }, apply);
    LlmSettings.watch(bar, { childList: true, subtree: true, characterData: true }, apply);
    apply();
  }

  /** Redraw every text this module owns, for a language switch or a runtime change. */
  static refresh() {
    const root = state.root;
    if (!root) return;
    LlmSettings.markForCheck();
    const input = root.querySelector("#ns-input");
    const bar = root.querySelector(".ns-inputbar");
    if (input) {
      const active = bar?.dataset.turnActive === "true";
      const key = state.needsKey
        ? "assistant.input.needsKey"
        : active
          ? "assistant.input.steer"
          : "assistant.input.idle";
      if (input.getAttribute("placeholder") !== t(key)) input.setAttribute("placeholder", t(key));
      if (input.getAttribute("aria-label") !== t("assistant.input.label"))
        input.setAttribute("aria-label", t("assistant.input.label"));
    }
    for (const id of ["#ns-send", "#ns-newchat"]) {
      const button = root.querySelector(id);
      const key = button ? RUNTIME_TEXT[button.textContent.trim()] : null;
      // Only the runtime's English text is replaced; an already translated label stays.
      if (key && button.textContent !== t(key)) button.textContent = t(key);
      if (button && !key) LlmSettings.retranslate(button);
    }
    const cancel = root.querySelector("#assistant-cancel");
    if (cancel && cancel.textContent !== t("assistant.cancel"))
      cancel.textContent = t("assistant.cancel");
    const text = root.querySelector("#assistant-network");
    if (text?.dataset.count) LlmSettings.renderNetwork(text);
  }

  /** Re-translate a button whose text is one of our own labels from another language. */
  static retranslate(button) {
    const own = Object.values(RUNTIME_TEXT).find((key) =>
      ["en", "lt"].some((lang) => t(key, {}, lang) === button.textContent.trim()),
    );
    if (own && button.textContent.trim() !== t(own)) button.textContent = t(own);
  }

  /** Observe an element and keep the observer so tests and page teardown can drop it. */
  static watch(element, options, callback) {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(callback);
    observer.observe(element, options);
    state.observers.push(observer);
  }

  /**
   * Make the settings hint a live region, so errors are announced. The chat list (#ns-msgs) is
   * deliberately NOT a log: it also holds action receipts (raw JSON) and private notes, which a
   * log would read aloud. Replies are announced from the page's own filtered log
   * (#assistant-live, AssistantMount.announceReplies).
   */
  static announceHints() {
    const hint = state.root?.querySelector("#ns-profile-hint");
    if (hint) {
      hint.setAttribute("role", "status");
      hint.setAttribute("aria-live", "polite");
    }
  }

  /** A Cancel button next to Send, shown only while a turn runs. */
  static addCancel() {
    const bar = state.root?.querySelector(".ns-inputbar");
    if (!bar || bar.querySelector("#assistant-cancel")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.id = "assistant-cancel";
    button.className = "assistant-cancel";
    button.textContent = t("assistant.cancel");
    button.hidden = true;
    button.addEventListener("click", LlmSettings.cancel);
    const send = bar.querySelector("#ns-send");
    send?.after(button);
    if (!send) bar.append(button);
    LlmSettings.watch(bar, { attributes: true, attributeFilter: ["data-turn-active"] }, () => {
      const active = bar.dataset.turnActive === "true";
      LlmSettings.turn(active);
      button.hidden = !active;
    });
  }

  /**
   * Mark a turn as started or ended. A new turn gets a fresh stop signal.
   *
   * :param active: True while the runtime has a turn running.
   */
  static turn(active) {
    state.turnActive = active;
    state.stop = active ? new AbortController() : null;
    // The status line must not keep the last error while a new turn runs (QA D4), nor stay on
    // "working" when the turn ends without a model call reporting.
    if (active) LlmSettings.report("assistant.status.working");
    else if (state.current === "assistant.status.working")
      LlmSettings.report("assistant.status.ready");
  }

  /** Show a status key and remember it. */
  static report(key) {
    state.current = key;
    state.setStatus(key);
  }

  /** Stop the running turn: its model calls are aborted and the chat shows a short message. */
  static cancel() {
    if (!state.turnActive || !state.stop || state.stop.signal.aborted) return false;
    state.stop.abort(LlmSettings.stoppedError());
    return true;
  }

  /** The error a stopped model call throws; the runtime shows its message in the chat. */
  static stoppedError() {
    const error = new Error(t("assistant.stopped"));
    error.name = "StoppedError";
    return error;
  }

  /**
   * Route the front network's model calls through a thin wrapper that (a) ends them when the
   * visitor presses Cancel and (b) reports the outcome to the status line. The call, the key
   * and the request are the runtime's own; nothing is added to them.
   *
   * :param engine: The booted engine.
   * :return: True when the client was wrapped.
   */
  static wrapModelCalls(engine) {
    const llm = engine?.top?.llm;
    if (!llm || typeof llm.chat !== "function" || llm.chat.wrapped) return false;
    const chat = llm.chat.bind(llm);
    const wrapped = async (args) => {
      state.stop ??= state.turnActive ? new AbortController() : null;
      const stop = state.stop;
      if (stop?.signal.aborted) throw stop.signal.reason;
      const badge = state.root?.querySelector(".ns-llmbadge");
      const badgeBefore = badge && {
        className: badge.className,
        text: badge.textContent,
        title: badge.title,
      };
      const joined = stop && args?.signal ? eitherSignal(args.signal, stop.signal) : null;
      const signal = joined ? joined.signal : (stop?.signal ?? args?.signal);
      try {
        const result = await chat({ ...args, signal });
        // A 200 reply with no text and no tool call ends the turn silently in the runtime.
        const empty = !String(result?.content ?? "").trim() && !result?.toolCalls?.length;
        if (empty) LlmSettings.report("assistant.status.error.empty");
        else
          LlmSettings.report(
            state.turnActive ? "assistant.status.working" : "assistant.status.ready",
          );
        return result;
      } catch (error) {
        // A stop wins over whatever error the client gave for the aborted request.
        if (stop?.signal.aborted && stop.signal.reason?.name === "StoppedError") {
          LlmSettings.report("assistant.status.error.cancelled");
          // The runtime marks a stopped call "LLM ERROR"; a stop the visitor asked for is not
          // a provider error, so the badge goes back to what it said before the call.
          if (badge && badgeBefore) {
            badge.className = badgeBefore.className;
            badge.textContent = badgeBefore.text;
            badge.title = badgeBefore.title;
          }
          throw stop.signal.reason;
        }
        // Steering replaces the call on purpose; that is not an error.
        const steered = args?.signal?.aborted && args.signal.reason?.name === "AbortError";
        if (!steered) LlmSettings.report(`assistant.status.error.${LlmSettings.classify(error)}`);
        throw error;
      } finally {
        joined?.release();
      }
    };
    wrapped.wrapped = true;
    llm.chat = wrapped;
    return true;
  }

  /**
   * Make "Delete setup" also forget the key this tab is using. The runtime's button removes the
   * saved setup only; it leaves the tab's copy (and the running engine) on the old key until the
   * tab closes. The page watches the click from outside (before and after the runtime's own
   * handler) and, when the deleted setup's key is the one in use, clears the tab's copy with
   * the runtime's saveTabByokSetup(null) and reloads so the chat starts without a key.
   */
  static followDelete() {
    const root = state.root;
    if (!root) return;
    const hit = (event) => event.target?.closest?.("#ns-delete-profile");
    root.addEventListener("click", (event) => hit(event) && LlmSettings.beforeDelete(), true);
    root.addEventListener("click", (event) => hit(event) && LlmSettings.afterDelete());
  }

  /** Remember which saved setup is about to be deleted (called before the runtime's handler). */
  static beforeDelete() {
    const id = state.root?.querySelector("#ns-profile")?.value;
    const profile = id ? state.byok?.loadByokStore().profiles.find((p) => p.id === id) : null;
    state.before = profile ? { id: profile.id, key: profile.key } : null;
  }

  /**
   * After the runtime's handler: if the setup is gone and its key is the one the chat is using,
   * clear this tab's copy and reload.
   *
   * :return: True when the page was reloaded.
   */
  static afterDelete() {
    const before = state.before;
    state.before = null;
    const { byok, engine } = state;
    if (!before || !byok || !before.key) return false;
    const stillSaved = byok.loadByokStore().profiles.some((p) => p.id === before.id);
    if (stillSaved) return false;
    if (!engine?.byokKey || engine.byokKey !== before.key) return false;
    // Only the tab setup that holds this very key; another tab setup is not ours to clear.
    if (byok.loadTabByokSetup(null).key === before.key) byok.saveTabByokSetup(null);
    // The runtime moves the selection to the next saved setup, so after the reload the chat
    // would quietly use another key (QA D5). Clear the selection instead: the other setups stay
    // saved and the visitor picks one on purpose.
    byok.selectByokProfile?.("");
    page.reload();
    return true;
  }

  /**
   * Count the agents in a network JSON: the entries that are agents (they carry instructions),
   * not toolbox actions.
   *
   * :param network: The parsed garden_care.network.json.
   * :return: The number of agents.
   */
  static countAgents(network) {
    const tools = Array.isArray(network?.tools) ? network.tools : [];
    return tools.filter((tool) => typeof tool?.instructions === "string").length;
  }

  /**
   * Show the network's name and how many agents the published network JSON lists.
   *
   * :param siteBase: The URL of the folder the page is served from.
   * :param fetcher: fetch, replaceable in tests.
   * :return: True when the line was filled in.
   */
  static async showNetwork(siteBase, fetcher = globalThis.fetch) {
    const line = document.querySelector("#assistant-network");
    if (!line) return false;
    try {
      const manifestUrl = new URL("agent-manifest.json", siteBase);
      const manifest = await (await fetcher(manifestUrl)).json();
      const entry = manifest.networks?.[0];
      if (!entry) return false;
      const networkUrl = new URL(entry.hocon ?? "garden_care.network.json", manifestUrl);
      const network = await (await fetcher(networkUrl)).json();
      line.dataset.count = String(LlmSettings.countAgents(network));
      line.dataset.name = manifest.brand ?? entry.name;
      line.dataset.file = networkUrl.pathname.split("/").pop();
      LlmSettings.renderNetwork(line);
      line.hidden = false;
      return true;
    } catch (error) {
      // The line is a nicety; the chat works without it.
      console.error("Could not read the network description", error);
      line.hidden = true;
      return false;
    }
  }

  /** Write the network line in the current language from its data attributes. */
  static renderNetwork(line) {
    line.textContent = t("assistant.network", {
      name: line.dataset.name,
      agents: plural("assistant.agents", Number(line.dataset.count)),
      file: line.dataset.file,
    });
    line.lang = getLocale();
  }

  /**
   * Forget every saved setup and this tab's copy, then reload. The escape from a saved provider
   * that stops the runtime from starting, when its Delete setup button cannot be reached. Uses
   * the runtime's own functions, never a storage key of its own.
   *
   * :param byok: The runtime's byok.js functions.
   */
  static clearSavedSetup(byok) {
    for (const profile of byok.loadByokStore().profiles) byok.deleteByokProfile(profile.id);
    byok.saveTabByokSetup(null);
    byok.selectByokProfile?.("");
    page.reload();
  }

  /**
   * Show the "Clear the saved setup" button and wire it (used when the runtime did not start).
   *
   * :param loadByok: Returns the runtime's byok.js module (a dynamic import in the page).
   * :return: True when the button was shown.
   */
  static offerRecovery(loadByok) {
    const box = document.querySelector("#assistant-recovery");
    const button = document.querySelector("#assistant-clear-setup");
    if (!box || !button) return false;
    if (!button.dataset.wired) {
      button.dataset.wired = "true";
      button.addEventListener("click", async () => LlmSettings.clearSavedSetup(await loadByok()));
    }
    box.hidden = false;
    return true;
  }

  /** Drop every observer (page teardown and tests). */
  static reset() {
    for (const observer of state.observers) observer.disconnect();
    state.observers = [];
    Object.assign(state, { turnActive: false, current: "", stop: null, before: null, root: null });
  }
}
