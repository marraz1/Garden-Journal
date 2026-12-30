/**
 * Where focus goes when the assistant window closes (R1.5). The chat button is
 * the answer unless it is not there: it hides while another dialog is open or
 * while objects are marked on the plan. Then try the element that had focus
 * before the window opened, and last the page's main landmark, so focus is
 * never dropped on <body> (a keyboard or screen-reader user would lose their
 * place).
 */
export function restoreFocus(
  candidates: Array<HTMLElement | null | undefined>,
  doc: Document = document,
): HTMLElement | null {
  const main = doc.querySelector<HTMLElement>("main");
  for (const el of [...candidates, main]) {
    // <body> counts as "nothing focused" and always accepts focus, so it is not a target.
    if (!el || !el.isConnected || el === doc.body || el === doc.documentElement) continue;
    // <main> is not focusable by default; -1 allows script focus without a tab stop.
    if (el === main && el.tabIndex < 0 && !el.hasAttribute("tabindex")) {
      el.setAttribute("tabindex", "-1");
    }
    el.focus({ preventScroll: true });
    if (doc.activeElement === el) return el;
  }
  return null;
}

const TABBABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * True when Tab (or Shift+Tab) would leave the window from its last (first)
 * control. The non-modal web window lets it: Radix always loops focus, which
 * would leave no keyboard route to the page behind.
 */
export function tabLeavesWindow(container: HTMLElement, active: Element | null, shift: boolean) {
  const items = [...container.querySelectorAll<HTMLElement>(TABBABLE)];
  if (items.length === 0 || !active) return false;
  return shift ? active === items[0] : active === items[items.length - 1];
}
