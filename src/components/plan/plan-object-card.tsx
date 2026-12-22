"use client";

import { forwardRef, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Eye, Move, Pencil, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { FAMILY_COLOR_VAR } from "@/lib/plant-families";
import type { ObjectFacts } from "@/lib/plan/object-facts";
import { SWIPE_UP_PX, describeDimensions, editCapabilities } from "@/lib/plan/object-gestures";
import type { PlanObject } from "@/lib/plan/object-layer";

export interface PlanObjectCardProps {
  object: PlanObject;
  facts: ObjectFacts;
  canEdit: boolean;
  onClose: () => void;
  /** "Move": hands focus to the move handle so keyboard and touch users can start. */
  onMove: () => void;
}

/**
 * Peek card of the selected object (V2-20, R2.6). One component, two layouts:
 * a half-sheet above the map's bottom strip on phones, a side panel on md+.
 *
 * Placement: it sits in the map box, ABOVE the 2.5rem strip where Google draws
 * its logo and copyright, and below the shell's z-30 control layer (view
 * switch, background menu), so neither is covered. It is a non-modal dialog:
 * the map stays usable behind it, Escape closes it, and focus moves to it on
 * open. Swiping up on its header opens the full object page.
 */
export const PlanObjectCard = forwardRef<HTMLElement, PlanObjectCardProps>(function PlanObjectCard(
  { object, facts, canEdit, onClose, onMove },
  ref,
) {
  const t = useTranslations("planPeek");
  const kinds = useTranslations("objectKinds");
  const router = useRouter();
  const swipe = useRef<{ y: number } | null>(null);

  const def = OBJECT_CATALOG[object.kind];
  const Icon = def.icon;
  const colour =
    object.kind === "bed" && object.family ? FAMILY_COLOR_VAR[object.family] : def.colorVar;
  const title = object.name ?? facts.catalogName ?? kinds(object.kind);
  const dims = describeDimensions(object.geometry);
  const caps = editCapabilities(object.geometry);
  const isLawn = object.kind === "lawn";
  const titleId = `peek-title-${object.id}`;

  const dimText = dims
    ? dims.type === "diameter"
      ? t("diameter", { m: dims.m })
      : dims.type === "size"
        ? t("size", { w: dims.w, h: dims.h })
        : dims.type === "area"
          ? t("area", { m2: dims.m2 })
          : t("length", { m: dims.m })
    : null;

  const rows: { label: string; value: string }[] = [
    ...(facts.catalogName && object.name
      ? [{ label: t("species"), value: facts.catalogName }]
      : []),
    ...(dimText ? [{ label: t("dimensions"), value: dimText }] : []),
    { label: t("openTasks"), value: String(facts.openTasks) },
    { label: t("entries"), value: String(facts.entries) },
    {
      label: t("harvest"),
      value: facts.harvest
        ? t("harvestValue", { kg: facts.harvest.kg, year: facts.harvest.year })
        : t("noHarvest"),
    },
  ];

  const onSwipeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    swipe.current = { y: e.clientY };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* capture is a nicety: the swipe still works without it */
    }
  };
  const onSwipeUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (s && s.y - e.clientY >= SWIPE_UP_PX) router.push(`/objects/${object.id}`);
  };

  return (
    <section
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-testid="plan-object-card"
      className="pointer-events-auto absolute inset-x-2 bottom-10 z-[5] flex max-h-[48%] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl border border-border/70 glass p-4 shadow-lg outline-none md:inset-x-auto md:top-[7.5rem] md:right-16 md:bottom-10 md:max-h-none md:w-80"
    >
      <div
        data-testid="plan-object-card-header"
        className="-mt-1 flex touch-none items-start gap-3"
        onPointerDown={onSwipeDown}
        onPointerUp={onSwipeUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-white dark:text-neutral-900"
          style={{ backgroundColor: colour }}
        >
          <Icon className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-lg leading-tight font-semibold">
            {title}
          </h2>
          <p className="text-base text-muted-foreground">{kinds(object.kind)}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label={t("close")}
          onClick={onClose}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <X aria-hidden className="size-5" />
        </Button>
      </div>
      <p className="sr-only md:hidden">{t("swipeHint")}</p>

      {!canEdit && (
        <p className="inline-flex w-fit items-center gap-2 rounded-full bg-muted px-3 py-1.5 text-base font-medium text-muted-foreground">
          <Eye aria-hidden className="size-4" />
          {t("viewerTag")}
        </p>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-base">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="text-right font-medium">{r.value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        <Button asChild size="touch" className="flex-1">
          <Link href={`/objects/${object.id}`}>{t("open")}</Link>
        </Button>
        {canEdit && !isLawn && (
          <Button asChild size="touch" variant="outline" className="flex-1">
            <Link href={`/objects/${object.id}/edit`}>
              <Pencil aria-hidden className="size-4" />
              {t("edit")}
            </Link>
          </Button>
        )}
        {canEdit && caps.move && (
          <Button type="button" size="touch" variant="outline" className="flex-1" onClick={onMove}>
            <Move aria-hidden className="size-4" />
            {t("move")}
          </Button>
        )}
      </div>
    </section>
  );
});
