"use client";

import { useEffect, useState, type ComponentType } from "react";
import { useAssistant } from "./assistant-provider";

/**
 * Mounts the window once the user has opened it for the first time and keeps it
 * mounted afterwards (so Radix can play the close animation).
 *
 * Until then the window's code is not requested. A plain dynamic `import()` in
 * an effect is used rather than `next/dynamic`: with the latter Next lists the
 * chunk in the server-rendered HTML (a `<script>` for every page), which would
 * fetch it on a normal page load.
 */
export function AssistantWindowHost() {
  const { hasOpened } = useAssistant();
  const [Window, setWindow] = useState<ComponentType | null>(null);

  useEffect(() => {
    if (!hasOpened || Window) return;
    let cancelled = false;
    import("./assistant-window").then((m) => {
      if (!cancelled) setWindow(() => m.default);
    });
    return () => {
      cancelled = true;
    };
  }, [hasOpened, Window]);

  return Window ? <Window /> : null;
}
