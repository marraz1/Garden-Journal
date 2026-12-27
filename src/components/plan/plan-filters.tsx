"use client";

import { useTranslations } from "next-intl";
import type { ObjectKind } from "@/db/schema";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { chipKinds, type KindCounts } from "@/lib/plan/filters";
import { cn } from "@/lib/utils";

/**
 * One toggle chip per type present in the garden, with its count (R3.1).
 * Chips are independent (multi-select) and all on by default. Floating layer,
 * so glass is allowed; the row scrolls sideways when the types do not fit.
 */
export function PlanFilters({
  counts,
  hidden,
  onToggle,
  className,
}: {
  counts: KindCounts;
  hidden: readonly ObjectKind[];
  onToggle: (kind: ObjectKind) => void;
  className?: string;
}) {
  const t = useTranslations("planShell");
  const tGroups = useTranslations("planList.groups");
  const kinds = chipKinds(counts);
  if (kinds.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t("filters")}
      className={cn(
        "pointer-events-auto flex [scrollbar-width:none] gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {kinds.map((kind) => {
        const on = !hidden.includes(kind);
        const colour = OBJECT_CATALOG[kind].colorVar;
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(kind)}
            style={on ? { borderColor: colour } : undefined}
            className={cn(
              "flex tap-target shrink-0 items-center gap-1.5 rounded-full border px-3 text-base font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              on
                ? "border-2 bg-card text-foreground"
                : "border-border/70 glass text-muted-foreground",
            )}
          >
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ background: on ? colour : "var(--border)" }}
            />
            <span>{tGroups(kind)}</span>
            <span className="text-base tabular-nums">{counts[kind]}</span>
          </button>
        );
      })}
    </div>
  );
}
