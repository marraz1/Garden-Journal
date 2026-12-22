import type { ObjectKind } from "@/db/schema";

/** What a task is attached to, as shown on its row: the object's kind (icon) and name. */
export interface TaskTag {
  kind: ObjectKind;
  /** Null when there is nothing to name it by; the UI then shows the kind label. */
  name: string | null;
}

export interface TaskTagSources {
  /** The linked map object (V2). */
  objectKind: ObjectKind | null;
  objectName: string | null;
  objectCatalogName: string | null;
  /** Legacy V1 links, from before tasks could point at any object. */
  bedName: string | null;
  plantName: string | null;
}

/**
 * One tag per task. The map object wins; tasks created before V2 only have a bed
 * or a plant, which still display as a "bed" / "plant" tag so nothing disappears.
 */
export function resolveTaskTag(s: TaskTagSources): TaskTag | null {
  if (s.objectKind) return { kind: s.objectKind, name: s.objectName ?? s.objectCatalogName };
  if (s.bedName) return { kind: "bed", name: s.bedName };
  if (s.plantName) return { kind: "plant", name: s.plantName };
  return null;
}
