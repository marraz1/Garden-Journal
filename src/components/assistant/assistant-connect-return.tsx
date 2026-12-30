"use client";

import { useEffect } from "react";
import { browserConnectDeps, finishConnect, hasPendingConnect } from "@/lib/assistant/ai-connect";
import { useAssistant } from "./assistant-provider";
import { setConnectOutcome } from "./ai-connect-outcome";

/**
 * Mounted in the app shell on every page, because the provider sends the user back to
 * whichever page they started from and the window (loaded on first open) is not there
 * yet. Does nothing unless this tab started a sign-in; otherwise it completes it, cleans
 * the one-time code out of the address and opens the window: ready to chat when it worked,
 * the setup screen with the reason when it did not.
 */
export function AssistantConnectReturn() {
  const { setOpen } = useAssistant();
  useEffect(() => {
    try {
      if (!hasPendingConnect(sessionStorage)) return;
    } catch {
      return; // storage blocked: no sign-in could have been started
    }
    void finishConnect(browserConnectDeps()).then((result) => {
      if (!result) return;
      setConnectOutcome(result);
      setOpen(true);
    });
  }, [setOpen]);
  return null;
}
