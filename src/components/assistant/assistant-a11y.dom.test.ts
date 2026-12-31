// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import type { ChatMessage, ChatSnapshot, ChatStep } from "@/lib/assistant/conversation";
import { ASSISTANT_TOOLS } from "@/lib/assistant/tools";
import { ConversationLog, ProgressSteps, stepSentence } from "./assistant-conversation";
import { MessageText } from "./message-text";

/** AI-24: what a screen reader gets from the conversation. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function snap(messages: ChatMessage[], busy = false): ChatSnapshot {
  return { messages, busy, steps: [], pending: null };
}
const user = (id: string, text: string): ChatMessage => ({ id, role: "user", text });
const reply = (id: string, text: string): ChatMessage => ({
  id,
  role: "assistant",
  kind: "text",
  text,
  steps: [],
});

function render(snapshot: ChatSnapshot, locale: "en" | "lt" = "en") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : lt,
        children: createElement(ConversationLog, { snapshot }),
      }),
    );
  });
}
/** What is spoken: the zero-width beat that makes an identical line change is not text. */
const spoken = () => announcer().textContent!.replace(/\u200b/g, "");
const announcer = () => container.querySelector('[data-testid="assistant-announcer"]')!;
const log = () => container.querySelector('[role="log"]')!;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("a finished reply is announced once", () => {
  it("the log itself is not live, and says when it is busy", () => {
    render(snap([user("u1", "hi")], true));
    expect(log().getAttribute("aria-live")).toBe("off");
    expect(log().getAttribute("aria-busy")).toBe("true");
    render(snap([user("u1", "hi")], false));
    expect(log().getAttribute("aria-busy")).toBe("false");
  });

  it("exactly one live region exists in the conversation, and it is polite", () => {
    render(snap([user("u1", "hi"), reply("a1", "Hello")]));
    const live = container.querySelectorAll('[aria-live]:not([aria-live="off"]), [role="status"]');
    expect(live).toHaveLength(1);
    expect(live[0]).toBe(announcer());
    expect(announcer().getAttribute("aria-live")).toBe("polite");
  });

  it("history that is already there when the window opens is not read out", () => {
    render(snap([user("u1", "hi"), reply("a1", "Earlier answer")]));
    expect(spoken()).toBe("");
  });

  it("nothing is announced while the turn runs, then the answer once as plain text", () => {
    render(snap([]));
    render(snap([user("u1", "hi")], true));
    expect(spoken()).toBe("");
    render(
      snap([user("u1", "hi"), reply("a1", "Water the **tomatoes** and see [tasks](/tasks).")]),
    );
    expect(spoken()).toBe("Water the tomatoes and see tasks.");
    // Another render with the same message changes nothing (no second announcement).
    const node = announcer().firstChild;
    render(
      snap([user("u1", "hi"), reply("a1", "Water the **tomatoes** and see [tasks](/tasks).")]),
    );
    expect(announcer().firstChild).toBe(node);
  });

  it("a stop and an error are announced in the app language", () => {
    render(snap([]), "lt");
    render(
      snap([user("u1", "hi"), { id: "a1", role: "assistant", kind: "stopped", steps: [] }]),
      "lt",
    );
    expect(spoken()).toBe(lt.assistant.stopped);
    render(
      snap([
        user("u1", "hi"),
        { id: "a2", role: "assistant", kind: "error", error: "keyRejected", steps: [] },
      ]),
      "en",
    );
    expect(spoken()).toBe(en.assistant.chatError.keyRejected);
  });

  it("a long reply is cut for the live region, not read in full", () => {
    render(snap([]));
    render(snap([user("u1", "hi"), reply("a1", "word ".repeat(400))]));
    expect(spoken().length).toBeLessThan(700);
    expect(spoken()).toMatch(/…$/);
  });
});

describe("a progress step is told in words, in both languages", () => {
  const tools = ASSISTANT_TOOLS.map((t) => t.name);
  const statuses: ChatStep["status"][] = ["running", "done", "failed", "stopped", "declined"];

  it.each(["en", "lt"] as const)(
    "%s: every tool has a different sentence for every state",
    (loc) => {
      const messages = loc === "en" ? en : lt;
      function probe(tool: string): string[] {
        const out: string[] = [];
        const Probe = () => {
          // The translator comes from the provider; capture sentences while rendering a list of steps.
          return createElement(ProgressSteps, {
            steps: statuses.map((status) => ({ id: status, tool, status })),
          });
        };
        act(() => {
          root.render(
            createElement(NextIntlClientProvider, {
              locale: loc,
              messages,
              children: createElement(Probe),
            }),
          );
        });
        for (const li of container.querySelectorAll("li")) out.push(li.textContent!.trim());
        return out;
      }
      for (const tool of ["generic_unknown", ...tools]) {
        const sentences = probe(tool);
        expect(sentences, tool).toHaveLength(statuses.length);
        expect(new Set(sentences).size, `${tool}: ${sentences.join(" | ")}`).toBe(statuses.length);
        for (const s of sentences) expect(s.length).toBeGreaterThan(3);
      }
    },
  );

  it("the icon is hidden from assistive technology; the sentence carries the state", () => {
    act(() => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(ProgressSteps, {
            steps: [{ id: "s1", tool: "create_task", status: "failed", error: "forbidden" }],
          }),
        }),
      );
    });
    const li = container.querySelector("li")!;
    expect(li.querySelector("[aria-hidden]")).not.toBeNull();
    expect(li.textContent).toContain("Could not save the task");
    expect(li.textContent).toContain(en.errors.forbidden);
  });

  it("exports the sentence helper used above", () => {
    expect(typeof stepSentence).toBe("function");
  });
});

describe("links in a reply", () => {
  function show(text: string) {
    act(() => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(ConversationLog, {
            snapshot: snap([user("u1", "hi"), reply("a1", text)]),
          }),
        }),
      );
    });
  }

  it("inline links show a focus ring and stay inline", () => {
    act(() => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(MessageText, { format: "reply", text: "See [tasks](/tasks)." }),
        }),
      );
    });
    const a = container.querySelector("a")!;
    expect(a.className).toContain("focus-visible:ring-2");
    // Padding on an inline box overlaps the next line and gives no real target: not used.
    expect(a.className).not.toMatch(/\bp[yb t]?-/);
  });

  it("every link is also offered as a full-width 44px row under the reply", () => {
    show("See [tasks](/tasks) and [the guide](https://example.com/g). Again [tasks](/tasks).");
    const rows = [...container.querySelectorAll('[data-testid="reply-links"] a')];
    expect(rows.map((a) => a.textContent!.trim())).toEqual([
      "tasks",
      "the guide(opens in a new tab)",
    ]);
    for (const a of rows) {
      expect(a.className).toContain("min-h-11");
      expect(a.className).toContain("w-full");
      expect(a.className).toContain("focus-visible:ring-2");
    }
    expect(rows[1].getAttribute("rel")).toBe("noopener noreferrer");
    expect(rows[1].getAttribute("target")).toBe("_blank");
    expect(container.querySelector('[data-testid="reply-links"]')!.getAttribute("aria-label")).toBe(
      en.assistant.replyLinks,
    );
  });

  it("a reply without links has no list, and an unsafe address never becomes a row", () => {
    show("Nothing to open. [bad](javascript:alert(1))");
    expect(container.querySelector('[data-testid="reply-links"]')).toBeNull();
  });
});

describe("repeated and undo announcements", () => {
  it("two identical replies in a row are both announced (the text node changes)", () => {
    render(snap([]));
    render(snap([user("u1", "a"), reply("a1", "Done.")]));
    const first = announcer().textContent;
    render(snap([user("u1", "a"), reply("a1", "Done."), user("u2", "b"), reply("a2", "Done.")]));
    expect(spoken()).toBe("Done.");
    expect(announcer().textContent).not.toBe(first);
  });

  function withUndo(state: "available" | "done" | "failed" | "unavailable", undoError?: string) {
    return snap([
      user("u1", "x"),
      {
        id: "a1",
        role: "assistant",
        kind: "text",
        text: "Marked it.",
        steps: [{ id: "s1", tool: "complete_task", status: "done", undo: state, undoError }],
      },
    ]);
  }

  it("the result of Undo is spoken, and Undo already done at open is not", () => {
    render(withUndo("done"));
    expect(spoken()).toBe("");
    render(withUndo("available"));
    render(withUndo("done"));
    expect(spoken()).toBe(en.assistant.undo.done);
  });

  it("a failed or refused Undo is spoken with its own sentence", () => {
    render(withUndo("available"));
    render(withUndo("failed"));
    expect(spoken()).toBe(en.assistant.undo.failed);
    render(withUndo("unavailable", "undoUnavailable"));
    expect(spoken()).toBe(en.errors.undoUnavailable);
  });

  it("the Undo texts are not live regions of their own (one voice only)", () => {
    render(withUndo("done"));
    expect(container.querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(1);
  });
});
