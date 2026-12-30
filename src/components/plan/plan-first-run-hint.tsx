"use client";

import { useEffect, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { PLAN_FIRST_RUN_HINT_ATTR } from "@/lib/assistant-hint";

const noopSubscribe = () => () => {};

/**
 * One-time hint on an empty plan (R2.9, `v2-plan-FirstRun`). The shell decides
 * `show`; this only draws it.
 *
 * The preference lives in localStorage, which the server cannot see, so the
 * hint waits for hydration: otherwise returning users would get a flash of it
 * in the server HTML. The polite live region is always mounted so the text is
 * announced when it is inserted. It is a plain card, not a dialog: nothing
 * traps focus and the map stays usable.
 *
 * Placement: centred, just above the bottom edge of the plan box. The controls
 * are on the right, so the hint is lifted clear of them, with its tail pointing
 * down at the "+" in the tab bar below.
 */
export function PlanFirstRunHint({ show, onDismiss }: { show: boolean; onDismiss: () => void }) {
  const t = useTranslations("planShell");
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  const visible = hydrated && show;
  // Escape from anywhere on the page, unless a dialog, menu or popover owns it.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-x-0 bottom-14 flex justify-center px-4 md:bottom-16"
    >
      {visible && (
        <div
          data-testid="plan-first-run-hint"
          {...{ [PLAN_FIRST_RUN_HINT_ATTR]: "" }}
          className="pointer-events-auto relative flex w-full max-w-[19rem] items-start gap-2 rounded-2xl bg-foreground py-3.5 pr-1 pl-4 text-background shadow-lg"
        >
          <div className="flex-1 pt-0.5">
            <p className="font-semibold">{t("firstRunTitle")}</p>
            <p className="text-base opacity-90">{t("firstRunBody")}</p>
          </div>
          <button
            type="button"
            aria-label={t("firstRunDismiss")}
            onClick={onDismiss}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl outline-none hover:bg-background/15 focus-visible:ring-2 focus-visible:ring-background"
          >
            <X className="size-5" aria-hidden />
          </button>
          <span
            aria-hidden
            className="absolute -bottom-2 left-1/2 size-4 -translate-x-1/2 rotate-45 bg-foreground md:hidden"
          />
        </div>
      )}
    </div>
  );
}
