"use client";

import { useLocale, useTranslations } from "next-intl";
import type { MemberRole } from "@/db/schema";
import type { Locale } from "@/i18n/routing";
import { can } from "@/lib/permissions";
import { selectSuggestions } from "@/lib/assistant/suggestions";
import { useSuggestionFacts } from "./use-suggestion-facts";

const BUBBLE = "max-w-[88%] self-start rounded-[6px_18px_18px_18px] bg-muted px-3.5 py-2.5";

/**
 * The first lines of a new chat (AI-11, R3.2): a greeting with the garden's name and up to four
 * suggested questions. Pressing one sends it like a typed message. Only the greeting stays once
 * the conversation has a message. While the facts load a skeleton shows; if they fail the
 * generic welcome and generic questions are used.
 */
export function AssistantWelcome({
  gardenId,
  role,
  empty,
  busy,
  onPick,
}: {
  gardenId: string | null;
  role: MemberRole | null;
  /** The conversation has no message yet. */
  empty: boolean;
  busy: boolean;
  onPick: (question: string) => void;
}) {
  const t = useTranslations("assistant");
  const locale = useLocale() as Locale;
  const state = useSuggestionFacts(gardenId, empty);

  if (state.status === "loading") {
    return (
      <div
        aria-busy="true"
        data-testid="assistant-welcome-loading"
        className={`${BUBBLE} flex w-[88%] flex-col gap-2`}
      >
        <span className="sr-only">{t("suggest.loading")}</span>
        <span
          aria-hidden
          className="h-4 w-full rounded bg-foreground/10 motion-safe:animate-pulse"
        />
        <span
          aria-hidden
          className="h-4 w-2/3 rounded bg-foreground/10 motion-safe:animate-pulse"
        />
        <span
          aria-hidden
          className="mt-1 h-11 w-full rounded-full bg-foreground/10 motion-safe:animate-pulse"
        />
        <span
          aria-hidden
          className="h-11 w-full rounded-full bg-foreground/10 motion-safe:animate-pulse"
        />
      </div>
    );
  }

  const facts = state.status === "ready" ? state.facts : null;
  const canWrite = role !== null && can(role, "editContent");
  const greeting = facts
    ? t(canWrite ? "suggest.greeting" : "suggest.greetingReadOnly", { garden: facts.gardenName })
    : t("welcome");
  // No garden (or after the first message): the greeting only.
  const items = empty && gardenId ? selectSuggestions(facts, role, locale) : [];

  return (
    <>
      <p
        className={`${BUBBLE} text-base [overflow-wrap:anywhere]`}
        data-testid="assistant-greeting"
      >
        {greeting}
      </p>
      {items.length > 0 && (
        <ul
          aria-label={t("suggest.listLabel")}
          data-testid="assistant-suggestions"
          className="flex flex-col items-start gap-2"
        >
          {items.map((s) => {
            const text = t(`suggest.items.${s.id}` as never, { plant: s.plant ?? "" } as never);
            return (
              <li key={s.id} className="max-w-full">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPick(text)}
                  className="min-h-11 rounded-[22px] border border-primary/40 bg-card px-4 py-2 text-left text-base leading-6 [overflow-wrap:anywhere] text-foreground transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none disabled:opacity-50 motion-reduce:transition-none"
                >
                  {text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
