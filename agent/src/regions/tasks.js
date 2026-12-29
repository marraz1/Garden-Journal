// Tasks region: overdue / today / this week / later. AW-31 (#73) replaces this body with the
// grouped list; the shell only relies on the signature render(container, view, t).

/**
 * Draw the task region.
 *
 * :param container: The element to fill.
 * :param view: The demo state view ({today, garden}).
 * :param t: The translate function.
 */
export function renderTasks(container, view, t) {
  const open = view.garden.tasks.filter((task) => task.status === "open").length;
  const summary = document.createElement("p");
  summary.className = "region-summary";
  summary.textContent = t("tasks.summary", { open });
  container.replaceChildren(summary);
}
