"use client";

import { useEffect, type RefObject } from "react";

/**
 * Focus trap for a full-screen dialog: everything behind it is inert while it
 * is open (a portal root is its own sibling, so the dialog itself stays
 * interactive). Same technique as `BoundaryEditSheet`.
 */
export function useModalInert(dialogRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const me = dialogRef.current;
    if (!me) return;
    const touched: HTMLElement[] = [];
    let node: HTMLElement | null = me;
    while (node && node !== document.body) {
      for (const sib of Array.from(node.parentElement?.children ?? [])) {
        if (sib !== node && sib instanceof HTMLElement && !sib.inert) {
          sib.inert = true;
          touched.push(sib);
        }
      }
      node = node.parentElement;
    }
    return () => touched.forEach((el) => (el.inert = false));
  }, [dialogRef]);
}
