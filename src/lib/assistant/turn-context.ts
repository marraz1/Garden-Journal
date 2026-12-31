import type { MemberRole } from "@/db/schema";
import type { Locale } from "@/i18n/routing";
import { can } from "@/lib/permissions";
import { languageInstruction } from "./language";

/**
 * The per-turn lines in front of the user's message (AI-14): the answer language, and for a member
 * who may only view the garden, a reminder that nothing can be changed. The network is static JSON
 * shared by every role, so what depends on the signed-in user travels with the message instead.
 * An unknown role is treated as a viewer, as everywhere else in the assistant.
 */
export function roleInstruction(role: MemberRole | null): string | null {
  if (can(role ?? "viewer", "editContent")) return null;
  return "The user can only view this garden. You have no tools that change anything. If they ask you to add, change, complete or remove something, tell them plainly that they can only view this garden, so you cannot do it. Do not pretend to do it and do not suggest a workaround.";
}

/** The text sent to the model for one turn. */
export function withTurnContext(
  locale: Locale,
  role: MemberRole | null,
  message: string,
  notes: readonly string[] = [],
): string {
  const lines = [languageInstruction(locale), roleInstruction(role), ...notes].filter(
    (l): l is string => l !== null,
  );
  return `${lines.join("\n")}\n\n${message}`;
}
