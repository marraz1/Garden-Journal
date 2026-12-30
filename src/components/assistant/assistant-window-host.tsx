"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { ASSISTANT_WINDOW_ATTR } from "@/lib/assistant-button";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAssistant } from "./assistant-provider";

type WindowModule = { default: ComponentType };
type Status = "idle" | "loading" | "ready" | "error";

const loadAssistantWindow = (): Promise<WindowModule> => import("./assistant-window");

/**
 * Loads the window's code on the first open and mounts it, keeping it mounted
 * afterwards (so Radix can play the close animation).
 *
 * Until the first open the code is not requested. A plain dynamic `import()` in
 * an effect is used rather than `next/dynamic`: with the latter Next lists the
 * chunk in the server-rendered HTML (a `<script>` for every page), which would
 * fetch it on a normal page load.
 *
 * While the chunk loads, and if it fails (offline, a deploy replaced the file),
 * a small panel stands in for the window: skeleton, or an error with Retry. A
 * failed load is tried again on Retry and on the next open.
 */
export function AssistantWindowHost({
  load = loadAssistantWindow,
}: {
  load?: () => Promise<WindowModule>;
}) {
  const { open } = useAssistant();
  const [Window, setWindow] = useState<ComponentType | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [attempt, setAttempt] = useState(0);
  const ready = useRef(false);

  // `status` is deliberately not a dependency: a failure must not retry by itself.
  useEffect(() => {
    if (!open || ready.current) return;
    let cancelled = false;
    setStatus("loading");
    load().then(
      (m) => {
        if (cancelled) return;
        ready.current = true;
        setWindow(() => m.default);
        setStatus("ready");
      },
      () => {
        if (!cancelled) setStatus("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, attempt, load]);

  if (Window) return <Window />;
  if (!open || status === "idle") return null;
  return <LoadingPanel error={status === "error"} onRetry={() => setAttempt((n) => n + 1)} />;
}

function LoadingPanel({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const t = useTranslations("assistant");
  const { setOpen, returnFocus } = useAssistant();

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(returnFocus);
  }, [setOpen, returnFocus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div
      {...{ [ASSISTANT_WINDOW_ATTR]: "" }}
      data-testid="assistant-loading"
      role={error ? "alert" : "status"}
      aria-busy={!error}
      className="fixed inset-x-0 bottom-0 z-50 flex min-h-44 flex-col gap-3 rounded-t-[25px] border-t border-border bg-background p-4 shadow-2xl md:inset-x-auto md:right-6 md:bottom-24 md:w-[400px] md:rounded-[25px] md:border"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="pt-2.5 text-base font-semibold">{t("windowTitle")}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon-touch"
          aria-label={t("windowClose")}
          data-testid="assistant-loading-close"
          onClick={close}
        >
          <X aria-hidden />
        </Button>
      </div>
      {error ? (
        <>
          <p className="text-base">{t("loadError")}</p>
          <Button
            type="button"
            size="touch"
            className="self-start"
            data-testid="assistant-retry"
            onClick={onRetry}
          >
            {t("retry")}
          </Button>
        </>
      ) : (
        <>
          <span className="sr-only">{t("loading")}</span>
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-10 w-1/2" />
        </>
      )}
    </div>
  );
}
