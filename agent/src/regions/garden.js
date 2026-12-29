// Garden region (AW-30, #72): each bed as a card with its plants as chips (species and variety).
// Choosing a chip opens a detail block inside that bed's card: the plant's facts, its variety
// group and its upcoming tasks. It reads only the demo state view and the page object, so it
// works with the assistant off, offline or failed to boot. Everything shown goes through t()
// and is built with DOM methods and textContent only. The shell only relies on the signature
// renderGarden(container, view, t, ctx); ctx is optional and every field of it is too.

/** Upcoming tasks listed in the detail block; the rest are counted, not listed. */
export const MAX_DETAIL_TASKS = 8;
/** Group id the page reports for a plant whose variety is missing or not in the list. */
const UNMAPPED = "unmapped";

/** The plant the visitor chose. Survives redraws; cleared when the plant disappears. */
let selectedPlantId = null;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * Names the rules know: species names and variety group labels in the visitor's language.
 * Without rules (data not loaded) the ids themselves are shown, so nothing renders blank.
 */
function makeNames(rules, locale) {
  const files = Array.isArray(rules) ? rules : [];
  const bySpecies = new Map(files.map((f) => [f.species, f]));
  return {
    species: (id) => bySpecies.get(id)?.names?.[locale] ?? id,
    group: (speciesId, groupId) =>
      bySpecies.get(speciesId)?.varietyGroups?.find((g) => g.id === groupId)?.label?.[locale] ??
      null,
  };
}

/** Plant id to its variety group id, from the page's own read; empty when the page is missing. */
function groupsByPlant(page) {
  try {
    const state = page?.getGardenState?.();
    if (!state?.ok) return new Map();
    return new Map(state.plants.map((p) => [p.id, p.varietyGroup]));
  } catch {
    return new Map();
  }
}

const plantLabel = (plant, names) =>
  plant.variety === null
    ? names.species(plant.species)
    : `${names.species(plant.species)} ${plant.variety}`;

const detailBoxId = (plantId) => `garden-detail-box-${plantId}`;

function buildChip(plant, names, t, onToggle) {
  const chip = el("button", "garden-chip");
  chip.type = "button";
  chip.dataset.plantId = plant.id;
  const open = plant.id === selectedPlantId;
  chip.setAttribute("aria-expanded", String(open));
  if (open) chip.setAttribute("aria-controls", detailBoxId(plant.id));
  chip.append(el("span", "garden-chip-species", names.species(plant.species)));
  chip.append(el("span", "garden-chip-variety", plant.variety ?? t("garden.detail.noVariety")));
  if (plant.quantity > 1) {
    chip.append(el("span", "garden-chip-qty", t("garden.chipQuantity", { count: plant.quantity })));
  }
  chip.addEventListener("click", () => onToggle(plant.id));
  return chip;
}

function buildDetail(plant, bedName, view, names, groups, t, ctx, onClose) {
  const label = plantLabel(plant, names);
  const headingId = `garden-detail-${plant.id}`;
  const box = el("section", "garden-detail");
  box.id = detailBoxId(plant.id);
  box.setAttribute("aria-labelledby", headingId);
  const heading = el("h4", "garden-detail-title", label);
  heading.id = headingId;
  const close = el("button", "button-quiet garden-detail-close", t("garden.detail.close"));
  close.type = "button";
  close.setAttribute("aria-label", t("garden.detail.closeFor", { plant: label }));
  close.addEventListener("click", onClose);
  const top = el("div", "garden-detail-top");
  top.append(heading, close);
  box.append(top);

  const facts = el("dl", "garden-facts");
  const fact = (name, value) => {
    const row = el("div", "garden-fact");
    row.append(el("dt", "garden-fact-label", name), el("dd", "garden-fact-value", value));
    facts.append(row);
  };
  fact(t("garden.detail.quantity"), String(plant.quantity));
  fact(
    t("garden.detail.planted"),
    plant.plantedYear === null ? t("garden.detail.plantedUnknown") : String(plant.plantedYear),
  );
  fact(t("garden.detail.bed"), bedName);

  // Variety group, and the other plants of this garden in the same group.
  const groupId = groups.get(plant.id);
  let groupText;
  if (groupId === undefined) groupText = t("garden.detail.groupUnavailable");
  else if (groupId === UNMAPPED) groupText = t("garden.group.unmapped");
  else groupText = names.group(plant.species, groupId) ?? groupId;
  fact(t("garden.detail.group"), groupText);
  if (groupId !== undefined && groupId !== UNMAPPED) {
    const mates = view.garden.plants.filter(
      (p) => p.id !== plant.id && p.species === plant.species && groups.get(p.id) === groupId,
    );
    if (mates.length > 0) {
      fact(
        t("garden.detail.groupmates"),
        mates.map((p) => p.variety ?? names.species(p.species)).join(", "),
      );
    }
  }
  box.append(facts);

  // Upcoming tasks of this plant: open ones, soonest first.
  const upcoming = view.garden.tasks
    .filter((task) => task.status === "open" && task.plantId === plant.id)
    .sort((a, b) => (a.dueDate + a.id < b.dueDate + b.id ? -1 : 1));
  const tasksId = `${headingId}-tasks`;
  const tasksHeading = el("h5", "garden-tasks-title", t("garden.detail.tasks"));
  tasksHeading.id = tasksId;
  box.append(tasksHeading);
  if (upcoming.length === 0) {
    box.append(el("p", "garden-empty", t("garden.detail.noTasks")));
    return box;
  }
  const list = el("ul", "garden-task-list");
  list.setAttribute("aria-labelledby", tasksId);
  for (const task of upcoming.slice(0, MAX_DETAIL_TASKS)) {
    const item = el("li", "garden-task");
    const when = ctx.formatDate ? ctx.formatDate(task.dueDate) : task.dueDate;
    const due = el("time", "garden-task-due", t("garden.detail.due", { date: when }));
    due.setAttribute("datetime", task.dueDate);
    const meta = el("p", "garden-task-meta");
    meta.append(el("span", "garden-task-type", t(`taskType.${task.type}`)), due);
    if (task.dueDate < view.today) meta.append(el("span", "garden-overdue", t("garden.overdue")));
    item.append(el("p", "garden-task-title", task.title), meta);
    list.append(item);
  }
  box.append(list);
  if (upcoming.length > MAX_DETAIL_TASKS) {
    box.append(
      el(
        "p",
        "garden-more",
        t("garden.detail.moreTasks", { count: upcoming.length - MAX_DETAIL_TASKS }),
      ),
    );
  }
  return box;
}

/**
 * A bed's name in the visitor's language. Seed beds keep the name they were created with, so a
 * bed that still carries one of the two seed names is shown from the dictionary; a name the
 * visitor or the agent chose is never touched.
 */
function bedName(bed, t) {
  const key = `garden.seedBed.${bed.id}`;
  const en = t(key, {}, "en");
  if (en === key) return bed.name;
  return bed.name === en || bed.name === t(key, {}, "lt") ? t(key) : bed.name;
}

/** Find a chip by plant id without relying on selectors the page may not support. */
function findChip(root, plantId) {
  const stack = [...(root.children ?? [])];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.dataset?.plantId === plantId) return node;
    stack.push(...(node.children ?? []));
  }
  return null;
}

/** Forget the choice (tests; a reset garden drops it by itself when the plant is gone). */
export function clearGardenSelection() {
  selectedPlantId = null;
}

/**
 * Draw the garden region.
 *
 * :param container: The element to fill.
 * :param view: The demo state view ({today, garden}).
 * :param t: The translate function.
 * :param ctx: Optional extras from the shell: {page, rules, locale, formatDate}. Missing pieces
 *     degrade (ids instead of names, no variety group) rather than break the view.
 */
export function renderGarden(container, view, t, ctx = {}) {
  const garden = view.garden;
  const names = makeNames(ctx.rules, ctx.locale ?? garden.locale);
  const groups = groupsByPlant(ctx.page);
  if (selectedPlantId !== null && !garden.plants.some((p) => p.id === selectedPlantId)) {
    selectedPlantId = null;
  }

  // A redraw replaces the buttons; give keyboard focus back to the same plant's chip.
  let focusPlantId = null;
  try {
    const active = document.activeElement;
    if (active && container.contains?.(active)) focusPlantId = active.dataset?.plantId ?? null;
  } catch {
    // no focus information: leave focus alone
  }

  const choose = (plantId) => {
    selectedPlantId = plantId;
    renderGarden(container, view, t, ctx);
    findChip(container, plantId)?.focus?.();
  };
  const toggle = (plantId) => choose(selectedPlantId === plantId ? null : plantId);
  const close = () => {
    const was = selectedPlantId;
    choose(null);
    if (was) findChip(container, was)?.focus?.();
  };

  // Counts with the right plural form per language; without the helper, the "other" form.
  const count = (base, n) => (ctx.plural ? ctx.plural(base, n) : t(`${base}.other`, { count: n }));
  const plantCount = garden.plants.reduce((sum, p) => sum + p.quantity, 0);
  const nodes = [
    el(
      "p",
      "region-summary",
      t("garden.summary", {
        plants: count("garden.plantsCount", plantCount),
        beds: count("garden.bedsCount", garden.beds.length),
      }),
    ),
  ];

  const bedIds = new Set(garden.beds.map((b) => b.id));
  const cards = garden.beds.map((bed) => ({
    id: bed.id,
    name: bedName(bed, t),
    meta: `${t(`garden.sun.${bed.sun}`)} · ${t(`garden.soil.${bed.soil}`)}`,
    plants: garden.plants.filter((p) => p.bedId === bed.id),
  }));
  const loose = garden.plants.filter((p) => p.bedId === null || !bedIds.has(p.bedId));
  if (loose.length > 0) {
    cards.push({ id: "none", name: t("garden.unassigned"), meta: null, plants: loose });
  }

  if (cards.length === 0) {
    nodes.push(el("p", "garden-empty", t("garden.noBeds")));
  } else {
    const list = el("ul", "garden-beds");
    for (const bed of cards) {
      const card = el("li", "garden-bed");
      const headingId = `garden-bed-${bed.id}`;
      const heading = el("h3", "garden-bed-name", bed.name);
      heading.id = headingId;
      card.append(heading);
      if (bed.meta) card.append(el("p", "garden-bed-meta", bed.meta));
      if (bed.plants.length === 0) {
        card.append(el("p", "garden-empty", t("garden.bedEmpty")));
      } else {
        const chips = el("ul", "garden-chips");
        chips.setAttribute("aria-labelledby", headingId);
        for (const plant of bed.plants) {
          const item = el("li", "garden-chip-item");
          item.append(buildChip(plant, names, t, toggle));
          chips.append(item);
        }
        card.append(chips);
        const chosen = bed.plants.find((p) => p.id === selectedPlantId);
        if (chosen) card.append(buildDetail(chosen, bed.name, view, names, groups, t, ctx, close));
      }
      list.append(card);
    }
    nodes.push(list);
  }
  container.replaceChildren(...nodes);
  if (focusPlantId) findChip(container, focusPlantId)?.focus?.();
}
