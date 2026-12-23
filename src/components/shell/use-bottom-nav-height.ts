"use client";

import { useEffect, type RefObject } from "react";

/** CSS variable read by the wizard steps (see `wizard-layout.ts`). */
export const BOTTOM_NAV_VAR = "--bottom-nav-h";

/**
 * Publishes the tab bar's real height (including the safe-area inset) as a CSS
 * variable on the root element, so full-height screens end exactly above it.
 * 0 when the bar is hidden (desktop).
 */
export function useBottomNavHeight(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(BOTTOM_NAV_VAR, `${el.offsetHeight}px`);
    publish();
    if (typeof ResizeObserver === "undefined")
      return () => root.style.removeProperty(BOTTOM_NAV_VAR);
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty(BOTTOM_NAV_VAR);
    };
  }, [ref]);
}
