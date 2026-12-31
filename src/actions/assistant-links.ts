"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { beds, gardenObjects, gardens, tasks, type ObjectKind } from "@/db/schema";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireGardenAccess } from "@/lib/guards";
import { can } from "@/lib/permissions";
import { localizedPath } from "@/i18n/paths";
import { isObjectKind } from "@/lib/garden-objects";
import { isDrawKind } from "@/lib/plan/draw";
import { isQuickMarkKind } from "@/lib/plan/quick-mark";
import { parsePendingAdd, pendingAddHref } from "@/lib/plan/pending-add";

/**
 * Backs the assistant tool `open_page` (AI-17, #343): a link to a task, a bed or object page, or
 * the plan. Read only: nothing is saved. The garden is the chat's active garden, never the model's
 * choice, and a record has to belong to it, so a link never points at another garden's data.
 *
 * `path` is a complete in-app path with the locale prefix (`/en/...`; Lithuanian is unprefixed).
 * The reply renderer (safe-markdown `classifyHref`) turns it into a client-side navigation, which
 * keeps the chat open and its conversation intact (the provider lives in the app layout).
 */
export type AssistantLinkTarget = "task" | "object" | "bed" | "plan";

export interface AssistantLink {
  target: AssistantLinkTarget;
  /** Ready to put in a markdown link: `[text](path)`. */
  path: string;
  /** The record's own title, for the link text; null for the plan. */
  title: string | null;
  /**
   * Only for a plan link that asked for an object type: false when this garden's plan cannot be
   * armed (a garden without a boundary keeps the old grid plan, which ignores `?add=`). The path is
   * then the plain plan and `note` tells the model what to say instead.
   */
  canMarkOnPlan?: boolean;
  note?: string;
}

const GRID_PLAN_NOTE =
  "This garden uses the grid plan, which cannot open ready to mark an object. The link only opens the plan. Tell the user to add the object from the plan's own add menu (the add button), and do not promise that the plan opens ready to mark it.";

/** Kinds the plan can be armed with: the ones the editor marks with a tap or draws. */
function isPlanMarkKind(kind: unknown): kind is ObjectKind {
  return (
    isObjectKind(kind) &&
    parsePendingAdd(kind) !== null &&
    (isQuickMarkKind(kind) || isDrawKind(kind))
  );
}

export async function openPageForAssistant(
  gardenId: string,
  input: unknown,
  locale?: string,
): Promise<ActionResult<AssistantLink>> {
  return withAction<AssistantLink>(async () => {
    if (typeof gardenId !== "string" || gardenId.length === 0) return fail("notFound");
    const { role } = await requireGardenAccess(gardenId, "view");

    const args = (typeof input === "object" && input !== null ? input : {}) as Record<
      string,
      unknown
    >;
    const lang = locale === "en" ? "en" : "lt";
    const id = typeof args.id === "string" && args.id.length > 0 ? args.id : null;

    switch (args.target) {
      case "task": {
        if (!id) return fail("notFound");
        const [row] = await db
          .select({ title: tasks.title })
          .from(tasks)
          .where(and(eq(tasks.id, id), eq(tasks.gardenId, gardenId)))
          .limit(1);
        if (!row) return fail("notFound");
        // The task list is the page that shows a task; there is no page per task.
        return ok<AssistantLink>({
          target: "task",
          path: localizedPath(lang, "/tasks"),
          title: row.title,
        });
      }
      case "object": {
        if (!id) return fail("notFound");
        const [row] = await db
          .select({ name: gardenObjects.name })
          .from(gardenObjects)
          .where(and(eq(gardenObjects.id, id), eq(gardenObjects.gardenId, gardenId)))
          .limit(1);
        if (!row) return fail("notFound");
        return ok<AssistantLink>({
          target: "object",
          path: localizedPath(lang, `/objects/${encodeURIComponent(id)}`),
          title: row.name,
        });
      }
      case "bed": {
        if (!id) return fail("notFound");
        const [row] = await db
          .select({ name: beds.name, objectId: beds.objectId })
          .from(beds)
          .where(and(eq(beds.id, id), eq(beds.gardenId, gardenId)))
          .limit(1);
        if (!row) return fail("notFound");
        // A bed of the map lives on its object page; the bed page redirects there anyway.
        const path = row.objectId
          ? `/objects/${encodeURIComponent(row.objectId)}`
          : `/beds/${encodeURIComponent(id)}`;
        return ok<AssistantLink>({
          target: "bed",
          path: localizedPath(lang, path),
          title: row.name,
        });
      }
      case "plan": {
        if (args.addKind === undefined || args.addKind === null) {
          return ok<AssistantLink>({
            target: "plan",
            path: localizedPath(lang, "/plan"),
            title: null,
          });
        }
        // Marking changes the garden, so it is for editors; a viewer would get a link that does nothing.
        if (!can(role, "editContent")) return fail("forbidden");
        if (!isPlanMarkKind(args.addKind)) return fail("objectInvalid");
        const [garden] = await db
          .select({ boundary: gardens.boundary })
          .from(gardens)
          .where(eq(gardens.id, gardenId))
          .limit(1);
        if (!garden) return fail("notFound");
        // Only the map plan reads `?add=` (PlanPendingAdd); the V1 grid plan has no boundary.
        if (!garden.boundary) {
          return ok<AssistantLink>({
            target: "plan",
            path: localizedPath(lang, "/plan"),
            title: null,
            canMarkOnPlan: false,
            note: GRID_PLAN_NOTE,
          });
        }
        return ok<AssistantLink>({
          target: "plan",
          path: localizedPath(lang, pendingAddHref(args.addKind)),
          title: null,
          canMarkOnPlan: true,
        });
      }
      default:
        return fail("notFound");
    }
  });
}
