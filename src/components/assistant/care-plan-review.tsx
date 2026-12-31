"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, ListChecks } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import Link from "next/link";
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";
import { formatCareDate } from "@/lib/care/format";
import {
  emptyReason,
  taskListPath,
  type PlanReview,
  type SavedPlan,
} from "@/lib/assistant/care-review";
import { rememberNewTasks } from "@/lib/new-task-highlight";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { cn } from "@/lib/utils";

const BUTTON =
  "inline-flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-[14px] px-4 text-base font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

/** Only https addresses become links; the sources come from our own rule files, but a link is never trusted blindly. */
function safeHref(url: string): string | null {
  return /^https:\/\/[^\s]+$/.test(url) ? url : null;
}

function EmptyPlan({ plan }: { plan: CarePlanSuggestion }) {
  const t = useTranslations("assistant.plan");
  const reason = emptyReason(plan);
  if (!reason) return null;
  return (
    <p data-testid="plan-empty" data-reason={reason} className="text-base">
      {reason === "noPlants" ? t("emptyNoPlants") : t("emptyNothing")}
    </p>
  );
}

/**
 * One proposed task: what to do, when, for which plant, and where the rule comes from. A spraying
 * task also shows the label notice that the server attached (never a product or a dose).
 */
function PlanRow({
  task,
  checked,
  onChange,
}: {
  task: SuggestedTask;
  /** `null`: no checkbox (a viewer, or a plan only being shown). */
  checked: boolean | null;
  onChange?: (on: boolean) => void;
}) {
  const t = useTranslations("assistant.plan");
  const locale = useLocale();
  const href = safeHref(task.source.url);
  const body = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-base font-medium [overflow-wrap:anywhere]">{task.title}</span>
      <span className="text-base [overflow-wrap:anywhere] text-muted-foreground">
        <time dateTime={task.dueDate}>{formatCareDate(task.dueDate, locale)}</time>
        {" · "}
        {task.plantLabel}
      </span>
    </span>
  );
  return (
    <li
      data-testid="plan-row"
      data-proposal={task.proposalId}
      className="flex flex-col px-3.5 py-1"
    >
      {checked === null ? (
        <div className="flex min-h-11 items-start gap-3 py-2">{body}</div>
      ) : (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
          <Checkbox
            className="mt-1"
            checked={checked}
            onCheckedChange={(v) => onChange?.(v === true)}
            aria-label={t("selectTask", { title: task.title })}
          />
          {body}
        </label>
      )}
      {task.notice && (
        <p
          data-testid="plan-notice"
          className="mb-1 rounded-lg bg-harvest/10 p-2 text-base [overflow-wrap:anywhere] text-foreground"
        >
          {task.notice}
        </p>
      )}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-1 flex min-h-11 items-center gap-1.5 text-base text-primary underline-offset-4 hover:underline"
        >
          <ExternalLink className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t("source", { title: task.source.title })}
          </span>
          <span className="sr-only">{t("sourceOpen")}</span>
        </a>
      ) : (
        <p className="mb-1 text-base [overflow-wrap:anywhere] text-muted-foreground">
          {t("source", { title: task.source.title })}
        </p>
      )}
    </li>
  );
}

/** The plan as a read-only list: for a viewer, and for a plan that is empty. No checkboxes, no button. */
export function PlanList({ plan }: { plan: CarePlanSuggestion }) {
  const t = useTranslations("assistant.plan");
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid="plan-view"
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card py-3"
    >
      <h3 id={headingId} className="px-3.5 text-base font-semibold">
        {plan.tasks.length > 0 ? t("proposed", { count: plan.tasks.length }) : t("title")}
      </h3>
      {plan.tasks.length === 0 ? (
        <div className="px-3.5">
          <EmptyPlan plan={plan} />
        </div>
      ) : (
        <>
          <ul
            aria-label={t("listLabel")}
            className="flex max-h-[45dvh] min-w-0 flex-col divide-y divide-border overflow-y-auto"
          >
            {plan.tasks.map((task) => (
              <PlanRow key={task.proposalId} task={task} checked={null} />
            ))}
          </ul>
          <p className="px-3.5 text-base text-muted-foreground">{t("viewerNote")}</p>
        </>
      )}
    </section>
  );
}

/**
 * The review card (AI-20): the proposed plan with a tick on every row, and the button that saves the
 * ticked ones. This card IS the confirmation, so there is no second question. Everything on it is
 * built by the app from the server's plan, never from the model's words.
 *
 * The button names the exact number ticked and is off at zero. "Don't add" saves nothing. What is
 * saved is exactly the ticked ids, passed to `onAdd`; the model never sees or sends them.
 */
export function CarePlanReviewCard({
  id,
  review,
  onAdd,
  onDecline,
}: {
  id: string;
  review: PlanReview;
  onAdd: (ids: string[]) => void;
  onDecline: () => void;
}) {
  const t = useTranslations("assistant.plan");
  const te = useTranslations("errors");
  const headingId = useId();
  const hintId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const { plan } = review;
  const all = useMemo(() => plan.tasks.map((x) => x.proposalId), [plan]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(review.keep ?? all));
  const count = all.filter((i) => ticked.has(i)).length;
  const empty = plan.tasks.length === 0;
  const busy = review.checking;

  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const active = document.activeElement;
    const inWindow = active?.closest?.(`[${ASSISTANT_WINDOW_ATTR}]`) != null;
    if (!active || active === document.body || inWindow) card.focus();
  }, [id]);

  function toggle(proposalId: string, on: boolean) {
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(proposalId);
      else next.delete(proposalId);
      return next;
    });
  }

  return (
    <div
      ref={ref}
      role="group"
      tabIndex={-1}
      aria-labelledby={headingId}
      aria-describedby={empty ? undefined : hintId}
      aria-busy={busy}
      data-testid="plan-review"
      data-rebuilt={review.rebuilt ? "true" : undefined}
      className="flex min-w-0 flex-col gap-3 self-stretch rounded-[6px_18px_18px_18px] border-2 border-primary bg-card py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start gap-2 px-4">
        <ListChecks className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <h3 id={headingId} className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
          {empty ? t("title") : t("proposed", { count: plan.tasks.length })}
        </h3>
      </div>

      {review.rebuilt && (
        <p
          role="status"
          data-testid="plan-rebuilt"
          className="mx-4 rounded-lg bg-harvest/10 p-2 text-base font-medium"
        >
          {t("rebuilt")}
        </p>
      )}

      {empty ? (
        <div className="px-4">
          <EmptyPlan plan={plan} />
        </div>
      ) : (
        <>
          <p id={hintId} className="px-4 text-base text-muted-foreground">
            {t("intro")}
          </p>
          <ul
            aria-label={t("listLabel")}
            className="flex max-h-[45dvh] min-w-0 flex-col divide-y divide-border overflow-y-auto border-y border-border"
          >
            {plan.tasks.map((task) => (
              <PlanRow
                key={task.proposalId}
                task={task}
                checked={ticked.has(task.proposalId)}
                onChange={(on) => toggle(task.proposalId, on)}
              />
            ))}
          </ul>
        </>
      )}

      {review.error && (
        <p role="alert" data-testid="plan-error" className="px-4 text-base text-destructive">
          {te.has(review.error as never) ? te(review.error as never) : te("generic")}
        </p>
      )}
      {!empty && count === 0 && (
        <p className="px-4 text-base text-muted-foreground">{t("noneTicked")}</p>
      )}

      <div className="flex gap-2 px-4">
        {!empty && (
          <button
            type="button"
            data-testid="plan-add"
            disabled={count === 0 || busy}
            onClick={() => onAdd(all.filter((i) => ticked.has(i)))}
            className={cn(
              BUTTON,
              "bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            {busy ? t("checking") : t("add", { count })}
          </button>
        )}
        <button
          type="button"
          data-testid="plan-decline"
          onClick={onDecline}
          className={cn(BUTTON, "border border-border bg-background hover:bg-muted")}
        >
          {empty ? t("close") : t("decline")}
        </button>
      </div>
    </div>
  );
}

/**
 * What was saved, drawn under the reply by the app from the server's answer (so it is never
 * invented by the model): the tasks, how many already existed or could not be saved, and the link
 * to the task list. Following the link hands the new ids to the list for a short highlight.
 */
export function SavedPlanBlock({
  saved,
  onOpenTasks,
}: {
  saved: SavedPlan;
  onOpenTasks?: () => void;
}) {
  const t = useTranslations("assistant.plan");
  const locale = useLocale();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid="plan-saved"
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card py-3"
    >
      <h3 id={headingId} className="px-3.5 text-base font-semibold">
        {saved.created > 0 ? t("savedTitle", { count: saved.created }) : t("savedNone")}
      </h3>
      {saved.rows.length > 0 && (
        <ul
          aria-label={t("savedLabel")}
          className="flex max-h-[40dvh] min-w-0 flex-col divide-y divide-border overflow-y-auto"
        >
          {saved.rows.map((row) => (
            <li key={row.taskId} className="flex min-w-0 flex-col px-3.5 py-2">
              <span className="text-base font-medium [overflow-wrap:anywhere]">{row.title}</span>
              <span className="text-base [overflow-wrap:anywhere] text-muted-foreground">
                <time dateTime={row.dueDate}>{formatCareDate(row.dueDate, locale)}</time>
                {" · "}
                {row.plantLabel}
              </span>
            </li>
          ))}
        </ul>
      )}
      {saved.alreadyAdded > 0 && (
        <p className="px-3.5 text-base text-muted-foreground">
          {t("savedAlready", { count: saved.alreadyAdded })}
        </p>
      )}
      {saved.notSaved > 0 && (
        <p role="alert" className="px-3.5 text-base font-medium text-destructive">
          {t("savedNot", { count: saved.notSaved })}
        </p>
      )}
      {saved.rows.length > 0 && (
        <div className="px-3.5">
          <Link
            href={taskListPath(locale)}
            data-testid="plan-saved-link"
            onClick={() => {
              rememberNewTasks(saved.rows.map((r) => r.taskId));
              onOpenTasks?.();
            }}
            className={cn(
              BUTTON,
              "w-full flex-none border border-border bg-background hover:bg-muted",
            )}
          >
            {t("showInTasks")}
          </Link>
        </div>
      )}
    </section>
  );
}
