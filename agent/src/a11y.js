// Small DOM helpers for the accessibility behaviour of the shell (AW-36), kept apart from ui.js
// so that agent/tests/a11y.test.mjs can run them in a DOM without booting the page.
// They hold no state and import nothing, so bundling a copy into ui.js is safe.

/** Regions that are rebuilt from scratch on every redraw; focus inside them must be carried over. */
const REBUILT = "#garden-region, #tasks-region";

/**
 * Set an element's text only when it differs. Writing the same text still replaces the text node,
 * and some screen readers announce a live region again for that, so a redraw (every garden change
 * ends in one) must not touch the status lines.
 *
 * :param el: Any element, or a stand-in with a `textContent`.
 * :param text: The new text.
 */
export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/**
 * A selector for the control that has focus inside a region that is rebuilt on every redraw, so
 * focus can go back to its replacement (the agent changes the garden while a keyboard user is on
 * a task button, a plant chip or the reschedule date field).
 *
 * :param doc: The document.
 * :return: A selector, or null when focus is elsewhere or on something without a stable id.
 */
export function focusKey(doc = document) {
  const active = doc.activeElement;
  if (!active || !active.closest?.(REBUILT)) return null;
  const { plantId, taskComplete, taskReschedule, taskDate } = active.dataset;
  const esc = (value) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  if (plantId && active.classList.contains("garden-chip")) {
    return `.garden-chip[data-plant-id="${esc(plantId)}"]`;
  }
  if (taskComplete) return `[data-task-complete="${esc(taskComplete)}"]`;
  if (taskReschedule) return `[data-task-reschedule="${esc(taskReschedule)}"]`;
  if (taskDate) return `[data-task-date="${esc(taskDate)}"]`;
  return null;
}

/**
 * Put focus back after a redraw, if the redraw dropped it.
 *
 * :param doc: The document.
 * :param key: What focusKey() returned before the redraw.
 * :return: True when something was focused.
 */
export function restoreFocus(doc, key) {
  if (!key) return false;
  if (doc.activeElement && doc.activeElement !== doc.body) return false;
  // A task that left the list (done, or completed by the agent) has no replacement: the task
  // summary is the nearest stable place.
  const target =
    doc.querySelector(key) ??
    (key.includes("data-task-") ? doc.querySelector("[data-tasks-summary]") : null);
  target?.focus();
  return Boolean(target);
}

/**
 * Draw a panel that starts hidden and has a live region inside. A live region that is revealed
 * with its text already in place is not announced, so while the panel is hidden the text goes to a
 * stand-in and the real region gets it a moment after the panel is shown.
 *
 * :param panel: The panel element (its `hidden` is set here).
 * :param status: The live region inside the panel.
 * :param draw: Draws the panel; gets the element to write the status into; returns true when the
 *   panel has something to show.
 * :param delay: Milliseconds between showing the panel and writing the status.
 * :return: What draw returned.
 */
export function drawRevealing(panel, status, draw, delay = 100) {
  const standIn = { textContent: "" };
  const wasHidden = panel.hidden;
  const hasContent = draw(wasHidden ? standIn : status);
  panel.hidden = !hasContent;
  if (wasHidden && hasContent) setTimeout(() => setText(status, standIn.textContent), delay);
  return hasContent;
}
