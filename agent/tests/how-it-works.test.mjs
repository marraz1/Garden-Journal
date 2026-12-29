// node --test agent/tests/how-it-works.test.mjs
// AW-34 (#76): the "How it works" drawer. Each factual statement is pinned to what the repository
// really contains, so the copy cannot drift from the build. No model, no key, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ABOUT_MODELS } from "../src/about-models.js";
import { dictionaries, t } from "../src/i18n.js";
import {
  HOW_LINKS,
  HOW_SECTIONS,
  buildHowBody,
  modelStatusText,
  renderHow,
} from "../src/how-it-works.js";
import { root } from "./helpers.mjs";

const read = (...p) => readFileSync(path.join(root, ...p), "utf8");
const html = read("agent/src/index.html");
const css = read("agent/src/style.css");

/** A minimal element tree, enough to read what buildHowBody makes. */
class El {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attrs = {};
    this.className = "";
    this.textContent = "";
    this.id = "";
  }
  append(...c) {
    this.children.push(...c);
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
  }
  walk(fn) {
    fn(this);
    for (const c of this.children) c.walk(fn);
  }
}
const fakeDoc = { createElement: (tag) => new El(tag) };
const build = (locale) => buildHowBody(fakeDoc, (k) => t(k, {}, locale), locale);
const allText = (nodes) => {
  const out = [];
  for (const n of nodes) n.walk((e) => e.textContent && out.push(e.textContent));
  return out;
};

const howKeys = Object.keys(dictionaries.en).filter((k) => k.startsWith("how."));

test("every how.* key exists in en and lt, and every key used is defined", () => {
  assert.ok(howKeys.length > 30);
  for (const k of howKeys) assert.ok(dictionaries.lt[k]?.trim(), `lt.${k}`);
  const used = new Set(["how.intro", "how.data.models"]);
  for (const s of HOW_SECTIONS) {
    used.add(`how.${s.id}.title`);
    for (const k of [...s.paragraphs, ...s.items]) used.add(k);
  }
  for (const k of ["how.link.network", "how.link.repo", "how.link.rules", "how.link.newTab"])
    used.add(k);
  for (const k of used) assert.ok(Object.hasOwn(dictionaries.en, k), `missing ${k}`);
  // No dead copy either: the page chrome keys are used by index.html.
  const chrome = new Set(["how.open", "how.title", "how.close"]);
  for (const k of howKeys) assert.ok(used.has(k) || chrome.has(k), `unused ${k}`);
  for (const k of chrome) assert.ok(html.includes(`data-i18n="${k}"`), `index.html uses ${k}`);
});

test("AC1: it says the visitor's key pays and that chat and page data go to the chosen provider", () => {
  const en = dictionaries.en;
  assert.match(en["how.data.pays"], /You pay/);
  assert.match(en["how.data.pays"], /own key/);
  assert.match(en["how.data.leaves"], /chat/);
  assert.match(en["how.data.leaves"], /page data/);
  assert.match(en["how.data.leaves"], /provider you choose/);
  assert.match(en["how.data.key"], /never to this site/);
  assert.match(dictionaries.lt["how.data.leaves"], /pasirinktam/);
});

test("AC2: links to the published network JSON and the repository", () => {
  const body = build("en");
  const links = [];
  for (const n of body)
    n.walk((e) => {
      if (e.tag === "a") links.push(e);
    });
  const hrefs = links.map((a) => a.attrs.href);
  assert.ok(hrefs.includes(HOW_LINKS.network));
  assert.ok(hrefs.includes(HOW_LINKS.repo));
  assert.ok(hrefs.includes(HOW_LINKS.rules));
  for (const a of links) {
    assert.equal(a.attrs.rel, "noopener noreferrer");
    assert.equal(a.attrs.target, "_blank");
    assert.ok(a.textContent.trim());
  }
  // The network JSON link points at the file the build publishes; the repo is the git remote.
  assert.equal(path.basename(HOW_LINKS.network), "garden_care.network.json");
  const net = JSON.parse(read("public/agent/garden_care.network.json"));
  assert.ok(net && typeof net === "object");
  assert.match(read("package.json"), /"name"/);
  assert.ok(HOW_LINKS.repo.startsWith("https://github.com/marraz1/Garden-Journal"));
  assert.ok(HOW_LINKS.rules.startsWith(`${HOW_LINKS.repo}/tree/main/data/care-rules`));
});

test("the two agents named in the drawer are the two in the network, and the planner cannot write", () => {
  const net = JSON.parse(read("public/agent/garden_care.network.json"));
  const agents = Object.fromEntries(
    net.tools.filter((a) => a.instructions).map((a) => [a.name, a]),
  );
  assert.deepEqual(Object.keys(agents).sort(), ["care_planner", "garden_assistant"]);
  const writes = [
    "website_add_plant",
    "website_complete_task",
    "website_reschedule_task",
    "website_apply_care_plan",
  ];
  for (const w of writes) assert.ok(agents.garden_assistant.tools.includes(w), w);
  for (const w of writes) assert.ok(!agents.care_planner.tools.includes(w), `planner has ${w}`);
  assert.match(dictionaries.en["how.agents.planner"], /only read/);
});

test("only apply_care_plan asks for confirmation; the other writes do not", () => {
  const src = read("agent/src/site-actions.js");
  assert.equal([...src.matchAll(/effect: "irreversible"/g)].length, 1);
  const site = read("agent/src/site.js");
  assert.ok(/apply_care_plan:\s*\{/.test(site));
  assert.equal([...site.matchAll(/^ {2}[a-z_]+: \{\n {4}title:/gm)].length, 1);
  assert.match(dictionaries.en["how.confirm.apply"], /lists every task/);
  assert.match(dictionaries.en["how.confirm.other"], /straight away/);
});

test("the cannot-do list matches the network's refusal rule, and spraying has no product or dose", () => {
  const hocon = read("agent/garden_care.hocon");
  const rule = hocon.match(/This site cannot do these things[^\n]*/)[0];
  for (const phrase of [
    "spray product or a dose",
    "diagnose a plant disease",
    "forecast the weather",
    "other than the one its care rules cover",
    "closed",
  ])
    assert.ok(rule.includes(phrase), phrase);
  assert.equal(HOW_SECTIONS.find((s) => s.id === "cannot").items.length, 6);
  assert.match(dictionaries.en["how.rules.region"], /central Lithuania/);
  const rules = JSON.parse(read("public/agent/data/care-rules.json"));
  const regions = new Set(rules.flatMap((f) => f.rules.flatMap((r) => r.appliesTo?.regions ?? [])));
  assert.deepEqual([...regions], ["LT-central"]);
  // Every rule has a source link, as the drawer says.
  for (const f of rules) for (const r of f.rules) assert.ok(r.source?.url, `${f.species} source`);
});

test("the open assets the drawer names exist, and the shared read is read only", () => {
  const bridge = read("agent/src/bridge/bridge-actions.js");
  assert.deepEqual(
    [...bridge.matchAll(/name: "([a-z_]+)"/g)].map((m) => m[1]),
    ["list_care_rules"],
  );
  assert.ok(!/effect: "(write|irreversible)"/.test(bridge), "the shared read has no write");
  assert.ok(read("data/care-rules/README.md").length > 0);
  assert.ok(read("src/lib/care/plan.ts").length > 0);
  assert.match(read("agent/OPEN-ASSETS.md"), /no `LICENSE` file/);
  assert.match(dictionaries.en["how.open.licence"], /has not been published/);
});

test("the drawer does not promise a live-model check that was not run", () => {
  assert.equal(ABOUT_MODELS.recommended.status, "not-run-live");
  assert.equal(modelStatusText("en"), ABOUT_MODELS.text.en.status);
  assert.equal(modelStatusText("lt"), ABOUT_MODELS.text.lt.status);
  const text = allText(build("en")).join(" ");
  assert.ok(text.includes("has not been recorded yet"));
  assert.ok(!/verified|has been tested|was tested/i.test(text));
});

test("rendering uses textContent only, in both languages, one heading per section", () => {
  for (const locale of ["en", "lt"]) {
    const body = build(locale);
    const headings = [];
    for (const n of body) n.walk((e) => e.tag === "h3" && headings.push(e));
    assert.equal(headings.length, HOW_SECTIONS.length);
    for (const s of body.filter((n) => n.tag === "section"))
      assert.ok(s.attrs["aria-labelledby"].startsWith("how-h-"));
    assert.ok(allText(body).every((x) => x.trim()));
  }
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(read("agent/src/how-it-works.js")));
  assert.equal([...read("agent/src/how-it-works.js").matchAll(/textContent\s*=\s*"/g)].length, 0);
});

test("the drawer is a native modal dialog, keyboard reachable, 44 px targets, dark-mode safe", () => {
  assert.match(html, /<dialog id="how-drawer"[^>]*aria-labelledby="how-title"/);
  assert.match(html, /<button[^>]*id="how-open"/);
  assert.match(html, /<button[^>]*id="how-close"/);
  const src = read("agent/src/how-it-works.js");
  assert.ok(src.includes("showModal()"), "showModal gives focus trap and Escape");
  assert.ok(!/addEventListener\("keydown"/.test(src), "no hand-made key handling to get wrong");
  const block = css.slice(css.indexOf('"How it works" drawer'));
  assert.match(block, /\.how-link \{[^}]*min-height: var\(--target\)/);
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(block), "colours come from the tokens");
  assert.ok(!/font-size:\s*\d+px/.test(block));
  assert.match(block, /background: var\(--card\)/);
  assert.ok(!/backdrop-filter/.test(block), "a sheet is solid");
});

test("the drawer is wired from the shell and ships inside ui.js", () => {
  const ui = read("agent/src/ui.js");
  assert.match(ui, /wireHow\(\)/);
  assert.match(ui, /renderHow\(\)/);
  const out = read("public/agent", "ui.js");
  assert.ok(out.includes("how-drawer"), "the build includes the drawer");
  assert.ok(!/from"\.\/how-it-works/.test(out));
});

test("D1: a state change while the drawer is open keeps focus (no rebuild unless the language changed)", () => {
  const body = new El("div");
  body.dataset = {};
  let rebuilds = 0;
  body.replaceChildren = (...nodes) => {
    rebuilds += 1;
    body.children = nodes;
  };
  const root = { ...fakeDoc, querySelector: () => body };
  renderHow(root, "en");
  const link = [];
  for (const n of body.children) n.walk((e) => e.tag === "a" && link.push(e));
  globalThis.document ??= {};
  const before = globalThis.document.activeElement;
  globalThis.document.activeElement = link[0];
  for (let i = 0; i < 3; i += 1) renderHow(root, "en"); // three garden changes
  assert.equal(rebuilds, 1);
  assert.equal(globalThis.document.activeElement, link[0]);
  assert.ok(body.children.some((n) => n.walk && true));
  assert.ok(link[0].children.length, "link carries the new-tab hint");
  renderHow(root, "lt"); // a language switch does rebuild
  assert.equal(rebuilds, 2);
  globalThis.document.activeElement = before;
});

test("D2-D4: copy claims only what is true", () => {
  for (const l of ["en", "lt"])
    assert.ok(!/reuse|naudoti savo/.test(dictionaries[l]["how.open.assets"]));
  assert.match(dictionaries.en["how.rules.sources"], /LAMMC/);
  assert.match(dictionaries.en["how.rules.sources"], /Ministry of Agriculture/);
  assert.match(dictionaries.en["how.rules.sources"], /Royal Horticultural Society/);
  assert.match(dictionaries.en["how.cannot.intro"], /not been tested with a live model/);
});
