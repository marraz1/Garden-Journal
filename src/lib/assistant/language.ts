import type { Locale } from "@/i18n/routing";

const LANGUAGE_NAME: Record<Locale, string> = {
  lt: "Lithuanian",
  en: "English",
};

/**
 * The per-turn language instruction. The agent network is static JSON, so it cannot know the
 * app's current language; the chat prepends this line to every user message instead (AI-01
 * finding). Computed each turn, so switching the app language takes effect on the next message.
 */
export function languageInstruction(locale: Locale): string {
  const name = LANGUAGE_NAME[locale];
  return `Answer in ${name} (${locale}), the language the app is currently shown in, whatever language the question or the garden texts are written in.`;
}

/** The text sent to the model for one turn: the language line, then the user's own message. */
export function withLanguageInstruction(locale: Locale, message: string): string {
  return `${languageInstruction(locale)}\n\n${message}`;
}
