/**
 * Docking rules for the assistant window on the web (AI-22, R1.4). Pure so the
 * threshold and the stored choice are unit-testable without a browser.
 */

/** Width of the docked side panel. */
export const ASSISTANT_DOCK_WIDTH = 420;

/**
 * Docking is offered from this viewport width up (Tailwind `xl`). The page
 * keeps the 240px side navigation and gives the panel 420px; at 1280px that
 * leaves about 620px for the content, enough for the plan editor and its
 * toolbars. Below it (and always below 768px) only the floating window exists.
 */
export const ASSISTANT_DOCK_MIN_WIDTH = 1280;
export const ASSISTANT_DOCK_QUERY = `(min-width: ${ASSISTANT_DOCK_MIN_WIDTH}px)`;

/** Own key, versioned like the other `gj-` browser keys. Holds "docked" or "floating". */
export const ASSISTANT_DOCK_STORAGE_KEY = "gj-ai-dock-v1";

/** CSS custom property on <html> carrying the space the open panel takes. */
export const ASSISTANT_DOCK_CSS_VAR = "--assistant-dock";

export type AssistantDockPreference = "docked" | "floating";

export function parseDockPreference(raw: string | null | undefined): AssistantDockPreference {
  return raw === "docked" ? "docked" : "floating";
}

/**
 * The view that is shown. A stored "docked" choice that the viewport cannot
 * honour falls back to floating without losing the choice: it applies again
 * as soon as the window is wide enough.
 */
export function effectiveDocked(preference: AssistantDockPreference, wideEnough: boolean): boolean {
  return preference === "docked" && wideEnough;
}
