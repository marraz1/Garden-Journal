/**
 * Whether the floating assistant button is shown (AI-02, R1.1 + R1.2).
 * Pure so the rules are unit-testable; the shell feeds it the live facts.
 */
export interface AssistantButtonInput {
  /** The user has an active garden (the button is pointless without one). */
  hasActiveGarden: boolean;
  /** Another sheet or dialog is open (see `hasOpenDialog`). */
  dialogOpen: boolean;
  /** Objects are being marked or drawn on the plan. */
  planEditing: boolean;
}

export function isAssistantButtonVisible(input: AssistantButtonInput): boolean {
  return input.hasActiveGarden && !input.dialogOpen && !input.planEditing;
}

/** Marks the assistant's own window (AI-03) so it never counts as "another dialog". */
export const ASSISTANT_WINDOW_ATTR = "data-assistant-window";

const OPEN_DIALOG_SELECTOR = [
  '[role="dialog"]:not([data-state="closed"])',
  '[role="alertdialog"]:not([data-state="closed"])',
]
  .map((s) => `${s}:not([${ASSISTANT_WINDOW_ATTR}])`)
  .join(", ");

/**
 * True while any modal or sheet is mounted and not closing. Radix (shadcn Dialog,
 * Sheet) and the app's hand-rolled dialogs all use role="dialog"; Radix keeps a
 * closing one mounted with data-state="closed" until its exit animation ends.
 */
export function hasOpenDialog(root: ParentNode): boolean {
  return root.querySelector(OPEN_DIALOG_SELECTOR) !== null;
}
