"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Check, CircleAlert, ExternalLink, Minus, Undo2 } from "lucide-react";
import type {
  ChatErrorKind,
  ChatMessage,
  ChatSnapshot,
  ChatStep,
  UndoState,
} from "@/lib/assistant/conversation";
import { offersSettings } from "@/lib/assistant/chat-errors";
import { replyLinks, replyToPlainText } from "@/lib/assistant/safe-markdown";
import { cn } from "@/lib/utils";
import { CarePlanReviewCard, PlanList, SavedPlanBlock } from "./care-plan-review";
import { ConfirmationCard } from "./confirmation-card";
import { MessageText } from "./message-text";

type Translate = ReturnType<typeof useTranslations<"assistant">>;

/** Tools that have their own sentences; any other registry tool uses the generic ones. */
export function stepSentence(t: Translate, step: ChatStep): string {
  // A declined change has one sentence for every tool: nothing was changed.
  if (step.status === "declined") return t("step.declined");
  const known = t.has(`step.tools.${step.tool}.running`);
  const base = known ? `step.tools.${step.tool}` : "step.generic";
  return t(`${base}.${step.status}` as never);
}

function StepIcon({ status }: { status: ChatStep["status"] }) {
  const circle = "flex size-[18px] shrink-0 items-center justify-center rounded-full";
  if (status === "done")
    return (
      <span aria-hidden className={cn(circle, "bg-primary text-primary-foreground")}>
        <Check className="size-3" />
      </span>
    );
  if (status === "failed")
    return (
      <span aria-hidden className={cn(circle, "bg-destructive text-white")}>
        <CircleAlert className="size-3" />
      </span>
    );
  if (status === "stopped" || status === "declined")
    return (
      <span
        aria-hidden
        className={cn(
          circle,
          "border-[1.5px] border-dashed border-muted-foreground text-muted-foreground",
        )}
      >
        <Minus className="size-3" />
      </span>
    );
  // Running: a ring that breathes. The pulse is switched off for reduced motion.
  return (
    <span aria-hidden className={cn(circle, "border-2 border-primary motion-safe:animate-pulse")} />
  );
}

/** The steps as sentences in the app language. Only a tool name is known here: no arguments, no JSON. */
/** The text of a server action's refusal, from `errors.*`; a key the catalog lacks reads as generic. */
function ActionErrorText({ errorKey }: { errorKey: string }) {
  const te = useTranslations("errors");
  return <>{te.has(errorKey as never) ? te(errorKey as never) : te("generic")}</>;
}

export function ProgressSteps({
  steps,
  thinking,
  onUndo,
}: {
  steps: readonly ChatStep[];
  /** The model is working and no tool is running right now. */
  thinking?: boolean;
  /** Undo pressed on a step that changed something (AI-15). Only finished messages pass it. */
  onUndo?: (stepId: string) => void;
}) {
  const t = useTranslations("assistant");
  if (steps.length === 0 && !thinking) return null;
  return (
    <ul aria-label={t("step.listLabel")} className="flex flex-col" data-testid="assistant-steps">
      {steps.map((step) => (
        <li
          key={step.id}
          data-status={step.status}
          className="flex min-h-7 items-start gap-2 text-base"
        >
          <span className="flex h-7 items-center">
            <StepIcon status={step.status} />
          </span>
          <span
            className={cn(
              "min-w-0 py-0.5 [overflow-wrap:anywhere]",
              step.status === "running" && "font-medium",
            )}
          >
            {stepSentence(t, step)}
            {step.status === "failed" && step.error && (
              <span data-testid="step-error" className="block text-muted-foreground">
                <ActionErrorText errorKey={step.error} />
              </span>
            )}
          </span>
          {onUndo && step.undo && (
            <UndoControl state={step.undo} error={step.undoError} onUndo={() => onUndo(step.id)} />
          )}
        </li>
      ))}
      {thinking && (
        <li data-status="running" className="flex min-h-7 items-center gap-2 text-base">
          <StepIcon status="running" />
          <span className="font-medium">{t("step.thinking")}</span>
        </li>
      )}
    </ul>
  );
}

/** Undo for a change the assistant made: a button, then a plain note once it has been taken back. */
function UndoControl({
  state,
  error,
  onUndo,
}: {
  state: UndoState;
  error?: string;
  onUndo: () => void;
}) {
  const t = useTranslations("assistant");
  const te = useTranslations("errors");
  if (state === "unavailable") {
    // The refusal's own sentence, and no button: trying again can never work.
    return (
      <span className="ml-auto text-base text-destructive-text">
        {error && te.has(error as never) ? te(error as never) : t("undo.failed")}
      </span>
    );
  }
  if (state === "done") {
    return (
      <span className="ml-auto shrink-0 text-base text-muted-foreground">{t("undo.done")}</span>
    );
  }
  return (
    <>
      {state === "failed" && (
        <span className="ml-auto text-base text-destructive-text">{t("undo.failed")}</span>
      )}
      <button
        type="button"
        onClick={onUndo}
        disabled={state === "working"}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-base font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
          state !== "failed" && "ml-auto",
        )}
      >
        <Undo2 aria-hidden className="size-4" />
        {t("undo.button")}
      </button>
    </>
  );
}

function ErrorText({
  kind,
  kept,
  onOpenSettings,
  onRetry,
}: {
  kind: ChatErrorKind;
  kept?: boolean;
  onOpenSettings?: () => void;
  onRetry?: () => void;
}) {
  const t = useTranslations("assistant");
  return (
    <>
      <MessageText text={t(`chatError.${kind}`)} />
      {kept && (
        <p data-testid="error-kept">
          {kind === "runtimeLoad" ? t("chatError.keptRetry") : t("chatError.kept")}
        </p>
      )}
      {kept && kind === "runtimeLoad" && onRetry && (
        <button
          type="button"
          data-testid="error-retry"
          onClick={onRetry}
          className="inline-flex min-h-11 items-center self-start rounded-[14px] bg-primary px-4 text-base font-medium text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("retry")}
        </button>
      )}
      {onOpenSettings && offersSettings(kind) && (
        <button
          type="button"
          data-testid="error-open-settings"
          onClick={onOpenSettings}
          className="inline-flex min-h-11 items-center self-start rounded-[14px] bg-primary px-4 text-base font-medium text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("chatError.openSettings")}
        </button>
      )}
      <p className="text-muted-foreground">{t("chatError.appStillWorks")}</p>
    </>
  );
}

const LINK_ROW =
  "flex min-h-11 w-full items-center gap-2 rounded-xl border border-border bg-background px-3 py-1 text-base text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * The links of a reply as their own rows (AI-24). A link inside a sentence is only as tall as the
 * text and cannot be made taller without overlapping the next line, so each link is also offered
 * here as a full-width 44px row. The sentence keeps its inline links, and the rows are what a
 * thumb or a pointer should aim at.
 */
function ReplyLinks({ text }: { text: string }) {
  const t = useTranslations("assistant");
  const links = useMemo(() => replyLinks(text), [text]);
  if (links.length === 0) return null;
  return (
    <ul aria-label={t("replyLinks")} data-testid="reply-links" className="flex flex-col gap-1.5">
      {links.map(({ label, link }) => (
        <li key={link.href} className="min-w-0">
          {link.kind === "internal" ? (
            <Link href={link.href} className={LINK_ROW}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            </Link>
          ) : (
            <a href={link.href} target="_blank" rel="noopener noreferrer" className={LINK_ROW}>
              <ExternalLink className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              <span className="sr-only">{t("replyLinkExternal")}</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

const BUBBLE_ASSISTANT =
  "max-w-[88%] self-start rounded-[6px_18px_18px_18px] bg-muted px-3.5 py-2.5";

function AssistantMessage({
  message,
  onUndo,
  onOpenSettings,
  onRetry,
  onOpenTasks,
}: {
  message: Exclude<ChatMessage, { role: "user" }>;
  onUndo?: (stepId: string) => void;
  onOpenSettings?: () => void;
  onRetry?: () => void;
  onOpenTasks?: () => void;
}) {
  const t = useTranslations("assistant");
  return (
    <div
      className={cn(BUBBLE_ASSISTANT, "flex min-w-0 flex-col gap-2 text-base")}
      data-testid="assistant-message"
      data-kind={message.kind}
    >
      <span className="sr-only">{t("authorAssistant")}</span>
      {message.steps.length > 0 && <ProgressSteps steps={message.steps} onUndo={onUndo} />}
      {message.kind === "text" && <MessageText text={message.text} format="reply" />}
      {message.kind === "text" && <ReplyLinks text={message.text} />}
      {message.kind === "stopped" && <MessageText text={t("stopped")} />}
      {message.kind === "error" && (
        <ErrorText
          kind={message.error}
          kept={message.kept}
          onOpenSettings={onOpenSettings}
          onRetry={onRetry}
        />
      )}
      {message.plans?.map((view, i) => (
        <PlanList key={i} plan={view.plan} filters={view.filters} />
      ))}
      {message.saved && <SavedPlanBlock saved={message.saved} onOpenTasks={onOpenTasks} />}
    </div>
  );
}

/**
 * Says a finished reply once (AI-24). The log itself is not live: a live container would read every
 * step and every change inside it as it happens. This region is the only live one, and it changes
 * once per reply, when the turn is over: text, a stop, or an error. History present when the window
 * opens is never read out. A confirmation card is not announced here: it takes focus itself.
 */
function ReplyAnnouncer({ messages, busy }: { messages: readonly ChatMessage[]; busy: boolean }) {
  const t = useTranslations("assistant");
  const te = useTranslations("errors");
  const last = messages.at(-1);
  const announced = useRef<string | null>(last?.id ?? null);
  // Undo results (AI-15) are told here too; the states already showing at mount are not news.
  const undoSeen = useRef<Map<string, string>>(undoStates(messages));
  // `beat` flips on every line: a second, identical reply still changes the text node, which is
  // what makes a screen reader say it again. The zero-width space is not spoken.
  const [say, setSay] = useState({ text: "", beat: 0 });
  const speak = (text: string) => setSay((s) => ({ text, beat: s.beat + 1 }));
  useEffect(() => {
    if (busy || !last || last.role !== "assistant" || announced.current === last.id) return;
    announced.current = last.id;
    // Inside an effect on purpose: the line is written after the turn ended, never while it streams.
    speak(
      last.kind === "text"
        ? replyToPlainText(last.text)
        : last.kind === "stopped"
          ? t("stopped")
          : t(`chatError.${last.error}`),
    );
  }, [busy, last, t]);
  useEffect(() => {
    const now = undoStates(messages);
    let line = "";
    for (const [id, state] of now) {
      if (undoSeen.current.get(id) === state) continue;
      if (state === "done") line = t("undo.done");
      else if (state === "failed") line = t("undo.failed");
      else if (state === "unavailable") {
        const error = undoErrors(messages).get(id);
        line = error && te.has(error as never) ? te(error as never) : t("undo.failed");
      }
    }
    undoSeen.current = now;
    if (!line) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the live line is written once, after the undo settled
    speak(line);
  }, [messages, t, te]);
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
      data-testid="assistant-announcer"
    >
      {say.beat % 2 === 1 ? say.text : say.text === "" ? "" : `${say.text}\u200b`}
    </div>
  );
}

function undoStates(messages: readonly ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of messages)
    if (m.role === "assistant") for (const s of m.steps) if (s.undo) out.set(s.id, s.undo);
  return out;
}
function undoErrors(messages: readonly ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of messages)
    if (m.role === "assistant")
      for (const s of m.steps) if (s.undoError) out.set(s.id, s.undoError);
  return out;
}

/** The scrolling conversation: welcome line, messages, and the working card while a turn runs. */
export function ConversationLog({
  snapshot,
  onAnswer,
  onReview,
  onOpenTasks,
  onUndo,
  welcome,
  onOpenSettings,
  onRetry,
  onNavigate,
}: {
  snapshot: ChatSnapshot;
  /**
   * An in-app link in a message was followed (AI-17). The page changes under the open window and the
   * conversation stays (the provider lives in the app layout); the phone sheet uses this to step aside.
   */
  onNavigate?: () => void;
  /** "Try again" on a runtime-load error: sends the kept question again (AI-12). */
  onRetry?: () => void;
  /** The settings button on an error that a key, model or provider change can fix (AI-12). */
  onOpenSettings?: () => void;
  /** Confirm or Decline pressed on the confirmation card (AI-14). */
  onAnswer?: (id: string, accepted: boolean) => void;
  /** Add was pressed on a care plan review card with these proposal ids ticked (AI-20). */
  onReview?: (id: string, ids: string[]) => void;
  /** The link under a saved plan was followed: the window gets out of the way. */
  onOpenTasks?: () => void;
  /** Undo pressed on a finished step (AI-15). */
  onUndo?: (stepId: string) => void;
  /** Replaces the plain welcome line (AI-11: greeting and suggested questions). */
  welcome?: ReactNode;
}) {
  const t = useTranslations("assistant");
  const endRef = useRef<HTMLDivElement>(null);
  const { messages, busy, steps, pending } = snapshot;
  const toolRunning = steps.some((s) => s.status === "running");

  // Keep the newest line in view as messages and steps arrive.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, steps, busy, pending]);

  return (
    <>
      <ReplyAnnouncer messages={messages} busy={busy} />
      <div
        role="log"
        aria-label={t("messageList")}
        // Not live: the announcer above says a finished reply once. A log is live by default, and it
        // would read the steps and every change of the working card as they happen.
        aria-live="off"
        aria-busy={busy}
        // Capture phase: next/link calls preventDefault when it navigates in the app, so by the time a
        // bubbling handler runs the click can no longer be told apart from a cancelled one.
        onClickCapture={(e) => {
          if (!onNavigate || e.button !== 0) return;
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          const a = (e.target as Element).closest?.("a[href]");
          // Only the in-app links (no target): an external one opens in a new tab and leaves the page as is.
          if (a && a.getAttribute("href")?.startsWith("/") && !a.hasAttribute("target"))
            onNavigate();
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto p-4"
      >
        {welcome ?? <p className={cn(BUBBLE_ASSISTANT, "text-base")}>{t("welcome")}</p>}
        {messages.map((m) =>
          m.role === "user" ? (
            <div
              key={m.id}
              data-testid="user-message"
              className="max-w-[84%] min-w-0 self-end rounded-[18px_18px_6px_18px] bg-primary px-3.5 py-2.5 text-base text-primary-foreground"
            >
              <span className="sr-only">{t("authorUser")}</span>
              <MessageText text={m.text} />
            </div>
          ) : (
            <AssistantMessage
              key={m.id}
              message={m}
              onUndo={onUndo}
              onOpenSettings={onOpenSettings}
              onRetry={onRetry}
              onOpenTasks={onOpenTasks}
            />
          ),
        )}
        {busy && (
          <div
            data-testid="assistant-working"
            className="flex min-w-0 flex-col gap-1 self-stretch rounded-[6px_18px_18px_18px] border border-border bg-card px-4 py-3"
          >
            <ProgressSteps steps={steps} thinking={!toolRunning && !pending} />
          </div>
        )}
        {pending && onAnswer && pending.review && (
          <CarePlanReviewCard
            key={pending.id}
            id={pending.id}
            review={pending.review}
            onAdd={(ids) => onReview?.(pending.id, ids)}
            onDecline={() => onAnswer(pending.id, false)}
          />
        )}
        {pending && onAnswer && !pending.review && (
          <ConfirmationCard key={pending.id} pending={pending} onAnswer={onAnswer} />
        )}
        <div ref={endRef} aria-hidden />
      </div>
    </>
  );
}
