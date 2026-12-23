import { useTranslations } from "next-intl";
import { CalendarCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TaskCheckbox } from "@/components/tasks/task-checkbox";
import { TaskObjectTag } from "@/components/tasks/task-object-tag";
import type { HomeTask } from "@/lib/queries/home";

/**
 * Today's (and overdue) open tasks, each with the tag of the object it is
 * about. `today` comes from the app-zone helper, so "overdue" matches the
 * server's idea of the day, not the device's. The header is the link to the
 * task list; the checkboxes are not inside it.
 */
export function TodayTasks({
  tasks,
  today,
  canEdit,
}: {
  tasks: HomeTask[];
  today: string;
  canEdit: boolean;
}) {
  const t = useTranslations("dashboard");
  const tTasks = useTranslations("tasks");

  return (
    <section
      aria-labelledby="home-today-title"
      className="col-span-2 flex flex-col gap-1.5 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:col-span-4"
    >
      <Link
        href="/tasks"
        className="-mx-1 flex min-h-11 items-center gap-2 rounded-lg px-1 text-muted-foreground hover:text-foreground"
      >
        <CalendarCheck className="size-4" aria-hidden />
        <h2 id="home-today-title" className="text-base font-semibold tracking-wide uppercase">
          {t("todayTasks")}
        </h2>
      </Link>
      {tasks.length === 0 ? (
        <p className="py-2 text-base text-muted-foreground">{t("noTasksToday")}</p>
      ) : (
        <ul className="-mx-1 divide-y divide-border/70">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 px-1 py-2.5">
              <TaskCheckbox taskId={task.id} readOnly={!canEdit} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-medium">{task.title}</span>
                <span className="flex flex-wrap items-center gap-x-2">
                  {task.tag && <TaskObjectTag tag={task.tag} />}
                  {task.dueDate < today && (
                    <span className="mt-1 text-base font-medium text-destructive">
                      {tTasks("overdue")}
                    </span>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
