"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ShieldQuestion } from "lucide-react";
import {
  previewField,
  type ConfirmField,
  type ConfirmItem,
  type ConfirmValue,
  type PendingConfirmation,
} from "@/lib/assistant/confirmation";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { cn } from "@/lib/utils";

const BUTTON =
  "inline-flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-[14px] px-4 text-base font-medium transition-colors motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

type T = ReturnType<typeof useTranslations<"assistant">>;

function Value({ value, fieldKey }: { value: ConfirmValue; fieldKey: string }) {
  const t = useTranslations("assistant");
  const format = useFormatter();
  if (value.kind === "date") {
    // A date-only value: read it as UTC so the device's zone cannot move the day.
    return (
      <>
        {format.dateTime(new Date(`${value.text}T00:00:00Z`), {
          dateStyle: "medium",
          timeZone: "UTC",
        })}
      </>
    );
  }
  if (value.kind === "unknown") return <>{t("confirm.notFound", { id: value.text })}</>;
  // Enum values the model sends as codes (a plant's status) are shown in the app language.
  const key = `confirm.value.${fieldKey}.${value.text}`;
  if (value.kind === "text" && t.has(key as never)) return <>{t(key as never)}</>;
  return <>{value.text}</>;
}

/** One field: the first values and a "+N more" line, or everything once expanded. */
function FieldRows({ field, expanded }: { field: ConfirmField; expanded: boolean }) {
  const t = useTranslations("assistant");
  const preview = previewField(field);
  const values = expanded ? field.values : preview.values;
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-base text-muted-foreground">{fieldLabel(t, field.key)}</dt>
      {values.map((value, j) => (
        <dd
          key={j}
          data-kind={value.kind}
          className={cn(
            "min-w-0 [overflow-wrap:anywhere]",
            value.kind === "unknown" && "text-destructive-text",
          )}
        >
          <Value value={value} fieldKey={field.key} />
        </dd>
      ))}
      {!expanded && preview.more > 0 && (
        <dd className="text-base font-medium">{t("confirm.more", { count: preview.more })}</dd>
      )}
    </div>
  );
}

function fieldLabel(t: T, key: string): string {
  return t.has(`confirm.field.${key}`) ? t(`confirm.field.${key}` as never) : key;
}

function toolTitle(t: T, item: ConfirmItem): string {
  return item.tool !== "" && t.has(`confirm.tools.${item.tool}`)
    ? t(`confirm.tools.${item.tool}` as never)
    : t("confirm.generic");
}

/**
 * The confirmation card (AI-14, R4.2). Everything on it comes from `pending`, which the app built
 * from the call's structured arguments and the garden's names; nothing here reads the model's
 * words. Arguments render as React text, so a title that contains markup stays plain text.
 *
 * Buttons only: there is no text field here and the chat box cannot answer it.
 * Focus: on appearing, the card itself takes focus (when focus was in the window or nowhere), so a
 * screen reader reads the heading and details first and a stray key press cannot confirm.
 * It is a labelled group, not a modal: the rest of the window stays reachable.
 */
export function ConfirmationCard({
  pending,
  onAnswer,
}: {
  pending: PendingConfirmation;
  onAnswer: (id: string, accepted: boolean) => void;
}) {
  const t = useTranslations("assistant");
  const headingId = useId();
  const hintId = useId();
  const moreId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const active = document.activeElement;
    const inWindow = active?.closest?.(`[${ASSISTANT_WINDOW_ATTR}]`) != null;
    if (!active || active === document.body || inWindow) card.focus();
  }, [pending.id]);

  const [expanded, setExpanded] = useState(false);
  const blocked = !pending.reviewable || (pending.needsExpand && !expanded);
  const total = pending.items.reduce((n, i) => n + Math.max(1, i.count), 0);

  return (
    <div
      ref={ref}
      role="group"
      tabIndex={-1}
      aria-labelledby={headingId}
      aria-describedby={hintId}
      data-testid="assistant-confirmation"
      className="flex min-w-0 flex-col gap-3 self-stretch rounded-[6px_18px_18px_18px] border-2 border-primary bg-card px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start gap-2">
        <ShieldQuestion className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <h3 id={headingId} className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
          {t("confirm.titleMany", { count: total })}
        </h3>
      </div>

      {pending.items.map((item, i) => (
        <section key={i} aria-label={toolTitle(t, item)} className="flex min-w-0 flex-col gap-1.5">
          <p className="text-base font-medium [overflow-wrap:anywhere]">{toolTitle(t, item)}</p>
          <dl
            aria-label={t("confirm.detailsLabel")}
            className="flex flex-col gap-1.5 rounded-xl bg-muted px-3 py-2 text-base"
          >
            {item.fields.map((field) => (
              <FieldRows key={field.key} field={field} expanded={expanded} />
            ))}
          </dl>
        </section>
      ))}

      {pending.forced && (
        <p className="text-base text-muted-foreground">
          {t(pending.forced === "repeat" ? "confirm.repeatNote" : "confirm.forcedNote")}
        </p>
      )}
      {!pending.reviewable ? (
        <p role="alert" className="text-base font-medium text-destructive">
          {t("confirm.tooLarge")}
        </p>
      ) : (
        pending.needsExpand && (
          <>
            <p id={moreId} className="text-base font-medium">
              {t("confirm.hidden")}
            </p>
            <button
              type="button"
              data-testid="assistant-confirm-expand"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={cn(BUTTON, "flex-none border border-border bg-background hover:bg-muted")}
            >
              {expanded ? t("confirm.showLess") : t("confirm.showAll")}
            </button>
          </>
        )
      )}
      <p id={hintId} className="text-base text-muted-foreground">
        {t("confirm.hint")}
      </p>

      <div className="flex gap-2">
        <button
          type="button"
          data-testid="assistant-confirm"
          disabled={blocked}
          aria-describedby={blocked && pending.reviewable ? moreId : undefined}
          onClick={() => onAnswer(pending.id, true)}
          className={cn(
            BUTTON,
            "bg-primary text-primary-foreground hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          {t("confirm.confirm")}
        </button>
        <button
          type="button"
          data-testid="assistant-decline"
          onClick={() => onAnswer(pending.id, false)}
          className={cn(BUTTON, "border border-border bg-background hover:bg-muted")}
        >
          {t("confirm.decline")}
        </button>
      </div>
    </div>
  );
}
