import type { ChatSnapshot } from "./conversation";

/**
 * What the user is told when the assistant needs them while the window is closed (AI-21, R1.6/R1.7).
 *
 * - `reply`: the turn ended with an answer.
 * - `confirm`: a change is waiting behind a confirmation card. Nothing is saved until the user
 *   opens the window and presses Confirm. This is how a finished care plan reaches the user.
 * - `error`: the turn ended with a problem the user should read.
 *
 * Stop and New chat are the user's own doing in the open window, so they never make a notice.
 */
export type BackgroundNoticeKind = "reply" | "confirm" | "error";

/**
 * The notice a change from `prev` to `next` calls for, or null. Pure: the provider decides whether
 * the window is closed. A card that is already open when the turn ends is the same card, so only a
 * new `pending.id` counts.
 */
export function noticeForChange(
  prev: ChatSnapshot,
  next: ChatSnapshot,
): BackgroundNoticeKind | null {
  if (next.pending && next.pending.id !== prev.pending?.id) return "confirm";
  if (prev.busy && !next.busy) {
    const last = next.messages.at(-1);
    if (next.messages.length <= prev.messages.length || last?.role !== "assistant") return null;
    if (last.kind === "text") return "reply";
    if (last.kind === "error") return "error";
  }
  return null;
}

/** New chat or a garden switch emptied the conversation: there is nothing left to come back to. */
export function conversationWasCleared(prev: ChatSnapshot, next: ChatSnapshot): boolean {
  return prev.messages.length > 0 && next.messages.length === 0;
}

/** The browser's own "leave site?" warning is shown only while the assistant is working. */
export function shouldWarnOnUnload(snapshot: Pick<ChatSnapshot, "busy">): boolean {
  return snapshot.busy;
}
