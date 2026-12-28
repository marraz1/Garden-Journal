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

/**
 * One of three actions in a row. Phones: auto-width, tight padding, no icon, so Open / Edit /
 * Move all fit side by side at 320px in Lithuanian (44px high, 16px text, a little slack).
 * Everything here is scoped below md: md+ keeps the plain flex-1 buttons with icons, which
 * wrap to a second row when a label does not fit the 320px panel.
 */
const ACTION = "flex-1 max-md:min-w-0 max-md:flex-auto max-md:gap-0 max-md:px-1";
const ACTION_ICON = "size-4 max-md:hidden";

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
 * Placement: it sits in the plan box, ABOVE a 2.5rem bottom strip, and below
 * the shell's z-30 control layer (view
 * switch, background menu), so neither is covered. It is a non-modal dialog:
 * the map stays usable behind it, Escape closes it, and focus moves to it on
 * open. Swiping up on its header opens the full object page.
 *
 * Phones are tight (320px wide: Open and Edit share a row, Move wraps to a second), so
 * the card uses tighter padding and gaps below `md` to fit the half-sheet without an
 * internal scroll. Targets stay 44px and text 16px; only the spacing between them shrinks.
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
      className="pointer-events-auto absolute inset-x-2 bottom-10 z-[5] flex max-h-[40%] flex-col gap-2 overflow-hidden rounded-2xl border border-border/70 glass p-3 shadow-lg outline-none md:inset-x-auto md:top-[7.5rem] md:right-16 md:bottom-10 md:max-h-none md:w-80 md:gap-3 md:overflow-y-auto md:overscroll-contain md:p-4 max-md:landscape-short:inset-x-auto max-md:landscape-short:top-[7.5rem] max-md:landscape-short:right-2 max-md:landscape-short:bottom-10 max-md:landscape-short:max-h-none max-md:landscape-short:w-[min(22rem,50%)] max-md:landscape-short:overflow-y-auto max-md:landscape-short:overscroll-contain max-md:landscape-short:pb-0"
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

      {/* Only the details scroll (phones); the action row below stays pinned and visible. */}
      <div
        data-testid="plan-object-card-body"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain md:flex-none md:gap-3 md:overflow-visible max-md:landscape-short:flex-none max-md:landscape-short:overflow-visible"
      >
        {!canEdit && (
          <p className="inline-flex w-fit items-center gap-2 rounded-full bg-muted px-3 py-1.5 text-base font-medium text-muted-foreground">
            <Eye aria-hidden className="size-4" />
            {t("viewerTag")}
          </p>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-base md:gap-y-1.5">
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-muted-foreground">{r.label}</dt>
              <dd className="text-right font-medium">{r.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div
        data-testid="plan-object-card-actions"
        className="flex shrink-0 gap-1 md:flex-wrap md:gap-2 max-md:landscape-short:bottom-0 max-md:landscape-short:bg-card max-md:landscape-short:pt-1 max-md:landscape-short:pb-3 max-md:landscape-short:[@media(min-height:22.5rem)]:sticky"
      >
        <Button asChild size="touch" className={ACTION}>
          <Link href={`/objects/${object.id}`}>{t("open")}</Link>
        </Button>
        {canEdit && !isLawn && (
          <Button asChild size="touch" variant="outline" className={ACTION}>
            <Link href={`/objects/${object.id}/edit`}>
              <Pencil aria-hidden className={ACTION_ICON} />
              {t("edit")}
            </Link>
          </Button>
        )}
        {canEdit && caps.move && (
          <Button type="button" size="touch" variant="outline" className={ACTION} onClick={onMove}>
            <Move aria-hidden className={ACTION_ICON} />
            {t("move")}
          </Button>
        )}
      </div>
    </section>
  );
});
