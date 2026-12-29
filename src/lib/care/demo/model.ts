/**
 * Demo garden state model (Open Agentic Web Challenge, spec §6.1, E3).
 *
 * Browser-safe on purpose: imports only `zod`, `date-fns` (via
 * `@/lib/recurrence`, `@/lib/dates`) and sibling care modules, never
 * `next/*`, drizzle, `node:*` or `process.env`, because esbuild bundles this
 * folder into the static agent site (`scripts/build-agent.mjs`).
 */
import * as z from "zod";
import {
  SAFE_ID,
  dateOnlySchema,
  recurrenceSchema,
  regionSchema,
  snapshotPlantSchema,
  taskTypeSchema,
} from "../schema";

/** Bump when the persisted shape changes AND add a step to `MIGRATIONS` in storage.ts. */
export const DEMO_STATE_VERSION = 1;

/** Date-only limits for demo data; keeps arithmetic like `+1 day` inside 4-digit years. */
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2200;
export const demoDateSchema = dateOnlySchema.refine(
  (d) => d >= `${MIN_YEAR}-01-01` && d <= `${MAX_YEAR}-12-31`,
  `date must be between ${MIN_YEAR} and ${MAX_YEAR}`,
);

export const MAX_PLANTS = 100;
export const MAX_TASKS = 1000;

const id = (what: string) =>
  z.string().regex(SAFE_ID, `${what} must be 1-64 characters of A-Z a-z 0-9 _ -`);

export const LOCALES = ["en", "lt"] as const;
export type DemoLocale = (typeof LOCALES)[number];

export const demoBedSchema = z.strictObject({
  id: id("bed id"),
  name: z.string().trim().min(1).max(80),
  sun: z.enum(["full", "partial", "shade"]),
  soil: z.enum(["sandy", "loam", "clay"]),
  /** Grid position and size, as in the main app's plan editor. */
  x: z.number().int().min(0).max(200),
  y: z.number().int().min(0).max(200),
  w: z.number().int().min(1).max(50),
  h: z.number().int().min(1).max(50),
});
export type DemoBed = z.infer<typeof demoBedSchema>;

/** Same proposal id shape as `makeProposalId` in schema.ts. */
export const proposalIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9.-]*@[A-Za-z0-9_-]{1,64}@\d{4}-\d{2}-\d{2}$/, "invalid proposalId");

export const demoTaskSchema = z
  .strictObject({
    id: id("task id"),
    title: z.string().trim().min(1).max(120),
    notes: z.string().max(1500).nullable(),
    type: taskTypeSchema,
    dueDate: demoDateSchema,
    status: z.enum(["open", "done"]),
    /** Vilnius date the occurrence was completed; set iff `status` is "done". */
    completedOn: demoDateSchema.nullable(),
    plantId: id("plant id").nullable(),
    bedId: id("bed id").nullable(),
    recurrence: recurrenceSchema.nullable(),
    recurrenceEndsAt: demoDateSchema.nullable(),
    /** Shared by every occurrence of a recurring task; null for one-offs. */
    seriesId: id("series id").nullable(),
    ruleId: z.string().min(1).max(80).nullable(),
    /** Set on tasks created by `applyPlan`; the idempotency key. */
    proposalId: proposalIdSchema.nullable(),
  })
  .superRefine((t, ctx) => {
    if ((t.status === "done") !== (t.completedOn !== null)) {
      ctx.addIssue({
        code: "custom",
        path: ["completedOn"],
        message: "completedOn must be set exactly when status is done",
      });
    }
    if (t.recurrence === null && t.recurrenceEndsAt !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["recurrenceEndsAt"],
        message: "recurrenceEndsAt requires a recurrence",
      });
    }
  });
export type DemoTask = z.infer<typeof demoTaskSchema>;

export const demoGardenSchema = z
  .strictObject({
    location: z.strictObject({ name: z.string().min(1).max(80), region: regionSchema }),
    locale: z.enum(LOCALES),
    /** The `today` the seed was materialised against (informational). */
    seededOn: demoDateSchema,
    /** Counter behind generated plant/task ids; only ever grows. */
    nextSeq: z.number().int().min(1),
    beds: z.array(demoBedSchema).max(20),
    plants: z.array(snapshotPlantSchema).max(MAX_PLANTS),
    tasks: z.array(demoTaskSchema).max(MAX_TASKS),
  })
  .superRefine((g, ctx) => {
    const dup = (label: string, ids: string[]) => {
      const seen = new Set<string>();
      for (const v of ids) {
        if (seen.has(v)) {
          ctx.addIssue({ code: "custom", message: `duplicate ${label} id "${v}"` });
        }
        seen.add(v);
      }
    };
    dup(
      "bed",
      g.beds.map((b) => b.id),
    );
    dup(
      "plant",
      g.plants.map((p) => p.id),
    );
    dup(
      "task",
      g.tasks.map((t) => t.id),
    );
    dup(
      "proposal",
      g.tasks.flatMap((t) => (t.proposalId ? [t.proposalId] : [])),
    );
    const beds = new Set(g.beds.map((b) => b.id));
    const plants = new Set(g.plants.map((p) => p.id));
    for (const p of g.plants) {
      if (p.bedId !== null && !beds.has(p.bedId)) {
        ctx.addIssue({ code: "custom", message: `plant "${p.id}" references unknown bed` });
      }
    }
    for (const t of g.tasks) {
      if (t.bedId !== null && !beds.has(t.bedId)) {
        ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown bed` });
      }
      if (t.plantId !== null && !plants.has(t.plantId)) {
        ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown plant` });
      }
    }
  });
export type DemoGarden = z.infer<typeof demoGardenSchema>;

/** Persisted envelope. */
export const demoEnvelopeSchema = z.strictObject({
  version: z.literal(DEMO_STATE_VERSION),
  garden: demoGardenSchema,
});

// ---------------------------------------------------------------------------
// Results and notices
// ---------------------------------------------------------------------------

export const FAIL_REASONS = [
  "invalid-input",
  "invalid-date",
  "invalid-recurrence",
  "not-found",
  "unknown-plant",
  "unknown-bed",
  "task-done",
  "stale-plan",
  "limit-exceeded",
  "internal",
] as const;
export type FailReason = (typeof FAIL_REASONS)[number];

/** `detail` is developer-facing English, never end-user copy. */
export type Fail = { ok: false; reason: FailReason; detail?: string };
export type Ok<T extends object = object> = { ok: true } & T;
export type Result<T extends object = object> = Ok<T> | Fail;

export const fail = (reason: FailReason, detail?: string): Fail =>
  detail === undefined ? { ok: false, reason } : { ok: false, reason, detail };

/**
 * Message codes for the UI (translated by the page, not here). Shown once after
 * the state module had to fall back to the seed or cannot persist.
 */
export const NOTICE_CODES = [
  "storage-corrupt",
  "storage-outdated",
  "storage-unavailable",
  "storage-write-failed",
  /** `today()` returned something that is not a usable date; a fallback day is shown. */
  "clock-invalid",
] as const;
export type NoticeCode = (typeof NOTICE_CODES)[number];
