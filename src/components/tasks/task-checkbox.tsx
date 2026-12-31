"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { completeTask, reopenTask } from "@/actions/tasks";
import { Checkbox } from "@/components/ui/checkbox";

/**
 * One tap marks a task done — no confirmation dialog, per the design spec. The
 * undo lives in the toast instead, which also removes any spawned occurrence.
 */
export function TaskCheckbox({
  taskId,
  defaultChecked = false,
  readOnly = false,
}: {
  taskId: string;
  defaultChecked?: boolean;
  readOnly?: boolean;
}) {
  const t = useTranslations("tasks");
  const tErr = useTranslations("errors");
  const [pending, startTransition] = useTransition();
  // The occurrence the last completion spawned, so unchecking by hand removes it too.
  const spawnedRef = useRef<string | null>(null);
  const [checked, setChecked] = useOptimistic(defaultChecked);

  function onCheckedChange(next: boolean) {
    startTransition(async () => {
      setChecked(next);

      if (!next) {
        const spawned = spawnedRef.current ?? undefined;
        spawnedRef.current = null;
        const result = await reopenTask(taskId, spawned);
        if (!result.ok) toast.error(tErr(result.error));
        return;
      }

      const result = await completeTask(taskId);
      if (!result.ok) {
        toast.error(tErr(result.error));
        return;
      }

      spawnedRef.current = result.data.spawnedId;
      toast.success(t("done"), {
        description: result.data.nextDate
          ? t("nextOccurrence", { date: result.data.nextDate })
          : undefined,
        action: {
          label: t("undo"),
          onClick: () => {
            startTransition(async () => {
              setChecked(false);
              spawnedRef.current = null;
              await reopenTask(taskId, result.data.spawnedId ?? undefined);
            });
          },
        },
      });
    });
  }

  return (
    <Checkbox
      checked={checked}
      // Disabled while a request is in flight: a double tap must not complete and then reopen.
      disabled={readOnly || pending}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      aria-label={t("markDone")}
      // Enlarged hit area: the control is 20px; the -inset-3.5 overlay (3.5 * 4 = 14px a side) makes the tap target 46px.
      className="relative size-5 shrink-0 before:absolute before:-inset-3.5 before:content-[''] after:-inset-3.5"
    />
  );
}
