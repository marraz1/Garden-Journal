"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { importCarePlan } from "@/actions/care-plan-import";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { formatCareDate } from "@/lib/care/format";
import {
  MAX_IMPORT_BYTES,
  parsePlanExport,
  type PlanExport,
  type PlanImportError,
} from "@/lib/care/plan-export";
import { describeRecurrence } from "@/lib/recurrence";

export type ImportGarden = { id: string; name: string };

type Load =
  | { state: "idle" | "reading" }
  | { state: "error"; error: PlanImportError | "generic" }
  | { state: "ready"; plan: PlanExport };

/**
 * "Import a plan from the demo": pick a garden you can edit, choose the JSON file
 * exported from the demo page, review the tasks, confirm. The file is read in the
 * browser (size capped BEFORE parsing) and checked with the same code the server
 * runs; the server action validates it again and is the only authority.
 */
export function CarePlanImportSheet({
  gardens,
  defaultGardenId,
}: {
  /** Gardens where the user may edit content (editor or owner). */
  gardens: ImportGarden[];
  defaultGardenId: string;
}) {
  const t = useTranslations("carePlan");
  const tTypes = useTranslations("tasks");
  const tRec = useTranslations("tasks.recurrence");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const fileId = useId();
  const gardenSelectId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [raw, setRaw] = useState<string | null>(null);
  const [gardenId, setGardenId] = useState(
    gardens.some((g) => g.id === defaultGardenId) ? defaultGardenId : (gardens[0]?.id ?? ""),
  );
  const [pending, startTransition] = useTransition();

  function reset() {
    setLoad({ state: "idle" });
    setRaw(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    // Cap first: File.text() would read the whole file into memory.
    if (file.size > MAX_IMPORT_BYTES) {
      setLoad({ state: "error", error: "importTooLarge" });
      return;
    }
    setLoad({ state: "reading" });
    try {
      const text = await file.text();
      const parsed = await parsePlanExport(text);
      if (!parsed.ok) {
        setLoad({ state: "error", error: parsed.error });
        return;
      }
      setRaw(text);
      setLoad({ state: "ready", plan: parsed.plan });
    } catch {
      setLoad({ state: "error", error: "generic" });
    }
  }

  function confirm() {
    if (raw === null || load.state !== "ready") return;
    startTransition(async () => {
      const result = await importCarePlan(gardenId, raw, locale);
      if (!result.ok) {
        toast.error(tErr(result.error as "generic"));
        return;
      }
      if (result.data.created > 0) toast.success(t("importDone", { count: result.data.created }));
      if (result.data.alreadyAdded > 0) {
        toast.message(t("alreadyAdded", { count: result.data.alreadyAdded }));
      }
      setOpen(false);
      reset();
    });
  }

  if (gardens.length === 0) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="touch" className="w-full sm:w-auto">
          <FileUp aria-hidden />
          {t("importOpen")}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[90dvh] sm:mx-auto sm:max-w-xl sm:rounded-t-2xl">
        <SheetHeader>
          <SheetTitle className="text-lg">{t("importTitle")}</SheetTitle>
          <SheetDescription>{t("importDescription")}</SheetDescription>
        </SheetHeader>

        <div
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4"
          aria-busy={load.state === "reading"}
        >
          {gardens.length > 1 && (
            <div className="flex flex-col gap-1">
              <label htmlFor={gardenSelectId} className="text-base font-medium">
                {t("importTargetLabel")}
              </label>
              <select
                id={gardenSelectId}
                value={gardenId}
                onChange={(e) => setGardenId(e.target.value)}
                className="h-11 rounded-lg border border-input bg-background px-3 text-base"
              >
                {gardens.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label htmlFor={fileId} className="text-base font-medium">
              {t("importFileLabel")}
            </label>
            <input
              ref={fileRef}
              id={fileId}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void onFile(e.target.files?.[0])}
              className="min-h-11 text-base file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-input file:bg-background file:px-3 file:text-base"
            />
          </div>

          {load.state === "reading" && (
            <div className="flex flex-col gap-3" role="status" aria-label={t("importChecking")}>
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          )}

          {load.state === "error" && (
            <p role="alert" className="text-base text-destructive">
              {tErr(load.error as "generic")}
            </p>
          )}

          {load.state === "ready" && (
            <div className="flex flex-col gap-2 pb-2">
              <p role="status" className="text-base font-semibold">
                {t("importPreview", { count: load.plan.tasks.length })}
              </p>
              <ul className="flex flex-col gap-2">
                {load.plan.tasks.map((task, i) => {
                  const typeKey =
                    `type${task.type.charAt(0).toUpperCase()}${task.type.slice(1)}` as "typeOther";
                  const rec = task.recurrence ? describeRecurrence(task.recurrence) : null;
                  return (
                    <li key={i} className="rounded-xl border border-border/70 bg-card p-3">
                      <span className="block text-base font-medium break-words">{task.title}</span>
                      <span className="block text-base text-muted-foreground">
                        {tTypes(typeKey)} · {formatCareDate(task.dueDate, locale)}
                        {task.plant &&
                          ` · ${task.plant.variety ? `${task.plant.name} · ${task.plant.variety}` : task.plant.name}`}
                        {rec && ` · ${tRec(rec.key as "dailyEvery", rec.values)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <SheetFooter>
          {load.state === "ready" && (
            <Button size="touch" onClick={confirm} disabled={pending}>
              {pending ? t("importAdding") : t("importConfirm", { count: load.plan.tasks.length })}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
