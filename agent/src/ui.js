// The page shell: header (name, demo badge, today, language, reset), the garden and task
// regions, notices and the static copy. The assistant itself is mounted by site.js.
// Regions are separate modules (regions/*.js) so the garden view and the task list can grow
// without touching the shell. Everything shown goes through the dictionaries (i18n.js) and
// is built with DOM methods, never innerHTML.
import { App } from "./page.js";
import { LOCALES, getLocale, formatDate, plural, t } from "./i18n.js";
import { renderGarden } from "./regions/garden.js";
import { renderTasks } from "./regions/tasks.js";
import { renderPlan } from "./regions/plan.js";
import { wireExport } from "./regions/export-plan.js";
import { renderHow, wireHow } from "./how-it-works.js";
import { drawRevealing, focusKey, restoreFocus, setText } from "./a11y.js";

/** Event (and `data-garden-rendered` flag) that tells site.js the first render is done. */
export const GARDEN_RENDERED = "garden-rendered";

const $ = (selector) => document.querySelector(selector);

/** Translate every element marked data-i18n, and set the document language. */
export function applyStaticCopy() {
  document.documentElement.lang = getLocale();
  for (const el of document.querySelectorAll("[data-i18n]")) {
    setText(el, t(el.dataset.i18n));
  }
  for (const el of document.querySelectorAll("[data-i18n-label]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nLabel));
  }
  // The main app is Lithuanian at "/" and English under "/en" (next-intl, lt unprefixed).
  const appLink = $("#app-link");
  if (appLink) appLink.setAttribute("href", getLocale() === "lt" ? "/" : "/en");
  document.title = t("app.title");
  $('meta[name="description"]')?.setAttribute("content", t("app.description"));
}

/** Mark the active language button for assistive technology. */
function renderLanguageSwitch() {
  for (const code of LOCALES) {
    const button = $(`#lang-${code}`);
    if (button) button.setAttribute("aria-pressed", String(getLocale() === code));
  }
}

/** Show the state module's one-off notice (storage trouble, bad clock), if there is one. */
function renderNotice(view) {
  const box = $("#notice");
  const text = $("#notice-text");
  if (!view.notice) {
    box.hidden = true;
    return;
  }
  setText(text, t(`notice.${view.notice}`));
  box.hidden = false;
}

/** Species and bed of a plant, for the plan table's group headings. */
function plantInfo(plantId) {
  const garden = App.state?.getState().garden;
  const plant = garden?.plants.find((p) => p.id === plantId);
  if (!plant) return {};
  const rules = Array.isArray(App.rules) ? App.rules : [];
  const file = rules.find((f) => f.species === plant.species);
  return {
    speciesId: plant.species,
    species: file?.names?.[getLocale()] ?? plant.species,
    bed: garden.beds.find((b) => b.id === plant.bedId)?.name,
  };
}

/** Draw the plan table from the page's newest preview; the panel stays hidden until there is one. */
function renderPlanRegion() {
  const review = App.page?.latestPlanReview?.() ?? null;
  drawRevealing($("#plan"), $("#plan-status"), (status) =>
    renderPlan($("#plan-region"), review, { t, plural, formatDate, status, plantInfo }),
  );
}

/** Redraw everything that depends on the garden or the language. */
export function render() {
  const keepFocus = focusKey();
  applyStaticCopy();
  renderLanguageSwitch();
  const loading = $("#load-status");
  if (!App.state) {
    setText(loading, t("app.loadFailed"));
    loading.dataset.failed = "1";
    loading.hidden = false;
    return;
  }
  loading.hidden = true;
  const view = App.state.getState();
  const today = $("#today-date");
  today.textContent = formatDate(view.today);
  today.setAttribute("datetime", view.today);
  renderNotice(view);
  renderGarden($("#garden-region"), view, t, {
    page: App.page,
    rules: App.rules,
    locale: getLocale(),
    formatDate,
    plural,
  });
  renderTasks($("#tasks-region"), view, t, {
    page: App.page,
    state: App.state,
    formatDate,
    plural,
  });
  renderPlanRegion();
  renderHow();
  restoreFocus(document, keepFocus);
}

function wire() {
  for (const code of LOCALES) {
    $(`#lang-${code}`).addEventListener("click", () => {
      App.setLanguage(code);
      render();
    });
  }
  $("#reset-demo").addEventListener("click", () => {
    if (!window.confirm(t("app.resetConfirm"))) return;
    App.reset();
    render();
  });
  $("#notice-dismiss").addEventListener("click", () => {
    App.state?.dismissNotice();
    render();
  });
  wireHow();
  wireExport($("#export-plan"), $("#tasks-status"), {
    t,
    plural,
    getView: () => App.state.getState(),
    getRules: () => App.rules,
    getLocale,
  });
  // Buttons and the agent change the same state; both end up here.
  App.state?.subscribe(render);
  // A preview changes no garden data, so it has its own signal.
  App.page?.onPreview?.(renderPlanRegion);
}

if (typeof window !== "undefined") {
  wire();
  render();
  // AW-37: site.js waits for this before it requests the runtime, so the garden, tasks and plan
  // are on screen first. The flag covers a listener that attaches after the event.
  document.documentElement.dataset.gardenRendered = "1";
  document.dispatchEvent(new Event(GARDEN_RENDERED));
}
