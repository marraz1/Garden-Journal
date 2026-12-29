// Garden region: the beds and plants. AW-30 (#72) replaces this body with bed cards and plant
// chips; the shell only relies on the signature render(container, view, t).

/**
 * Draw the garden region.
 *
 * :param container: The element to fill.
 * :param view: The demo state view ({today, garden}).
 * :param t: The translate function.
 */
export function renderGarden(container, view, t) {
  const plants = view.garden.plants.reduce((sum, p) => sum + p.quantity, 0);
  const summary = document.createElement("p");
  summary.className = "region-summary";
  summary.textContent = t("garden.summary", { plants, beds: view.garden.beds.length });
  container.replaceChildren(summary);
}
