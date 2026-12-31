"use client";

import { useState, useSyncExternalStore } from "react";
import { ConversationController, type ChatSnapshot } from "@/lib/assistant/conversation";
import { useAssistant } from "./assistant-provider";

/**
 * The shared conversation (AI-10). The controller is created the first time the window opens
 * and parked in the provider, so closing the window or changing page keeps the chat.
 */
export function useChat(): { snapshot: ChatSnapshot; controller: ConversationController } {
  const { getChat, getGardenId, getRole, refreshPage } = useAssistant();
  const [controller] = useState(() =>
    getChat(
      () => new ConversationController({ getGardenId, getRole, onGardenChanged: refreshPage }),
    ),
  );
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  return { snapshot, controller };
}
