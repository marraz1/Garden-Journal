/**
 * Layout rules for the assistant window (AI-03, R1.3 to R1.5). Pure so the
 * breakpoint and keyboard maths are unit-testable without a browser.
 */

/** Tailwind's `md` breakpoint: 768px and up is "web", below is "phone". */
export const ASSISTANT_DESKTOP_QUERY = "(min-width: 768px)";

export type AssistantWindowMode = "sheet" | "floating" | "docked";

/**
 * Phone: a modal sheet over the whole page (focus trapped, page behind
 * unusable). Web: a non-modal window that leaves the page usable, floating or
 * docked at the side (AI-22). Docking never applies below 768px.
 */
export function assistantWindowMode(isDesktop: boolean, docked = false): AssistantWindowMode {
  if (!isDesktop) return "sheet";
  return docked ? "docked" : "floating";
}

export interface ViewportLike {
  height: number;
  offsetTop: number;
}

export interface WindowBox {
  top: number;
  height: number;
}

/** Strip of page left visible above the sheet when the keyboard is closed. */
const SHEET_TOP_GAP = 24;
/** Below this visible height the on-screen keyboard is almost certainly open. */
const KEYBOARD_HEIGHT_THRESHOLD = 560;

/**
 * Where the phone sheet sits inside the *visual* viewport. When the keyboard
 * opens, iOS keeps the layout viewport and Android shrinks only the visual
 * one, so `100dvh` alone leaves the message box under the keyboard. Anchoring
 * the sheet's bottom to the visual viewport's bottom keeps the box visible.
 * With the keyboard open the top gap is dropped to leave room for the list.
 */
export function sheetBox(vv: ViewportLike): WindowBox {
  const gap = vv.height > KEYBOARD_HEIGHT_THRESHOLD ? SHEET_TOP_GAP : 0;
  return { top: Math.round(vv.offsetTop + gap), height: Math.max(0, Math.round(vv.height - gap)) };
}
