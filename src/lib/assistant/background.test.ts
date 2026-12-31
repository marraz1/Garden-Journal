import { describe, expect, it } from "vitest";
import { conversationWasCleared, noticeForChange, shouldWarnOnUnload } from "./background";
import type { ChatMessage, ChatSnapshot } from "./conversation";
import type { PendingConfirmation } from "./confirmation";

const idle: ChatSnapshot = { messages: [], busy: false, steps: [], pending: null };
const ask = { id: "u1", role: "user", text: "hi" } as const;
const text: ChatMessage = { id: "a1", role: "assistant", kind: "text", text: "ok", steps: [] };
const failed: ChatMessage = {
  id: "a1",
  role: "assistant",
  kind: "error",
  error: "generic",
  steps: [],
};
const stopped: ChatMessage = { id: "a1", role: "assistant", kind: "stopped", steps: [] };
const card = (id: string) => ({ id }) as unknown as PendingConfirmation;
const running: ChatSnapshot = { ...idle, messages: [ask], busy: true };

describe("noticeForChange", () => {
  it("an answer after a running turn is a reply", () => {
    expect(noticeForChange(running, { ...idle, messages: [ask, text] })).toBe("reply");
  });
  it("a failed turn is an error notice", () => {
    expect(noticeForChange(running, { ...idle, messages: [ask, failed] })).toBe("error");
  });
  it("a card that appears is a confirm notice, and the same card again is not", () => {
    const waiting = { ...running, pending: card("c1") };
    expect(noticeForChange(running, waiting)).toBe("confirm");
    expect(
      noticeForChange(waiting, { ...waiting, steps: [{ id: "s", tool: "x", status: "running" }] }),
    ).toBeNull();
    expect(noticeForChange(waiting, { ...running, pending: card("c2") })).toBe("confirm");
  });
  it("Stop is the user's own doing: no notice", () => {
    expect(noticeForChange(running, { ...idle, messages: [ask, stopped] })).toBeNull();
  });
  it("a reset while running is no notice", () => {
    expect(noticeForChange(running, idle)).toBeNull();
  });
  it("steps arriving mid-turn are no notice", () => {
    expect(
      noticeForChange(running, { ...running, steps: [{ id: "s", tool: "x", status: "running" }] }),
    ).toBeNull();
  });
  it("an answer that ends the turn while a card was open says nothing more than the card did", () => {
    const waiting = { ...running, pending: card("c1") };
    expect(noticeForChange(waiting, { ...idle, messages: [ask, text] })).toBe("reply");
  });
});

describe("conversationWasCleared / shouldWarnOnUnload", () => {
  it("clearing needs a conversation that had messages", () => {
    expect(conversationWasCleared(running, idle)).toBe(true);
    expect(conversationWasCleared(idle, idle)).toBe(false);
    expect(conversationWasCleared(running, { ...running, messages: [ask, text] })).toBe(false);
  });
  it("warns only while busy", () => {
    expect(shouldWarnOnUnload(running)).toBe(true);
    expect(shouldWarnOnUnload(idle)).toBe(false);
  });
});
