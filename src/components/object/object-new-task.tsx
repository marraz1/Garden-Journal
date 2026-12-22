"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskFormDialog } from "@/components/tasks/task-form-dialog";

/** "+ New" on the object page: opens the task form with the object pre-linked. */
export function ObjectNewTask({ gardenId, objectId }: { gardenId: string; objectId: string }) {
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
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
