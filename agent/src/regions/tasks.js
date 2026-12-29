// Tasks region (AW-31, #73): open tasks grouped overdue / today / this week / later, with
// complete and reschedule controls, a recurrence badge and the label notice on spraying tasks.
//
// Buttons and the agent change the same garden: every action here goes through the App.page
// methods the site actions wrap (`completeTask`, `rescheduleTask`), so the two cannot drift.
// The page, `formatDate` and `plural` come in as the fourth argument because this file must not
// import ./page.js or ./i18n.js itself: the bundler would copy them in, and a second copy of
// page.js would hold a second garden.
// Built with DOM methods and textContent only, never innerHTML.
import { bucketForDueDate } from "../../../src/lib/dates";

/** Bucket order on the page; also the i18n key suffixes (`tasks.bucket.<key>`). */
export const BUCKETS = ["overdue", "today", "thisWeek", "later"];

/** Failure reasons of these two actions that have their own copy; anything else reads as internal. */
const KNOWN_REASONS = ["invalid-input", "invalid-date", "not-found", "task-done", "internal"];

/**
 * Split the open tasks into the four buckets with the main app's `bucketForDueDate`.
 * Oldest first inside a bucket, ties by title, so the order is stable between redraws.
 *
 * :param tasks: The garden's tasks (open and done).
 * :param today: Today as yyyy-MM-dd (Vilnius, from the state view).
 * :return: {overdue, today, thisWeek, later, done}; `done` is newest completion first.
 */
export function groupTasks(tasks, today) {
  const groups = { overdue: [], today: [], thisWeek: [], later: [], done: [] };
  for (const task of tasks) {
    if (task.status === "open") groups[bucketForDueDate(task.dueDate, today)].push(task);
    else groups.done.push(task);
  }
  const byDue = (a, b) =>
    a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.title.localeCompare(b.title);
  for (const key of BUCKETS) groups[key].sort(byDue);
  groups.done.sort((a, b) =>
    a.completedOn < b.completedOn ? 1 : a.completedOn > b.completedOn ? -1 : 0,
  );
  return groups;
}

/**
 * The recurrence badge text, e.g. "Every week" or "Every 3 days".
 *
 * :param recurrence: {freq, interval} or null.
 * :param t: The translate function.
 * :param plural: The plural helper from i18n.js.
 * :return: The text, or null for a one-off task.
 */
export function recurrenceText(recurrence, t, plural) {
  if (!recurrence) return null;
  const { freq, interval } = recurrence;
  if (interval === 1) return t(`tasks.repeat.${freq}`);
  return plural(`tasks.repeatEvery.${freq}`, interval);
}

// What the page remembers between redraws (the shell redraws on every state change).
const ui = {
  rescheduleId: null, // the task whose date form is open
  status: null, // {text} for the live region, or null
  formError: null, // {taskId, text}
  focus: null, // selector to focus after the next draw
  draft: null, // {taskId, value}: what the visitor typed in the open date field
  doneOpen: false, // the "Done" list is expanded
};

/** Where focus goes once a task has left its list: not the live region, see renderTasks. */
const SUMMARY_FOCUS = "[data-tasks-summary]";
let last = null; // arguments of the latest draw, for redraws we trigger ourselves

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const reasonKey = (result) =>
  `tasks.error.${KNOWN_REASONS.includes(result.reason) ? result.reason : "internal"}`;

/** The status line in the current language; `date` params are ISO and formatted here. */
function statusText(status, t, deps) {
  if (!status) return "";
  const params = { ...status.params };
  if (params.date) params.date = deps.formatDate(params.date);
  const head = t(status.key, params);
  return status.reasonKey ? `${head} ${t(status.reasonKey)}` : head;
}

/**
 * The one live region. It lives in the shell (index.html) and is only ever updated, because a
 * region created with its text already in place is not announced by some screen readers. A shell
 * without it gets one created once, next to the task region.
 */
function statusElement(container) {
  let status = document.getElementById("tasks-status");
  if (!status) {
    status = el("p", "tasks-status");
    status.id = "tasks-status";
    status.setAttribute("role", "status");
    container.before(status);
  }
  return status;
}

function redraw(focus) {
  if (!last) return;
  ui.focus = focus ?? null;
  renderTasks(last.container, last.view, last.t, last.deps);
}

/** The state after our own call: the subscription has redrawn once with an older `last.view`. */
function freshView() {
  return last.deps.state ? last.deps.state.getState() : last.view;
}

function redrawFresh(focus) {
  if (!last) return;
  last.view = freshView();
  redraw(focus);
}

/** Complete a task through the page; shows what happened, including the next occurrence. */
function complete(task) {
  const { page } = last.deps;
  const result = page.completeTask({ taskId: task.id });
  ui.rescheduleId = null;
  ui.formError = null;
  // Keys and values, not text: the message is translated again on every draw, so it follows a
  // language switch. Dates stay ISO until then.
  if (!result.ok) {
    ui.status = {
      key: "tasks.completeFailed",
      params: { title: task.title },
      reasonKey: reasonKey(result),
    };
  } else if (result.next) {
    ui.status = {
      key: "tasks.completedNext",
      params: { title: task.title, date: result.next.dueDate },
    };
  } else {
    ui.status = { key: "tasks.completed", params: { title: task.title } };
  }
  redrawFresh(SUMMARY_FOCUS);
}

/** Reschedule a task through the page; keeps the form open with the reason when it fails. */
function reschedule(task, date) {
  const { page } = last.deps;
  const result = page.rescheduleTask({ taskId: task.id, date });
  if (!result.ok) {
    ui.formError = { taskId: task.id, key: reasonKey(result) };
    redrawFresh(`[data-task-date="${task.id}"]`);
    return;
  }
  ui.rescheduleId = null;
  ui.formError = null;
  ui.draft = null;
  ui.status = { key: "tasks.rescheduled", params: { title: task.title, date } };
  redrawFresh(SUMMARY_FOCUS);
}

function openForm(task) {
  ui.rescheduleId = task.id;
  ui.formError = null;
  ui.draft = null;
  redraw(`[data-task-date="${task.id}"]`);
}

function closeForm(task) {
  ui.rescheduleId = null;
  ui.formError = null;
  ui.draft = null;
  redraw(`[data-task-reschedule="${task.id}"]`);
}

function buildForm(task, t) {
  const form = el("form", "tasks-form");
  const id = `tasks-date-${task.id}`;
  const label = el("label", "tasks-form-label", t("tasks.newDate"));
  label.htmlFor = id;
  const input = el("input", "tasks-date");
  input.type = "date";
  input.id = id;
  input.required = true;
  // A redraw caused by something else (the agent changed the garden) keeps what was typed.
  input.value = ui.draft?.taskId === task.id ? ui.draft.value : task.dueDate;
  input.addEventListener("input", () => {
    ui.draft = { taskId: task.id, value: input.value };
  });
  input.dataset.taskDate = task.id;
  const save = el("button", "tasks-save", t("tasks.save"));
  save.type = "submit";
  const cancel = el("button", "button-quiet", t("tasks.cancel"));
  cancel.type = "button";
  cancel.addEventListener("click", () => closeForm(task));
  form.append(label, input, save, cancel);
  if (ui.formError?.taskId === task.id) {
    const error = el("p", "tasks-error", t(ui.formError.key));
    error.id = `tasks-error-${task.id}`;
    error.setAttribute("role", "alert");
    // Tie the message to the field: focus returns to it, so the message is read with its name.
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", error.id);
    form.append(error);
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    reschedule(task, input.value);
  });
  return form;
}

function buildTask(task, bucket, t, deps) {
  const item = el("li", "tasks-item");
  item.dataset.taskId = task.id;
  if (bucket === "overdue") item.classList.add("tasks-item-overdue");

  const head = el("div", "tasks-item-head");
  head.append(el("span", "tasks-title", task.title));
  const meta = el("p", "tasks-meta");
  const due = el("time", "tasks-due", deps.formatDate(task.dueDate));
  due.setAttribute("datetime", task.dueDate);
  meta.append(due, el("span", "tasks-type", t(`taskType.${task.type}`)));
  const repeat = recurrenceText(task.recurrence, t, deps.plural);
  if (repeat) meta.append(el("span", "badge tasks-badge", repeat));
  head.append(meta);
  item.append(head);

  if (task.type === "spraying") {
    // Shown with every spraying task, in the visitor's language: the product label rules.
    item.append(el("p", "tasks-notice", t("tasks.sprayNotice")));
  }

  const actions = el("div", "tasks-actions");
  const done = el("button", "tasks-complete", t("tasks.complete"));
  done.type = "button";
  done.dataset.taskComplete = task.id;
  done.setAttribute("aria-label", t("tasks.completeLabel", { title: task.title }));
  done.addEventListener("click", () => complete(task));
  const move = el("button", "button-quiet", t("tasks.reschedule"));
  move.type = "button";
  move.dataset.taskReschedule = task.id;
  move.setAttribute("aria-label", t("tasks.rescheduleLabel", { title: task.title }));
  move.setAttribute("aria-expanded", String(ui.rescheduleId === task.id));
  move.addEventListener("click", () =>
    ui.rescheduleId === task.id ? closeForm(task) : openForm(task),
  );
  actions.append(done, move);
  item.append(actions);
  if (ui.rescheduleId === task.id) item.append(buildForm(task, t));
  return item;
}

function buildBucket(key, tasks, t, deps) {
  const section = el("section", "tasks-bucket");
  const headingId = `tasks-bucket-${key}`;
  section.setAttribute("aria-labelledby", headingId);
  const heading = el("h3", "tasks-bucket-title");
  heading.id = headingId;
  heading.append(t(`tasks.bucket.${key}`), " ", el("span", "tasks-count", String(tasks.length)));
  section.append(heading);
  if (tasks.length === 0) {
    section.append(el("p", "tasks-empty", t(`tasks.empty.${key}`)));
    return section;
  }
  const list = el("ul", "tasks-list");
  for (const task of tasks) list.append(buildTask(task, key, t, deps));
  section.append(list);
  return section;
}

function buildDone(done, t, deps) {
  if (done.length === 0) return null;
  const details = el("details", "tasks-done");
  details.append(el("summary", "tasks-done-summary", t("tasks.doneTitle", { count: done.length })));
  const list = el("ul", "tasks-list");
  for (const task of done) {
    const item = el("li", "tasks-item tasks-item-done");
    item.append(el("span", "tasks-title", task.title));
    item.append(
      el("span", "tasks-meta", t("tasks.doneOn", { date: deps.formatDate(task.completedOn) })),
    );
    list.append(item);
  }
  details.append(list);
  return details;
}

/**
 * Draw the task region.
 *
 * :param container: The element to fill.
 * :param view: The demo state view ({today, garden}).
 * :param t: The translate function.
 * :param deps: {page, state, formatDate, plural}: App.page, App.state and the i18n helpers,
 *   passed in by the shell (see the file header for why they are not imported here).
 */
export function renderTasks(container, view, t, deps) {
  last = { container, view, t, deps };
  const groups = groupTasks(view.garden.tasks, view.today);
  const open = BUCKETS.reduce((sum, key) => sum + groups[key].length, 0);

  const summary = el("p", "region-summary", t("tasks.summary", { open }));
  // Focus lands here after a task is completed or moved (its button is gone). It is not the live
  // region: focusing the live region would read the outcome a second time.
  summary.tabIndex = -1;
  summary.dataset.tasksSummary = "";
  // Screen readers hear the outcome of complete / reschedule when this text changes.
  const status = statusElement(container);
  const message = statusText(ui.status, t, deps);
  if (status.textContent !== message) status.textContent = message;

  const wasDoneOpen = container.querySelector(".tasks-done")?.open ?? ui.doneOpen;
  const nodes = [summary];
  for (const key of BUCKETS) nodes.push(buildBucket(key, groups[key], t, deps));
  const done = buildDone(groups.done, t, deps);
  if (done) {
    done.open = wasDoneOpen;
    done.addEventListener("toggle", () => {
      ui.doneOpen = done.open;
    });
    nodes.push(done);
  }
  // The summary is rebuilt on every draw; if it holds focus, the new one takes it over.
  const summaryHadFocus = container.contains(document.activeElement)
    ? document.activeElement?.matches(SUMMARY_FOCUS)
    : false;
  container.replaceChildren(...nodes);
  if (summaryHadFocus && !ui.focus) summary.focus();

  if (ui.focus) {
    container.querySelector(ui.focus)?.focus();
    ui.focus = null;
  }
}

/** Forget remembered state (tests). */
export function resetTasksUi() {
  ui.rescheduleId = null;
  ui.status = null;
  ui.formError = null;
  ui.focus = null;
  ui.draft = null;
  ui.doneOpen = false;
  last = null;
}
