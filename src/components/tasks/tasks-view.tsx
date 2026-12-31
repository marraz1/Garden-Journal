"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarDays, List, Plus } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { deleteTask } from "@/actions/tasks";
import { Button } from "@/components/ui/button";
import { bucketForDueDate, type DueBucket } from "@/lib/dates";
import { useQuickAddDialog } from "@/hooks/use-quick-add";
import { HIGHLIGHT_MS, takeNewTasks } from "@/lib/new-task-highlight";
import type { TaskRow as Task } from "@/lib/queries/tasks";
import { TaskRow } from "./task-row";
import { TaskCalendar } from "./task-calendar";
import { TaskFormDialog } from "./task-form-dialog";

const BUCKET_ORDER: DueBucket[] = ["overdue", "today", "thisWeek", "later"];

export function TasksView({
  gardenId,
  tasks,
  today,
  canEdit,
}: {
  gardenId: string;
  tasks: Task[];
  today: string;
  canEdit: boolean;
}) {
  const t = useTranslations("tasks");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [view, setView] = useState<"list" | "calendar">("list");
  const [selectedDate, setSelectedDate] = useState(today);
  const [editing, setEditing] = useState<Task | undefined>(undefined);
  const quickAdd = useQuickAddDialog(canEdit);

  // AI-20: tasks the assistant just saved are highlighted for a moment. The ids come from the chat
  // (sessionStorage) and are read once; the highlight fades by itself.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const ids = takeNewTasks();
    if (ids.size === 0) return;
    // Reading browser storage is an external system, so this is an effect, not render-time state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFresh(ids);
    const first = tasks.find((task) => ids.has(task.id));
    if (first) {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      document
        .querySelector(`[data-task-id="${first.id}"]`)
        ?.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
    }
    const timer = window.setTimeout(() => setFresh(new Set()), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
    // Mount only: the ids are consumed once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grouped = useMemo(() => {
    const groups: Record<DueBucket, Task[]> = {
      overdue: [],
      today: [],
      thisWeek: [],
      later: [],
    };
    for (const task of tasks) {
      if (task.status === "done") continue;
      groups[bucketForDueDate(task.dueDate, today)].push(task);
    }
    return groups;
  }, [tasks, today]);

  const dayTasks = useMemo(
    () => tasks.filter((task) => task.dueDate === selectedDate),
    [tasks, selectedDate],
  );

  function remove(task: Task) {
    startTransition(async () => {
      const result = await deleteTask(task.id);
      if (!result.ok) {
        toast.error(tErr(result.error));
        return;
      }
      router.refresh();
    });
  }

  function edit(task: Task) {
    setEditing(task);
    quickAdd.setOpen(true);
  }

  const listProps = { canEdit, locale, onEdit: edit, onDelete: remove };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>

        {canEdit && (
          <Button
            size="touch"
            onClick={() => {
              setEditing(undefined);
              quickAdd.setOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden />
            {t("new")}
          </Button>
        )}
      </div>

      <div
        className="flex w-full rounded-xl bg-muted p-1"
        role="tablist"
        aria-label={t("viewSwitch")}
      >
        <Button
          variant={view === "list" ? "secondary" : "ghost"}
          size="touch"
          role="tab"
          aria-selected={view === "list"}
          onClick={() => setView("list")}
          className="flex-1"
        >
          <List className="size-4" aria-hidden />
          {t("listView")}
        </Button>
        <Button
          variant={view === "calendar" ? "secondary" : "ghost"}
          size="touch"
          role="tab"
          aria-selected={view === "calendar"}
          onClick={() => setView("calendar")}
          className="flex-1"
        >
          <CalendarDays className="size-4" aria-hidden />
          {t("calendarView")}
        </Button>
      </div>

      {view === "list" ? (
        <div className="flex flex-col gap-6">
          {BUCKET_ORDER.every((bucket) => grouped[bucket].length === 0) && (
            <p className="py-10 text-center text-muted-foreground">{t("empty")}</p>
          )}

          {BUCKET_ORDER.map((bucket) =>
            grouped[bucket].length === 0 ? null : (
              <section key={bucket} className="flex flex-col gap-2">
                <h2
                  className={`text-base font-semibold tracking-wide uppercase ${
                    bucket === "overdue" ? "text-destructive" : "text-muted-foreground"
                  }`}
                >
                  {t(bucket)}
                </h2>
                <ul className="flex flex-col gap-2">
                  {grouped[bucket].map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      highlight={fresh.has(task.id)}
                      {...listProps}
                    />
                  ))}
                </ul>
              </section>
            ),
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <TaskCalendar
            tasks={tasks}
            today={today}
            locale={locale}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
          />

          {dayTasks.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">{t("empty")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {dayTasks.map((task) => (
                <TaskRow key={task.id} task={task} highlight={fresh.has(task.id)} {...listProps} />
              ))}
            </ul>
          )}
        </div>
      )}

      <TaskFormDialog
        key={editing?.id ?? "new"}
        gardenId={gardenId}
        task={editing}
        open={quickAdd.open}
        onOpenChange={quickAdd.setOpen}
      />
    </div>
  );
}
