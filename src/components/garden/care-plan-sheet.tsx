"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Sprout } from "lucide-react";
import { toast } from "sonner";
import { acceptCarePlan, suggestCarePlan } from "@/actions/care-plan";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import type { CarePlanSuggestion, SuggestedTask } from "@/lib/care/app-plan";
import { formatCareDate } from "@/lib/care/format";
import { describeRecurrence } from "@/lib/recurrence";

type Load =
  | { state: "idle" | "loading" }
  | { state: "error"; error: string }
  | { state: "ready"; plan: CarePlanSuggestion };

/**
 * "Suggest a care plan": previews what the care rules propose for the garden's
 * plants (read-only, viewers included) and lets editors add the ticked ones.
 * The server recomputes and verifies the plan on accept, so nothing here is trusted.
 */
export function CarePlanSheet({ gardenId, canEdit }: { gardenId: string; canEdit: boolean }) {
  const t = useTranslations("carePlan");
  const tTypes = useTranslations("tasks");
  const tRec = useTranslations("tasks.recurrence");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const fetchPlan = useCallback(
    async (keep?: ReadonlySet<string>) => {
      setLoad({ state: "loading" });
      try {
        const result = await suggestCarePlan(gardenId, locale);
        if (!result.ok) {
          setLoad({ state: "error", error: result.error });
          return;
        }
        // Fresh open: everything ticked. After a stale refresh: keep the user's
        // ticks for proposals that still exist.
        const all = result.data.tasks.map((x) => x.proposalId);
        setPicked(new Set(keep ? all.filter((id) => keep.has(id)) : all));
        setLoad({ state: "ready", plan: result.data });
      } catch {
        setLoad({ state: "error", error: "generic" });
      }
    },
    [gardenId, locale],
  );

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) void fetchPlan();
    else setLoad({ state: "idle" });
  }

  const groups = useMemo(() => {
    if (load.state !== "ready") return [];
    const byPlant = new Map<string, { label: string; tasks: SuggestedTask[] }>();
    for (const task of load.plan.tasks) {
      const g = byPlant.get(task.plantId) ?? { label: task.plantLabel, tasks: [] };
      g.tasks.push(task);
      byPlant.set(task.plantId, g);
    }
    return [...byPlant.entries()];
  }, [load]);

  const date = (iso: string) => formatCareDate(iso, locale);

  function toggle(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function accept() {
    if (load.state !== "ready") return;
    const planVersion = load.plan.planVersion;
    startTransition(async () => {
      const result = await acceptCarePlan(gardenId, {
        planVersion,
        proposalIds: [...picked],
        locale,
      });
      if (!result.ok) {
        toast.error(tErr(result.error as "generic"));
        // A stale plan is fixed by looking again.
        if (result.error === "planStale") void fetchPlan(picked);
        return;
      }
      if (result.data.created > 0) toast.success(t("added", { count: result.data.created }));
      if (result.data.alreadyAdded > 0) {
        toast.message(t("alreadyAdded", { count: result.data.alreadyAdded }));
      }
      setOpen(false);
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="touch" className="w-full sm:w-auto">
          <Sprout aria-hidden />
          {t("open")}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[90dvh] sm:mx-auto sm:max-w-xl sm:rounded-t-2xl">
        <SheetHeader>
          <SheetTitle className="text-lg">{t("title")}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4" aria-busy={load.state === "loading"}>
          {(load.state === "idle" || load.state === "loading") && (
            <div className="flex flex-col gap-3" role="status" aria-label={t("loading")}>
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          )}

          {load.state === "error" && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-base text-destructive">
                {load.error === "generic" ? t("loadFailed") : tErr(load.error as "generic")}
              </p>
              <Button variant="outline" size="touch" onClick={() => void fetchPlan()}>
                {t("retry")}
              </Button>
            </div>
          )}

          {load.state === "ready" && load.plan.tasks.length === 0 && (
            <p className="py-4 text-base text-muted-foreground">
              {load.plan.matchedPlants === 0 ? t("emptyNoPlants") : t("emptyDormant")}
            </p>
          )}

          {load.state === "ready" && load.plan.tasks.length > 0 && (
            <div className="flex flex-col gap-4 pb-2">
              {groups.map(([plantId, group]) => (
                <section key={plantId} aria-labelledby={`care-${plantId}`}>
                  <h3 id={`care-${plantId}`} className="mb-1 text-base font-semibold">
                    {group.label}
                  </h3>
                  <ul className="flex flex-col gap-2">
                    {group.tasks.map((task) => {
                      const typeKey =
                        `type${task.type.charAt(0).toUpperCase()}${task.type.slice(1)}` as "typeOther";
                      const rec = task.recurrence ? describeRecurrence(task.recurrence) : null;
                      return (
                        <li
                          key={task.proposalId}
                          className="rounded-xl border border-border/70 bg-card p-3"
                        >
                          <label className="flex min-h-11 cursor-pointer items-start gap-3">
                            <Checkbox
                              className="mt-1"
                              checked={picked.has(task.proposalId)}
                              disabled={!canEdit}
                              onCheckedChange={(v) => toggle(task.proposalId, v === true)}
                              aria-label={t("selectTask", { title: task.title })}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-base font-medium break-words">
                                {task.title}
                              </span>
                              <span className="block text-base text-muted-foreground">
                                {tTypes(typeKey)} · {t("dueFrom", { date: date(task.dueDate) })}{" "}
                                {task.windowEnd !== task.dueDate &&
                                  t("until", { date: date(task.windowEnd) })}
                                {rec && ` · ${tRec(rec.key as "dailyEvery", rec.values)}`}
                              </span>
                            </span>
                          </label>
                          {task.notice && (
                            <p className="mt-1 rounded-lg bg-harvest/10 p-2 text-base text-foreground">
                              {task.notice}
                            </p>
                          )}
                          <a
                            href={task.source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 flex min-h-11 items-center gap-1.5 text-base text-primary underline-offset-4 hover:underline"
                          >
                            <ExternalLink className="size-4 shrink-0" aria-hidden />
                            <span className="min-w-0 break-words">
                              {t("source", { title: task.source.title })}
                            </span>
                            <span className="sr-only">{t("sourceOpen")}</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>

        <SheetFooter>
          {!canEdit && <p className="text-base text-muted-foreground">{t("viewerNote")}</p>}
          {canEdit && load.state === "ready" && load.plan.tasks.length > 0 && (
            <Button size="touch" onClick={accept} disabled={pending || picked.size === 0}>
              {pending ? t("adding") : t("addSelected", { count: picked.size })}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
