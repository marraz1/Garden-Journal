"use client";

import { useEffect } from "react";

/**
 * The full-screen plan owns every drag and pinch, so the document behind it must
 * not scroll or rubber-band. Restores the previous values on unmount.
 */
export function usePageScrollLock() {
  useEffect(() => {
    const el = document.documentElement;
    const prev = { overflow: el.style.overflow, overscroll: el.style.overscrollBehavior };
    el.style.overflow = "hidden";
    el.style.overscrollBehavior = "none";
    return () => {
      el.style.overflow = prev.overflow;
      el.style.overscrollBehavior = prev.overscroll;
    };
  }, []);
}
