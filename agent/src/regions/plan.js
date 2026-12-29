// Plan table region (AW-33, #75): the proposed care plan, one table per plant, so the visitor
// can review it before approving. The rows are the same data the confirmation dialog lists:
// the page gives them through reviewApplyCarePlan (see latestPlanReview), nothing is recomputed
// here. Region modules never import page.js or i18n.js (the build would copy a second garden
// state); ui.js passes what is needed in `deps`. Text goes in with textContent only.

/** Only http(s) links are made clickable, whatever the data says. */
export function safeHref(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Group the review's tasks by plant, in order of first appearance, each group by date.
 *
 * :param tasks: Tasks from reviewApplyCarePlan.
 * :return: [{plantId, label, tasks}].
 */
export function groupByPlant(tasks) {
  const groups = new Map();
  for (const task of tasks) {
    if (!groups.has(task.plantId)) {
      groups.set(task.plantId, { plantId: task.plantId, label: task.plantLabel, tasks: [] });
    }
    groups.get(task.plantId).tasks.push(task);
  }
  for (const group of groups.values()) {
    group.tasks.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  }
  return [...groups.values()];
}

function cell(tag, className, label, ...content) {
  const el = document.createElement(tag);
  el.className = className;
  // On a phone the cell shows its column name itself (CSS reads data-label).
  if (label) el.dataset.label = label;
  el.append(...content);
  return el;
}

function sourceCell(task, deps) {
  const href = safeHref(task.sourceUrl);
  if (!href) return cell("td", "plan-source", deps.t("plan.col.source"), task.source);
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = task.source;
  const hint = document.createElement("span");
  hint.className = "plan-visually-hidden";
  hint.textContent = ` (${deps.t("plan.opensNewTab")})`;
  link.append(hint);
  return cell("td", "plan-source", deps.t("plan.col.source"), link);
}

function row(task, deps) {
  const { t, formatDate } = deps;
  const tr = document.createElement("tr");
  const when = document.createElement("time");
  when.setAttribute("datetime", task.dueDate);
  when.textContent = formatDate(task.dueDate);
  const what = document.createElement("strong");
  what.textContent = `${t(`taskType.${task.type}`)}: ${task.title}`;
  const taskCell = cell("td", "plan-task", t("plan.col.task"), what);
  if (task.safetyNotice) {
    const notice = document.createElement("span");
    notice.className = "plan-safety";
    notice.textContent = task.safetyNotice;
    taskCell.append(notice);
  }
  tr.append(
    cell("td", "plan-date", t("plan.col.date"), when),
    taskCell,
    cell("td", "plan-reason", t("plan.col.reason"), task.reason || t("plan.noReason")),
    sourceCell(task, deps),
  );
  return tr;
}

/**
 * Heading text per group: "Species: variety" (just the species when the plant has no variety),
 * plus the bed name when two groups would otherwise read the same.
 */
export function headingsFor(groups, deps) {
  const info = groups.map((g) => deps.plantInfo?.(g.plantId, g.tasks[0]) ?? {});
  const base = groups.map((g, i) => {
    const species = info[i].species;
    if (!species || g.label === species || g.label === info[i].speciesId) return species ?? g.label;
    return `${species}: ${g.label}`;
  });
  return base.map((text, i) => {
    const twin = base.some((other, j) => j !== i && other === text);
    return twin && info[i].bed ? `${text} (${info[i].bed})` : text;
  });
}

function groupSection(group, index, headingText, deps) {
  const { t, plural } = deps;
  const section = document.createElement("section");
  section.className = "plan-group";
  const headingId = `plan-group-${index}`;
  section.setAttribute("aria-labelledby", headingId);
  const heading = document.createElement("h3");
  heading.id = headingId;
  heading.textContent = headingText;
  const count = document.createElement("span");
  count.className = "plan-group-count";
  count.textContent = plural("plan.countTasks", group.tasks.length);
  heading.append(" ", count);

  const table = document.createElement("table");
  table.className = "plan-table";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const key of ["date", "task", "reason", "source"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = t(`plan.col.${key}`);
    headRow.append(th);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  body.append(...group.tasks.map((task) => row(task, deps)));
  table.append(head, body);
  section.append(heading, table);
  return section;
}

/**
 * Draw the plan region.
 *
 * :param container: The element to fill.
 * :param review: The page's latestPlanReview(): null before any preview, else {ok, count,
 *   alreadyApplied, tasks} or the refusal {ok: false, reason}.
 * :param deps: {t, plural, formatDate, status, plantInfo}, passed in by ui.js: status is the
 *   persistent live-region element, plantInfo(plantId) gives {species, speciesId, bed}.
 * :return: True when the region has something to show (the shell hides the panel otherwise).
 */
export function renderPlan(container, review, deps) {
  const { t, plural, status } = deps;
  // One live region that stays in the page: its text is updated in place, so a screen reader
  // announces each change instead of a freshly created element.
  const say = (text) => {
    if (status.textContent !== text) status.textContent = text;
  };
  const note = (text) => {
    say(text);
    container.replaceChildren();
    return true;
  };
  if (!review) {
    say("");
    container.replaceChildren();
    return false;
  }
  if (!review.ok) {
    if (review.reason === "stale-plan") return note(t("plan.stale"));
    if (review.reason === "limit-exceeded" && review.planSize) {
      return note(
        t("plan.tooBig", {
          tasks: plural("plan.countTasks", review.planSize),
          max: review.limit,
        }),
      );
    }
    return note(t("plan.unavailable"));
  }
  if (review.count === 0) return note(t(review.alreadyApplied > 0 ? "plan.empty" : "plan.noTasks"));

  const groups = groupByPlant(review.tasks);
  const headings = headingsFor(groups, deps);
  say(
    t("plan.summary", {
      tasks: plural("plan.countTasks", review.count),
      plants: plural("plan.countPlants", groups.length),
    }),
  );
  const hint = document.createElement("p");
  hint.className = "plan-hint";
  hint.textContent = t("plan.hint");
  container.replaceChildren(
    hint,
    ...groups.map((group, index) => groupSection(group, index, headings[index], deps)),
  );
  return true;
}
