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
    expect(announcer().textContent).toBe("");
  });

  it("nothing is announced while the turn runs, then the answer once as plain text", () => {
    render(snap([]));
    render(snap([user("u1", "hi")], true));
    expect(announcer().textContent).toBe("");
    render(
      snap([user("u1", "hi"), reply("a1", "Water the **tomatoes** and see [tasks](/tasks).")]),
    );
    expect(announcer().textContent).toBe("Water the tomatoes and see tasks.");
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
    expect(announcer().textContent).toBe(lt.assistant.stopped);
    render(
      snap([
        user("u1", "hi"),
        { id: "a2", role: "assistant", kind: "error", error: "keyRejected", steps: [] },
      ]),
      "en",
    );
    expect(announcer().textContent).toBe(en.assistant.chatError.keyRejected);
  });

  it("a long reply is cut for the live region, not read in full", () => {
    render(snap([]));
    render(snap([user("u1", "hi"), reply("a1", "word ".repeat(400))]));
    expect(announcer().textContent!.length).toBeLessThan(700);
    expect(announcer().textContent).toMatch(/…$/);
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
  it("have a padded tap area and a visible focus ring", () => {
    act(() => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          children: createElement(MessageText, {
            format: "reply",
            text: "See [tasks](/tasks) or [docs](https://example.com/x).",
          }),
        }),
      );
    });
    const links = [...container.querySelectorAll("a")];
    expect(links).toHaveLength(2);
    for (const a of links) {
      expect(a.className).toContain("py-3.5");
      expect(a.className).toContain("focus-visible:ring-2");
    }
    expect(links[1].getAttribute("rel")).toBe("noopener noreferrer");
  });
});
