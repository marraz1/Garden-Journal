"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskFormDialog } from "@/components/tasks/task-form-dialog";
import type { TaskTargets } from "@/lib/queries/tasks";

/** "+ New" on the object page: opens the task form with the object pre-linked. */
export function ObjectNewTask({
  gardenId,
  objectId,
  targets,
}: {
  gardenId: string;
  objectId: string;
  targets: TaskTargets;
}) {
  const t = useTranslations("objectPage");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="touch" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden />
        {t("newTask")}
      </Button>
      {open && (
        <TaskFormDialog
          gardenId={gardenId}
          objectId={objectId}
          targets={targets}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
