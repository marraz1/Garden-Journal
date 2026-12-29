// The "How it works" drawer (AW-34): what the page is built from and who pays for what, in
// the visitor's language. It is a native modal <dialog> (focus stays inside, Escape closes, the
// page behind is inert) styled as a side sheet.
//
// Honesty rule: every statement here must be true of what is in the repository. The facts are
// pinned by agent/tests/how-it-works.test.mjs (network agents, tools, rule sources, dialog,
// refusal list). Change the copy and the test together. No live-model run has been recorded
// (agent/EVAL.md), so the models section repeats about-models.js instead of promising more.
import { ABOUT_MODELS } from "./about-models.js";
import { getLocale, t } from "./i18n.js";

/** Where the published links point. The relative one resolves against /agent/. */
export const HOW_LINKS = {
  network: "./garden_care.network.json",
  repo: "https://github.com/marraz1/Garden-Journal",
  rules: "https://github.com/marraz1/Garden-Journal/tree/main/data/care-rules",
};

/**
 * The drawer's content: one entry per section, in order. `paragraphs` and `items` are
 * how.* dictionary keys; `models` marks the section whose last line is the live-check status.
 * `links` are keys of HOW_LINKS, shown as links under the section.
 */
export const HOW_SECTIONS = [
  {
    id: "agents",
    paragraphs: ["how.agents.intro"],
    items: ["how.agents.front", "how.agents.planner"],
  },
  { id: "engine", paragraphs: ["how.engine.engine", "how.engine.model"], items: [] },
  {
    id: "rules",
    paragraphs: ["how.rules.sources", "how.rules.region"],
    items: [],
    links: ["rules"],
  },
  { id: "confirm", paragraphs: ["how.confirm.apply", "how.confirm.other"], items: [] },
  {
    id: "data",
    paragraphs: ["how.data.pays", "how.data.leaves", "how.data.key", "how.data.stored"],
    items: [],
    models: true,
  },
  {
    id: "cannot",
    paragraphs: ["how.cannot.intro"],
    items: [
      "how.cannot.products",
      "how.cannot.diagnosis",
      "how.cannot.weather",
      "how.cannot.regions",
      "how.cannot.reminders",
      "how.cannot.real",
    ],
  },
  {
    id: "open",
    paragraphs: ["how.open.assets", "how.open.bridge", "how.open.licence"],
    items: [],
    links: ["network", "repo"],
  },
];

const LINK_LABELS = {
  network: "how.link.network",
  repo: "how.link.repo",
  rules: "how.link.rules",
};

/** The live-check status line from about-models.js, in the visitor's language. */
export function modelStatusText(locale = getLocale()) {
  return ABOUT_MODELS.text[locale]?.status ?? ABOUT_MODELS.text.en.status;
}

function make(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Build the drawer body. Text is set with textContent only.
 *
 * :param doc: The document (a parameter so the test can pass a stand-in).
 * :param translate: The translate function (t).
 * :param locale: The visitor's language.
 * :return: A list of elements to put in the drawer body.
 */
export function buildHowBody(doc = document, translate = t, locale = getLocale()) {
  const nodes = [];
  nodes.push(make(doc, "p", "how-lead", translate("how.intro")));
  for (const section of HOW_SECTIONS) {
    const wrap = make(doc, "section", "how-section");
    const headingId = `how-h-${section.id}`;
    wrap.setAttribute("aria-labelledby", headingId);
    const heading = make(doc, "h3", "how-heading", translate(`how.${section.id}.title`));
    heading.id = headingId;
    wrap.append(heading);
    for (const key of section.paragraphs) wrap.append(make(doc, "p", "how-text", translate(key)));
    if (section.items.length) {
      const list = make(doc, "ul", "how-list");
      for (const key of section.items) list.append(make(doc, "li", "", translate(key)));
      wrap.append(list);
    }
    if (section.models) {
      wrap.append(make(doc, "p", "how-text", translate("how.data.models")));
      wrap.append(make(doc, "p", "how-text", modelStatusText(locale)));
    }
    if (section.links?.length) {
      const list = make(doc, "ul", "how-links");
      for (const name of section.links) {
        const link = make(doc, "a", "how-link", translate(LINK_LABELS[name]));
        link.setAttribute("href", HOW_LINKS[name]);
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
        const hint = make(doc, "span", "how-sr", ` ${translate("how.link.newTab")}`);
        link.append(hint);
        const item = make(doc, "li", "");
        item.append(link);
        list.append(item);
      }
      wrap.append(list);
    }
    nodes.push(wrap);
  }
  return nodes;
}

/** Fill the drawer in the current language. Safe to call on every render. */
export function renderHow(root = document, locale = getLocale()) {
  const body = root.querySelector("#how-body");
  if (!body) return;
  // render() runs on every garden change. Rebuilding the drawer then would detach a focused
  // link and drop focus to the page, so rebuild only when the language changed.
  if (body.dataset.locale === locale && body.children.length) return;
  body.dataset.locale = locale;
  body.replaceChildren(...buildHowBody(root, t, locale));
}

/** Open and close behaviour. Called once from ui.js. */
export function wireHow(root = document) {
  const dialog = root.querySelector("#how-drawer");
  const open = root.querySelector("#how-open");
  if (!dialog || !open) return;
  open.addEventListener("click", () => {
    renderHow(root);
    dialog.showModal();
  });
  root.querySelector("#how-close")?.addEventListener("click", () => dialog.close());
  // A click on the backdrop lands on the dialog element itself, not on its content.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
