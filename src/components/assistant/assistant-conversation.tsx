"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Check, CircleAlert, Minus, Undo2 } from "lucide-react";
import type {
  ChatErrorKind,
  ChatMessage,
  ChatSnapshot,
  ChatStep,
  UndoState,
} from "@/lib/assistant/conversation";
import { cn } from "@/lib/utils";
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
          className="flex min-h-7 items-center gap-2 text-base"
        >
          <StepIcon status={step.status} />
          <span
            className={cn(
              "min-w-0 [overflow-wrap:anywhere]",
              step.status === "running" && "font-medium",
            )}
          >
            {stepSentence(t, step)}
          </span>
          {onUndo && step.undo && <UndoControl state={step.undo} onUndo={() => onUndo(step.id)} />}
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
function UndoControl({ state, onUndo }: { state: UndoState; onUndo: () => void }) {
  const t = useTranslations("assistant");
  if (state === "done") {
    return (
      <span className="ml-auto shrink-0 text-base text-muted-foreground" role="status">
        {t("undo.done")}
      </span>
    );
  }
  return (
    <>
      {state === "failed" && (
        <span className="ml-auto text-base text-destructive" role="alert">
          {t("undo.failed")}
        </span>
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

function ErrorText({ kind }: { kind: ChatErrorKind }) {
  const t = useTranslations("assistant");
  return <MessageText text={t(`chatError.${kind}`)} />;
}

const BUBBLE_ASSISTANT =
  "max-w-[88%] self-start rounded-[6px_18px_18px_18px] bg-muted px-3.5 py-2.5";

function AssistantMessage({
  message,
  onUndo,
}: {
  message: Exclude<ChatMessage, { role: "user" }>;
  onUndo?: (stepId: string) => void;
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
      {message.kind === "stopped" && <MessageText text={t("stopped")} />}
      {message.kind === "error" && <ErrorText kind={message.error} />}
    </div>
  );
}

/** The scrolling conversation: welcome line, messages, and the working card while a turn runs. */
export function ConversationLog({
  snapshot,
  onAnswer,
  onUndo,
  welcome,
}: {
  snapshot: ChatSnapshot;
  /** Confirm or Decline pressed on the confirmation card (AI-14). */
  onAnswer?: (id: string, accepted: boolean) => void;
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
    <div
      role="log"
      aria-label={t("messageList")}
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
          <AssistantMessage key={m.id} message={m} onUndo={onUndo} />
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
      {pending && onAnswer && (
        <ConfirmationCard key={pending.id} pending={pending} onAnswer={onAnswer} />
      )}
      <div ref={endRef} aria-hidden />
    </div>
  );
}
