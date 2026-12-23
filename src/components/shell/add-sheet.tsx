"use client";

import { useState, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { CalendarCheck, Camera, ChevronDown, ChevronLeft, Sprout, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ObjectKind } from "@/db/schema";
import { useRouter } from "@/i18n/navigation";
import {
  ADD_ENTRY_HREF,
  ADD_LEGACY_BED_HREF,
  ADD_TASK_HREF,
  addSheetTypes,
  type AddSheetMode,
} from "@/lib/add-sheet";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import { pendingAddHref } from "@/lib/plan/pending-add";
import { cn } from "@/lib/utils";

interface AddSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `hidden` renders nothing; the caller normally does not mount the sheet then. */
  mode: AddSheetMode;
  /** The "+" button that opened the sheet; focus goes back to it on close. */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

const rowClass =
  "flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-base font-medium transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";
const iconBoxClass =
  "flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary";

/**
 * The shell's "+" sheet (R4.1, R4.6). Which actions it offers comes from
 * `resolveAddSheetMode`; object types come from the catalog.
 *
 * Placement: a floating glass card above the tab bar. On the V2 plan it also
 * clears a bottom strip of the plan box, and the backdrop stops above that
 * strip, so the strip is never covered or dimmed while the sheet is open.
 */
export function AddSheet({ open, onOpenChange, mode, returnFocusRef }: AddSheetProps) {
  const t = useTranslations("addSheet");
  const router = useRouter();
  // "types" is the second step of the `add` mode; `mark` starts on it.
  const [step, setStep] = useState<"root" | "types">("root");
  const [showMore, setShowMore] = useState(false);

  if (mode === "hidden") return null;

  const onPlan = mode === "mark";
  const typesVisible = onPlan || step === "types";

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setStep("root");
      setShowMore(false);
    }
    onOpenChange(next);
  };

  const go = (href: string) => {
    handleOpenChange(false);
    router.push(href);
  };

  const heading = onPlan ? t("markTitle") : typesVisible ? t("typesTitle") : t("addTitle");
  const hint = onPlan ? t("markHint") : typesVisible ? t("typesHint") : null;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          data-testid="add-sheet-overlay"
          className={cn(
            "fixed inset-x-0 top-0 z-50 bg-black/20 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
            // Stops above the tab bar (5rem) + the bottom strip of the plan box.
            onPlan ? "bottom-[calc(7.75rem+env(safe-area-inset-bottom))] md:bottom-14" : "bottom-0",
          )}
        />
        <Dialog.Content
          data-testid="add-sheet"
          aria-describedby={hint ? "add-sheet-hint" : undefined}
          onCloseAutoFocus={(event) => {
            const opener = returnFocusRef?.current;
            if (opener?.isConnected) {
              event.preventDefault();
              opener.focus();
            }
          }}
          className={cn(
            "fixed z-50 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-3xl border border-border/70 glass p-4 shadow-lg outline-none",
            "inset-x-3 data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-6 data-closed:animate-out data-closed:fade-out-0",
            onPlan
              ? "bottom-[calc(7.75rem+env(safe-area-inset-bottom))] md:bottom-14"
              : "bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6",
            "md:inset-x-auto md:right-6 md:w-96",
          )}
        >
          <div className="flex items-center gap-1">
            {!onPlan && typesVisible && (
              <button
                type="button"
                onClick={() => setStep("root")}
                aria-label={t("back")}
                className="flex size-11 items-center justify-center rounded-xl hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <ChevronLeft className="size-5" aria-hidden />
              </button>
            )}
            <Dialog.Title className="flex-1 px-1 text-lg font-semibold">{heading}</Dialog.Title>
            <Dialog.Close
              aria-label={t("close")}
              className="flex size-11 items-center justify-center rounded-xl hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>

          {hint && (
            <Dialog.Description
              id="add-sheet-hint"
              className="-mt-2 px-1 text-base text-muted-foreground"
            >
              {hint}
            </Dialog.Description>
          )}

          {typesVisible && (
            <TypeGrid
              showMore={showMore}
              onToggleMore={() => setShowMore((v) => !v)}
              onPick={(kind) => go(pendingAddHref(kind))}
            />
          )}

          {(onPlan || !typesVisible) && (
            <div className="grid gap-1" data-testid="add-sheet-actions">
              <ActionRow
                icon={CalendarCheck}
                label={t("newTask")}
                onClick={() => go(ADD_TASK_HREF)}
              />
              <ActionRow icon={Camera} label={t("newEntry")} onClick={() => go(ADD_ENTRY_HREF)} />
              {mode === "add" && (
                <ActionRow icon={Sprout} label={t("newObject")} onClick={() => setStep("types")} />
              )}
              {mode === "legacy" && (
                <ActionRow
                  icon={Sprout}
                  label={t("newBed")}
                  onClick={() => go(ADD_LEGACY_BED_HREF)}
                />
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ActionRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Sprout;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={rowClass}>
      <span className={iconBoxClass}>
        <Icon className="size-5" aria-hidden />
      </span>
      {label}
    </button>
  );
}

function TypeGrid({
  showMore,
  onToggleMore,
  onPick,
}: {
  showMore: boolean;
  onToggleMore: () => void;
  onPick: (kind: ObjectKind) => void;
}) {
  const t = useTranslations("addSheet");
  const tk = useTranslations("objectKinds");
  const { primary, more } = addSheetTypes();

  const chip = (kind: ObjectKind) => {
    const { icon: Icon, colorVar } = OBJECT_CATALOG[kind];
    return (
      <li key={kind}>
        <button
          type="button"
          data-kind={kind}
          onClick={() => onPick(kind)}
          className="flex min-h-11 w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-base font-medium transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span
            className="flex size-11 items-center justify-center rounded-xl bg-muted"
            style={{ color: colorVar }}
          >
            <Icon className="size-6" aria-hidden />
          </span>
          <span className="text-center leading-tight">{tk(kind)}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="grid gap-2">
      <ul
        aria-label={t("typeList")}
        className="grid grid-cols-3 gap-1"
        data-testid="add-sheet-types"
      >
        {primary.map(chip)}
      </ul>

      {more.length > 0 && (
        <>
          <button
            type="button"
            onClick={onToggleMore}
            aria-expanded={showMore}
            aria-controls="add-sheet-more"
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-base font-medium hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="flex flex-col">
              <span>{showMore ? t("lessTypes") : t("moreTypes")}</span>
              {!showMore && (
                <span className="text-base font-normal text-muted-foreground">
                  {more.map((k) => tk(k)).join(", ")}
                </span>
              )}
            </span>
            <ChevronDown
              className={cn("size-5 shrink-0 transition-transform", showMore && "rotate-180")}
              aria-hidden
            />
          </button>
          <ul
            id="add-sheet-more"
            hidden={!showMore}
            className="grid grid-cols-3 gap-1"
            data-testid="add-sheet-more"
          >
            {more.map(chip)}
          </ul>
        </>
      )}
    </div>
  );
}
