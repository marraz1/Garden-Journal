/**
 * Demo garden seed (`data/demo-garden.json`): schema, materialisation and
 * dataset cross-checks. Pure: `today` is always an argument.
 *
 * The seed stores no absolute dates. Task dates are offsets from `today` and
 * plant ages are years, so the demo never goes stale; `materialiseSeed` turns
 * them into a `DemoGarden` for a given Vilnius date.
 */
import * as z from "zod";
import { addDaysIso } from "@/lib/dates";
import { isValidRule } from "@/lib/recurrence";
import {
  SAFE_ID,
  bilingualTextSchema,
  dateOnlySchema,
  recurrenceSchema,
  regionSchema,
  taskTypeSchema,
} from "../schema";
import { UNMAPPED, type VarietyResolver } from "../rules";
import {
  demoBedSchema,
  demoGardenSchema,
  type DemoBed,
  type DemoGarden,
  type DemoLocale,
  type DemoTask,
} from "./model";

const id = (what: string) => z.string().regex(SAFE_ID, `${what} is not a safe id`);
const offset = z.number().int().min(-3650).max(3650);

export const seedBedSchema = demoBedSchema.extend({ name: bilingualTextSchema("bed name", 80) });

export const seedPlantSchema = z.strictObject({
  id: id("plant id"),
  species: z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
  variety: z.string().min(1).max(80).nullable(),
  /** Years before the current year; becomes `plantedYear = year(today) - ageYears`. */
  ageYears: z.number().int().min(0).max(100),
  bedId: id("bed id"),
  quantity: z.number().int().min(1).default(1),
});

export const seedTaskSchema = z
  .strictObject({
    id: id("task id"),
    title: bilingualTextSchema("task title", 120),
    notes: bilingualTextSchema("task notes", 1500).nullable().default(null),
    type: taskTypeSchema,
    /** Days from `today` (negative = past). */
    dueOffsetDays: offset,
    status: z.enum(["open", "done"]),
    plantId: id("plant id").nullable().default(null),
    bedId: id("bed id").nullable().default(null),
    recurrence: recurrenceSchema.nullable().default(null),
    recurrenceEndsOffsetDays: offset.nullable().default(null),
    /** Series ids are written explicitly so the seed is reviewable. */
    seriesId: id("series id").nullable().default(null),
  })
  .superRefine((t, ctx) => {
    if (t.recurrence && !isValidRule(t.recurrence)) {
      ctx.addIssue({ code: "custom", path: ["recurrence"], message: "invalid recurrence" });
    }
    if (t.recurrence !== null && t.seriesId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["seriesId"],
        message: "recurring task needs seriesId",
      });
    }
    if (t.recurrenceEndsOffsetDays !== null && t.recurrence === null) {
      ctx.addIssue({
        code: "custom",
        path: ["recurrenceEndsOffsetDays"],
        message: "recurrenceEndsOffsetDays requires a recurrence",
      });
    }
    if (t.recurrenceEndsOffsetDays !== null && t.recurrenceEndsOffsetDays < t.dueOffsetDays) {
      ctx.addIssue({
        code: "custom",
        path: ["recurrenceEndsOffsetDays"],
        message: "recurrence ends before the task is due",
      });
    }
  });

export const demoSeedSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schemaVersion: z.literal(1),
    location: z.strictObject({ name: z.string().min(1).max(80), region: regionSchema }),
    beds: z.array(seedBedSchema).min(4).max(6),
    plants: z.array(seedPlantSchema).min(10).max(14),
    tasks: z.array(seedTaskSchema).max(40),
  })
  .superRefine((s, ctx) => {
    const beds = new Set(s.beds.map((b) => b.id));
    const plants = new Set(s.plants.map((p) => p.id));
    const dup = (label: string, ids: string[]) => {
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: "custom", message: `duplicate ${label} ids in seed` });
      }
    };
    dup(
      "bed",
      s.beds.map((b) => b.id),
    );
    dup(
      "plant",
      s.plants.map((p) => p.id),
    );
    dup(
      "task",
      s.tasks.map((t) => t.id),
    );
    for (const p of s.plants) {
      if (!beds.has(p.bedId)) {
        ctx.addIssue({ code: "custom", message: `plant "${p.id}" references unknown bed` });
      }
    }
    for (const t of s.tasks) {
      if (t.bedId !== null && !beds.has(t.bedId)) {
        ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown bed` });
      }
      if (t.plantId !== null && !plants.has(t.plantId)) {
        ctx.addIssue({ code: "custom", message: `task "${t.id}" references unknown plant` });
      }
    }
  });
export type DemoSeed = z.infer<typeof demoSeedSchema>;

/**
 * Seed + `today` (Vilnius, yyyy-MM-dd) -> state. Deterministic. Throws only on
 * programmer error (an invalid seed or date), never on user input.
 */
export function materialiseSeed(seedInput: unknown, today: string, locale: DemoLocale): DemoGarden {
  const seed = demoSeedSchema.parse(seedInput);
  dateOnlySchema.parse(today);
  const year = Number(today.slice(0, 4));

  const beds: DemoBed[] = seed.beds.map((b) => ({ ...b, name: b.name[locale] }));
  const plants = seed.plants.map((p) => ({
    id: p.id,
    species: p.species,
    variety: p.variety,
    plantedYear: year - p.ageYears,
    bedId: p.bedId,
    quantity: p.quantity,
  }));
  const tasks: DemoTask[] = seed.tasks.map((t) => {
    const dueDate = addDaysIso(today, t.dueOffsetDays);
    return {
      id: t.id,
      title: t.title[locale],
      notes: t.notes ? t.notes[locale] : null,
      type: t.type,
      dueDate,
      status: t.status,
      // A done task counts as completed on its due date, so history is stable.
      completedOn: t.status === "done" ? dueDate : null,
      plantId: t.plantId,
      bedId: t.bedId ?? plants.find((p) => p.id === t.plantId)?.bedId ?? null,
      recurrence: t.recurrence,
      recurrenceEndsAt:
        t.recurrenceEndsOffsetDays === null ? null : addDaysIso(today, t.recurrenceEndsOffsetDays),
      seriesId: t.seriesId,
      ruleId: null,
      proposalId: null,
    };
  });

  return demoGardenSchema.parse({
    location: seed.location,
    locale,
    seededOn: today,
    nextSeq: 1,
    beds,
    plants,
    tasks,
  });
}

/**
 * Cross-check against `data/varieties.json`: every plant of a species the
 * mapping covers must resolve to a group. Returns problems; empty = fine.
 * Species absent from the mapping (no variety groups authored yet) are skipped.
 */
export function checkSeedVarieties(
  seed: DemoSeed,
  resolve: VarietyResolver,
  coveredSpecies: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const p of seed.plants) {
    if (!coveredSpecies.has(p.species)) continue;
    if (resolve(p.species, p.variety) === UNMAPPED) {
      problems.push(
        `plant "${p.id}": ${p.species} variety "${p.variety}" is not in varieties.json`,
      );
    }
  }
  return problems;
}
