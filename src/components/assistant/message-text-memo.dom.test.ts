// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const parse = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/assistant/safe-markdown", async (orig) => {
  const actual = await orig<typeof import("@/lib/assistant/safe-markdown")>();
  return {
    ...actual,
    parseReply: (t: string) => {
      parse.calls++;
      return actual.parseReply(t);
    },
  };
});

import { MessageText } from "./message-text";

describe("MessageText memoisation", () => {
  it("does not re-parse on re-render with the same text, but does when text changes", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const render = (text: string, className?: string) =>
      act(() => root.render(createElement(MessageText, { text, format: "reply", className })));
    render("**a**");
    expect(parse.calls).toBe(1);
    render("**a**", "x");
    render("**a**", "y");
    expect(parse.calls).toBe(1);
    render("**b**");
    expect(parse.calls).toBe(2);
    act(() => root.unmount());
  });
});
