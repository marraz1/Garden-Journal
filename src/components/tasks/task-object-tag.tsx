"use client";

import { useTranslations } from "next-intl";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import type { TaskTag } from "@/lib/task-tag";

/** Icon + name of the object a task belongs to (the kind label when unnamed). */
export function TaskObjectTag({ tag }: { tag: TaskTag }) {
  const tKind = useTranslations("objectKinds");
  const def = OBJECT_CATALOG[tag.kind];
  const Icon = def.icon;
  return (
    <p
      data-testid="task-object-tag"
      className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-base text-foreground"
    >
      <Icon className="size-4 shrink-0" style={{ color: def.colorVar }} aria-hidden />
      <span className="truncate">{tag.name ?? tKind(tag.kind)}</span>
    </p>
  );
}
