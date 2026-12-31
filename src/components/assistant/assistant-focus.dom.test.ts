// @vitest-environment jsdom
/* eslint-disable react/no-children-prop */
import { act, createElement, Fragment, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import { SETUP_STORAGE_KEY } from "@/lib/assistant/ai-storage";
import { ConversationController, type ChatSnapshot } from "@/lib/assistant/conversation";
import type { CarePlanSuggestion } from "@/lib/care/app-plan";
import { AssistantProvider, resetAssistantChatStore, useAssistant } from "./assistant-provider";
import { AssistantWindowHost } from "./assistant-window-host";
import { ChatButton } from "./chat-button";

/** AI-24: after Undo and after Add on the care plan card, keyboard focus must not fall to <body>. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let container: HTMLDivElement;
let root: Root;
let controller: ConversationController;
const undo = vi.fn(async () => {});
const answerReview = vi.fn(async () => {});

const plan: CarePlanSuggestion = {
  planVersion: "v1",
  today: "2027-01-15",
  matchedPlants: 1,
  tasks: [
    {
      proposalId: "r1@p1@2027-03-01",
      plantId: "p1",
      plantLabel: "Apple tree",
      type: "pruning",
      title: "Prune the tree",
      dueDate: "2027-03-01",
      windowEnd: "2027-03-31",
      recurrence: null,
      recurrenceEndsAt: null,
      notice: null,
      source: { title: "LAMMC", url: "https://example.org/lammc" },
    },
  ],
};

function snapshot(kind: "undo" | "review"): ChatSnapshot {
  return {
    messages: [
      { id: "u1", role: "user", text: "do it" },
      {
        id: "a1",
        role: "assistant",
        kind: "text",
        text: "Done.",
        steps:
          kind === "undo"
            ? [{ id: "s1", tool: "complete_task", status: "done", undo: "available" }]
            : [],
      },
    ],
    busy: false,
    steps: [],
    pending:
      kind === "review"
        ? {
            id: "c1",
            items: [],
            forced: null,
            needsExpand: false,
            reviewable: true,
            review: {
              plan,
              filters: undefined,
              editable: true,
              rebuilt: false,
              keep: null,
              checking: false,
              error: null,
            },
          }
        : null,
  };
}

function Seed({ kind }: { kind: "undo" | "review" }) {
  const { getChat } = useAssistant();
  useState(() =>
    getChat((deps) => {
      controller = new ConversationController(deps);
      vi.spyOn(controller, "getSnapshot").mockReturnValue(snapshot(kind));
      controller.undo = undo;
      controller.answerReview = answerReview;
      return controller;
    }),
  );
  return null;
}

const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));

async function open(kind: "undo" | "review") {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "Europe/Vilnius",
        children: createElement(AssistantProvider, {
          gardenId: "g1",
          role: "editor",
          children: createElement(
            Fragment,
            null,
            createElement(Seed, { kind }),
            createElement(ChatButton, { hasActiveGarden: true }),
            createElement(AssistantWindowHost),
          ),
        }),
      }),
    );
  });
  act(() => q("assistant-button")!.click());
  for (let i = 0; i < 40 && !q("assistant-input"); i++) await settle();
}

beforeEach(() => {
  resetAssistantChatStore();
  window.matchMedia = ((query: string) => ({
    matches: query.includes("768"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  localStorage.setItem(
    SETUP_STORAGE_KEY,
    JSON.stringify({
      providerId: "otari",
      providerName: "Otari",
      router: "https://api.otari.ai/api/v1",
      model: "m",
      key: "test-not-a-key",
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  resetAssistantChatStore();
  localStorage.clear();
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  undo.mockClear();
  answerReview.mockClear();
});

describe("focus after the control that had it goes away (AI-24)", () => {
  it("pressing Undo keeps focus in the window, on the message box", async () => {
    await open("undo");
    const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === en.assistant.undo.button,
    )!;
    act(() => button.focus());
    act(() => button.click());
    expect(undo).toHaveBeenCalledWith("s1");
    expect(document.activeElement).toBe(q("assistant-input"));
  });

  it("pressing Add on the care plan card keeps focus in the window", async () => {
    await open("review");
    const add = q("plan-add") as HTMLButtonElement;
    act(() => add.focus());
    act(() => add.click());
    expect(answerReview).toHaveBeenCalledWith("c1", ["r1@p1@2027-03-01"]);
    expect(document.activeElement).toBe(q("assistant-input"));
    expect(document.activeElement).not.toBe(document.body);
  });
});
