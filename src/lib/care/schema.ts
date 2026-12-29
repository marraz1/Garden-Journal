/**
 * Zod schemas for the Garden Care Agent dataset and plan engine contracts.
 *
 * Pure module: no clock, no network, no DB. Spec: app_requirements §6.2 / §6.3
 * (Open Agentic Web Challenge, epic #42). Error messages are developer/author
 * facing (English) and are shown by CI when a dataset file is invalid; they are
 * not end-user copy and intentionally do not live in `messages/*.json`.
 *
 * Authoring rules (full text in `data/care-rules/README.md`):
 * - every rule carries a human-reviewed `source`;
 * - `spraying` rules express timing and purpose only, and MUST carry
 *   `safety: "label-notice"`;
 * - all dates are date-only: `yyyy-MM-dd` for real dates, `MM-DD` for the
 *   yearly windows of a rule.
 */
import * as z from "zod";
import type { TaskType as DbTaskType } from "@/db/schema";
import { isValidRule } from "@/lib/recurrence";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/**
 * Task types the care agent can propose. Mirrors the `task_type` DB enum and
 * adds `spraying`, which only exists in the demo/agent model (spec §6.1).
 * Kept as a literal list (not read from `@/db/schema`) so the care bundle does
 * not pull in drizzle; the exhaustiveness check below fails typecheck if the DB
 * enum gains a member that is missing here.
 */
export const CARE_TASK_TYPES = [
  "watering",
  "fertilizing",
  "sowing",
  "planting",
  "weeding",
  "pruning",
  "harvest",
  "other",
  "spraying",
] as const satisfies readonly (DbTaskType | "spraying")[];

type DbTypesCovered = [DbTaskType] extends [(typeof CARE_TASK_TYPES)[number]] ? true : never;
const dbTypesCovered: DbTypesCovered = true;
void dbTypesCovered;

export type CareTaskType = (typeof CARE_TASK_TYPES)[number];

/** The only mandatory safety flag; required on every `spraying` rule. */
export const SAFETY_LABEL_NOTICE = "label-notice" as const;

/**
 * Fixed notice shown with every spraying task (spec §6.2). Authors never write
 * this text; the plan engine appends it from here so it cannot drift.
 */
export const SPRAYING_LABEL_NOTICE = {
  en: "Choose a registered product and follow its label; check the pre-harvest interval.",
  lt: "Pasirinkite registruotą produktą ir laikykitės etiketės nurodymų; patikrinkite laukimo laikotarpį iki derliaus nuėmimo.",
} as const;

/** Species the MVP dataset covers. Authored by AW-11 / AW-12 / AW-13 (see README). */
export const CARE_SPECIES = [
  "apple",
  "pear",
  "plum",
  "cherry",
  "red-currant",
  "black-currant",
  "gooseberry",
  "raspberry",
  "strawberry",
  "tomato",
  "cucumber",
  "potato",
  "carrot",
] as const;

export const DEFAULT_REGION = "LT-central";

const required = (what: string) => ({
  error: (iss: { input?: unknown; code?: string }) =>
    iss.code !== "invalid_type"
      ? undefined
      : iss.input === undefined
        ? `${what} is required`
        : `${what} has the wrong type`,
});

const SLUG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const slug = (what: string) =>
  z
    .string(required(what))
    .regex(SLUG, `${what} must be a lowercase kebab-case slug (e.g. "red-currant")`);

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Date-only `yyyy-MM-dd`, a real calendar date. */
export const dateOnlySchema = z
  .string(required("date"))
  .refine(isRealDate, "date must be a real calendar date formatted yyyy-MM-dd");

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MM_DD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * `MM-DD`, Vilnius baseline. 02-29 is rejected on purpose: a rule date must
 * exist every year so the engine never has to special-case leap years.
 */
export const monthDaySchema = z
  .string(required("window date"))
  .regex(MM_DD, 'window date must be formatted MM-DD (e.g. "03-15")')
  .refine((v) => {
    const [m, d] = v.split("-").map(Number);
    return d <= MONTH_DAYS[m - 1];
  }, "window date does not exist in the calendar (02-29 is not allowed; use 02-28 or 03-01)");

export const bilingualTextSchema = (what: string, max: number) =>
  z.strictObject(
    {
      en: z
        .string(required(`${what}.en`))
        .trim()
        .min(1, `${what}.en must not be empty`)
        .max(max, `${what}.en is longer than ${max} characters`),
      lt: z
        .string(required(`${what}.lt`))
        .trim()
        .min(1, `${what}.lt must not be empty`)
        .max(max, `${what}.lt is longer than ${max} characters`),
    },
    required(`${what} (needs both "en" and "lt")`),
  );

export const bilingualSchema = bilingualTextSchema("text", 600);
export type Bilingual = z.infer<typeof bilingualSchema>;

export const taskTypeSchema = z.enum(CARE_TASK_TYPES, {
  error: (iss) =>
    iss.input === undefined
      ? "taskType is required"
      : `unknown taskType ${JSON.stringify(iss.input)}; allowed: ${CARE_TASK_TYPES.join(", ")}`,
});

/** Dataset species: must be one of `CARE_SPECIES`, so a typo like "aple" fails. */
export const speciesIdSchema = z.enum(CARE_SPECIES, {
  error: (iss) =>
    iss.input === undefined
      ? "species is required"
      : `unknown species ${JSON.stringify(iss.input)}; allowed: ${CARE_SPECIES.join(", ")}`,
});
/** A plant in a garden may be of any species, including ones without rules. */
const plantSpeciesSchema = slug("plant species");

/**
 * Identifiers coming from the garden (plants, beds, tasks). The charset has no
 * "@" or "." so composite ids such as `proposalId` stay unambiguous.
 */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const safeId = (what: string) =>
  z.string(required(what)).regex(SAFE_ID, `${what} must be 1-64 characters of A-Z a-z 0-9 _ -`);
export const regionSchema = z
  .string(required("region"))
  .regex(/^[A-Z]{2}-[a-z][a-z-]*$/, 'region must look like "LT-central"');

// ---------------------------------------------------------------------------
// Source, recurrence, applicability
// ---------------------------------------------------------------------------

const SOURCE_URL_MESSAGE =
  "source.url must be an absolute http(s) URL with a host, no credentials, no whitespace or control characters";

function isSafeSourceUrl(u: string): boolean {
  if (/[\s\u0000-\u001f\u007f]/.test(u)) return false;
  const m = /^https?:\/\/([^/?#]*)/i.exec(u);
  if (!m || m[1] === "" || m[1].includes("@")) return false;
  try {
    const url = new URL(u);
    return url.hostname !== "" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

export const sourceSchema = z.strictObject(
  {
    title: z
      .string(required("source.title"))
      .trim()
      .min(3, "source.title is too short")
      .max(200, "source.title is longer than 200 characters"),
    url: z
      .string(required("source.url"))
      .max(2048, "source.url is longer than 2048 characters")
      .refine(isSafeSourceUrl, SOURCE_URL_MESSAGE),
    retrieved: dateOnlySchema.describe("Date the source was read, yyyy-MM-dd"),
  },
  required("source (title, url, retrieved)"),
);
export type CareSource = z.infer<typeof sourceSchema>;

/** Same shape as `RecurrenceRule` in `src/lib/recurrence.ts`; validated with `isValidRule`. */
export const recurrenceSchema = z
  .strictObject({
    freq: z.enum(["daily", "weekly", "monthly"], {
      error: 'recurrence.freq must be "daily", "weekly" or "monthly"',
    }),
    interval: z.number(required("recurrence.interval")),
    weekdays: z.array(z.number()).optional(),
  })
  .superRefine((r, ctx) => {
    if (!isValidRule(r)) {
      ctx.addIssue({
        code: "custom",
        message:
          "recurrence is not accepted by isValidRule (interval must be an integer 1-365; weekdays, if given, must be non-empty and ISO 1-7)",
      });
      return;
    }
    // isValidRule ignores weekdays on non-weekly rules; the dataset must not.
    if (r.weekdays !== undefined && r.freq !== "weekly") {
      ctx.addIssue({
        code: "custom",
        path: ["weekdays"],
        message: `recurrence.weekdays is only allowed with freq "weekly" (got "${r.freq}")`,
      });
    }
    if (r.weekdays && new Set(r.weekdays).size !== r.weekdays.length) {
      ctx.addIssue({
        code: "custom",
        path: ["weekdays"],
        message: "recurrence.weekdays contains duplicates",
      });
    }
  });
export type CareRecurrence = z.infer<typeof recurrenceSchema>;

const ageBound = z
  .number()
  .int("age must be a whole number of years")
  .min(0)
  .max(100, "age bound must be at most 100 years");
export const ageYearsSchema = z
  .strictObject({ min: ageBound.optional(), max: ageBound.optional() })
  .refine(
    (a) => a.min !== undefined || a.max !== undefined,
    "ageYears needs min or max (omit ageYears for no age limit)",
  )
  .refine(
    (a) => a.min === undefined || a.max === undefined || a.min <= a.max,
    "ageYears.min must not exceed ageYears.max",
  );

const GROUP_REF = /^(\*|[a-z][a-z0-9]*(-[a-z0-9]+)*)$/;

export const appliesToSchema = z.strictObject({
  /** `["*"]` = every variety group, including unmapped varieties. */
  varietyGroups: z
    .array(z.string().regex(GROUP_REF, 'variety group must be a slug or "*"'))
    .min(1, 'varietyGroups needs at least one entry (use ["*"] for all)')
    .default(["*"])
    .superRefine((groups, ctx) => {
      if (new Set(groups).size !== groups.length) {
        ctx.addIssue({ code: "custom", message: "varietyGroups contains duplicates" });
      }
      if (groups.includes("*") && groups.length > 1) {
        ctx.addIssue({
          code: "custom",
          message: 'varietyGroups mixes "*" with named groups; use ["*"] alone or list groups',
        });
      }
    }),
  /** Plant age in whole years = year(today) - plantedYear; bounds inclusive. */
  ageYears: ageYearsSchema.optional(),
  regions: z.array(regionSchema).min(1).default([DEFAULT_REGION]),
});
export type AppliesTo = z.infer<typeof appliesToSchema>;

// ---------------------------------------------------------------------------
// Care rule
// ---------------------------------------------------------------------------

export const windowSchema = z
  .strictObject(
    { from: monthDaySchema, to: monthDaySchema },
    required("window ({from, to} as MM-DD)"),
  )
  .refine(
    (w) => w.from <= w.to,
    "window.from must not be after window.to (windows do not wrap the new year; split into two rules)",
  );

export const careRuleSchema = z
  .strictObject(
    {
      id: z
        .string(required("rule id"))
        .regex(
          /^(?=.{3,80}$)[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)+$/,
          'rule id must look like "<species>.<topic>.<variant>", e.g. "apple.prune.formative"',
        ),
      taskType: taskTypeSchema,
      appliesTo: appliesToSchema.default({ varietyGroups: ["*"], regions: [DEFAULT_REGION] }),
      window: windowSchema,
      /** Null = a one-off task per season. Yearly = `{freq: "monthly", interval: 12}`. */
      recurrence: recurrenceSchema.nullable(),
      title: bilingualTextSchema("title", 80),
      reason: bilingualTextSchema("reason", 600),
      /**
       * The whole window (start AND end) moves by the garden's spring offset
       * (`springOffsetDays`, frost-date partner). Autumn shifts are out of scope.
       */
      springShiftable: z.boolean(required("springShiftable")),
      source: sourceSchema,
      /** Mandatory `"label-notice"` for spraying; must be null otherwise. */
      safety: z.literal(SAFETY_LABEL_NOTICE).nullable().default(null),
    },
    required("rule"),
  )
  .superRefine((rule, ctx) => {
    if (rule.taskType === "spraying" && rule.safety !== SAFETY_LABEL_NOTICE) {
      ctx.addIssue({
        code: "custom",
        path: ["safety"],
        message: `spraying rule "${rule.id}" must set safety to "${SAFETY_LABEL_NOTICE}"`,
      });
    }
    if (rule.taskType !== "spraying" && rule.safety !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["safety"],
        message: `safety is only for spraying rules; "${rule.id}" is ${rule.taskType}, set safety to null`,
      });
    }
  });
export type CareRule = z.infer<typeof careRuleSchema>;
export type CareRuleInput = z.input<typeof careRuleSchema>;

// ---------------------------------------------------------------------------
// Species rule file + rule set
// ---------------------------------------------------------------------------

export const varietyGroupSchema = z.strictObject({
  id: slug("variety group id"),
  label: bilingualTextSchema("variety group label", 80),
});
export type VarietyGroup = z.infer<typeof varietyGroupSchema>;

function findProtoKeys(value: unknown, path: (string | number)[], out: (string | number)[][]) {
  if (value === null || typeof value !== "object") return;
  if (Object.hasOwn(value, "__proto__")) out.push([...path, "__proto__"]);
  const children = Array.isArray(value) ? value.entries() : Object.entries(value);
  for (const [k, v] of children) findProtoKeys(v, [...path, k], out);
}

const rawKeyGuard = z.unknown().superRefine((raw, ctx) => {
  const found: (string | number)[][] = [];
  findProtoKeys(raw, [], found);
  for (const path of found) {
    ctx.addIssue({ code: "custom", path, message: 'forbidden key "__proto__"' });
  }
});

export const speciesRuleFileCoreSchema = z
  .strictObject(
    {
      /** Editor hint only; ignored by validation. */
      $schema: z.string().optional(),
      schemaVersion: z.literal(1, { error: "schemaVersion must be 1" }),
      species: speciesIdSchema,
      names: bilingualTextSchema("names", 60),
      latin: z.string(required("latin")).trim().min(3, "latin name is too short"),
      /** `plant_catalog.name_lt` when a catalogue entry exists, else null. */
      catalogName: z.string().min(1).nullable(),
      varietyGroups: z.array(varietyGroupSchema).max(8),
      rules: z.array(careRuleSchema).min(1, "a species file needs at least one rule").max(60),
    },
    required("species rule file"),
  )
  .superRefine((file, ctx) => {
    const groupIds = new Set<string>();
    file.varietyGroups.forEach((g, i) => {
      if (g.id === "*") return;
      if (groupIds.has(g.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["varietyGroups", i, "id"],
          message: `duplicate variety group id "${g.id}"`,
        });
      }
      groupIds.add(g.id);
    });

    const seen = new Map<string, number>();
    file.rules.forEach((rule, i) => {
      const first = seen.get(rule.id);
      if (first !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["rules", i, "id"],
          message: `duplicate rule id "${rule.id}" (first used at rules[${first}])`,
        });
      } else {
        seen.set(rule.id, i);
      }

      if (!rule.id.startsWith(`${file.species}.`)) {
        ctx.addIssue({
          code: "custom",
          path: ["rules", i, "id"],
          message: `rule id "${rule.id}" must start with the species prefix "${file.species}."`,
        });
      }

      rule.appliesTo.varietyGroups.forEach((g, j) => {
        if (g !== "*" && !groupIds.has(g)) {
          ctx.addIssue({
            code: "custom",
            path: ["rules", i, "appliesTo", "varietyGroups", j],
            message: `rule "${rule.id}" references unknown variety group "${g}" (declared: ${
              [...groupIds].join(", ") || "none"
            })`,
          });
        }
      });
    });
  });

/**
 * Guarded entry point for loaders and lint: rejects an own `__proto__` key in
 * the raw data (a strict object silently drops it), then validates. The core
 * schema is what the JSON Schema is generated from.
 */
export const speciesRuleFileSchema = rawKeyGuard.pipe(speciesRuleFileCoreSchema);
export type SpeciesRuleFile = z.infer<typeof speciesRuleFileCoreSchema>;

/** Input to the plan engine: every loaded species file. */
export const careRuleSetSchema = z.array(speciesRuleFileSchema).superRefine((files, ctx) => {
  const seen = new Set<string>();
  files.forEach((f, i) => {
    if (seen.has(f.species)) {
      ctx.addIssue({
        code: "custom",
        path: [i, "species"],
        message: `species "${f.species}" appears in more than one file`,
      });
    }
    seen.add(f.species);
  });
});
export type CareRuleSet = SpeciesRuleFile[];

// ---------------------------------------------------------------------------
// Variety mapping (data/varieties.json, authored in AW-14)
// ---------------------------------------------------------------------------

/**
 * Lowercase, strip diacritics, collapse whitespace. Lithuanian letters
 * (ą č ę ė į š ų ū ž) decompose under NFD, so "Žaliasis Kauliukas" and
 * "zaliasis  kauliukas" collapse to the same key.
 */
export function normalizeVarietyName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export const varietyEntrySchema = z.strictObject({
  name: z
    .string(required("variety name"))
    .trim()
    .min(1, "variety name must not be empty")
    .max(80, "variety name is longer than 80 characters"),
  species: speciesIdSchema,
  /** A variety group id declared in that species' rule file. */
  group: slug("variety group"),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});
export type VarietyEntry = z.infer<typeof varietyEntrySchema>;

export const varietiesFileCoreSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schemaVersion: z.literal(1, { error: "schemaVersion must be 1" }),
    varieties: z.array(varietyEntrySchema),
  })
  .superRefine((file, ctx) => {
    const seen = new Map<string, { name: string; group: string }>();
    file.varieties.forEach((v, i) => {
      const keys = new Set(
        [v.name, ...v.aliases].map((l) => `${v.species}:${normalizeVarietyName(l)}`),
      );
      for (const key of keys) {
        const owner = seen.get(key);
        if (owner === undefined) {
          seen.set(key, { name: v.name, group: v.group });
          continue;
        }
        const label = key.slice(v.species.length + 1);
        const message =
          owner.name !== v.name
            ? `"${label}" (${v.species}) is already used by "${owner.name}" after case/diacritic normalisation`
            : owner.group !== v.group
              ? `"${v.name}" (${v.species}) is listed with conflicting groups "${owner.group}" and "${v.group}"`
              : `"${v.name}" (${v.species}) is listed more than once`;
        ctx.addIssue({ code: "custom", path: ["varieties", i, "name"], message });
        break;
      }
    });
  });

/** Guarded entry point (see `speciesRuleFileSchema`). */
export const varietiesFileSchema = rawKeyGuard.pipe(varietiesFileCoreSchema);
export type VarietiesFile = z.infer<typeof varietiesFileCoreSchema>;

/**
 * Cross-file check (needs both datasets): every mapped group must exist in its
 * species file. Returns human-readable problems; empty = consistent.
 */
export function checkVarietyGroups(varieties: VarietiesFile, ruleSet: CareRuleSet): string[] {
  const groups = new Map(
    ruleSet.map((f) => [f.species, new Set(f.varietyGroups.map((g) => g.id))]),
  );
  const problems: string[] = [];
  for (const v of varieties.varieties) {
    const known = groups.get(v.species);
    if (!known) problems.push(`variety "${v.name}": no rule file for species "${v.species}"`);
    else if (!known.has(v.group)) {
      problems.push(
        `variety "${v.name}": species "${v.species}" has no variety group "${v.group}"`,
      );
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Garden snapshot (plan engine input, spec §6.3)
// ---------------------------------------------------------------------------

export const snapshotPlantSchema = z.strictObject({
  id: safeId("plant id"),
  species: plantSpeciesSchema,
  /** Free-text cultivar as entered; resolved to a group via varieties.json. */
  variety: z.string().min(1).max(80).nullable(),
  /**
   * Null = unknown. Engine fallback: rules WITH an `ageYears` limit are skipped
   * with reason `age-unknown`; rules without one still apply.
   */
  plantedYear: z.number().int().min(1900).max(2200).nullable().default(null),
  bedId: safeId("bed id").nullable(),
  quantity: z.number().int().min(1).default(1),
});

export const snapshotTaskSchema = z.strictObject({
  id: safeId("task id"),
  title: z.string(),
  type: taskTypeSchema,
  dueDate: dateOnlySchema,
  status: z.enum(["open", "done", "skipped"]),
  plantId: safeId("plant id").nullable().default(null),
  /** Set on tasks created from a proposal; basis for idempotent re-planning. */
  ruleId: z.string().min(1).max(80).nullable().default(null),
});

export const gardenSnapshotSchema = z.strictObject({
  region: regionSchema.default(DEFAULT_REGION),
  beds: z.array(z.strictObject({ id: safeId("bed id"), name: z.string() })),
  plants: z.array(snapshotPlantSchema),
  tasks: z.array(snapshotTaskSchema),
});
export type GardenSnapshot = z.infer<typeof gardenSnapshotSchema>;
export type SnapshotPlant = z.infer<typeof snapshotPlantSchema>;
export type SnapshotTask = z.infer<typeof snapshotTaskSchema>;

// ---------------------------------------------------------------------------
// Plan engine output
// ---------------------------------------------------------------------------

/**
 * Unambiguous, per-occurrence id: `<ruleId>@<plantId>@<dueDate>`. Rule ids
 * contain no "@", plant ids are `SAFE_ID` (no "@"), and the due date is the
 * (spring-shifted) start of the occurrence, so the id is unique per
 * rule x plant x occurrence and stable across re-planning.
 */
export function makeProposalId(ruleId: string, plantId: string, dueDate: string): string {
  return `${ruleId}@${plantId}@${dueDate}`;
}
const PROPOSAL_ID = /^[a-z][a-z0-9.-]*@[A-Za-z0-9_-]{1,64}@\d{4}-\d{2}-\d{2}$/;

/**
 * One task the engine proposes. Text stays bilingual; the consumer picks a
 * locale when it creates the real task. `source` is required: the engine never
 * returns an item without one.
 *
 * Engine rules for the derived fields:
 * - `dueDate` = window start, `windowEnd` = window end; both shifted by
 *   `springOffsetDays` when the rule is `springShiftable`.
 * - `recurrenceEndsAt` = `windowEnd` when `recurrence` is a daily, weekly or
 *   sub-yearly monthly series that repeats inside the window; null for a
 *   one-off (`recurrence` null) and for yearly series (`monthly`/12), which
 *   continue year after year.
 */
export const proposedTaskSchema = z
  .strictObject({
    proposalId: z.string().regex(PROPOSAL_ID, "proposalId must be <ruleId>@<plantId>@<yyyy-MM-dd>"),
    ruleId: z.string().min(1).max(80),
    plantId: safeId("plant id"),
    bedId: safeId("bed id").nullable(),
    /** Variety when known, else the species name; for grouped display. */
    plantLabel: z.string().min(1).max(120),
    type: taskTypeSchema,
    title: bilingualTextSchema("title", 80),
    /** reason + source + (for spraying) the fixed label notice. */
    notes: bilingualTextSchema("notes", 1500),
    dueDate: dateOnlySchema,
    /** Last day of the rule window for this occurrence, after any spring shift. */
    windowEnd: dateOnlySchema,
    recurrence: recurrenceSchema.nullable(),
    recurrenceEndsAt: dateOnlySchema.nullable(),
    safety: z.literal(SAFETY_LABEL_NOTICE).nullable(),
    source: sourceSchema,
  })
  .superRefine((t, ctx) => {
    if (t.proposalId !== makeProposalId(t.ruleId, t.plantId, t.dueDate)) {
      ctx.addIssue({
        code: "custom",
        path: ["proposalId"],
        message: `proposalId must equal ${makeProposalId(t.ruleId, t.plantId, t.dueDate)}`,
      });
    }
    if (t.windowEnd < t.dueDate) {
      ctx.addIssue({ code: "custom", path: ["windowEnd"], message: "windowEnd is before dueDate" });
    }
    if (t.recurrence === null && t.recurrenceEndsAt !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["recurrenceEndsAt"],
        message: "recurrenceEndsAt requires a recurrence",
      });
    }
  });
export type ProposedTask = z.infer<typeof proposedTaskSchema>;

export const SKIP_REASONS = [
  "no-rule-for-species",
  "variety-group-mismatch",
  "age-out-of-range",
  "age-unknown",
  "region-mismatch",
  "window-passed",
  "shift-out-of-year",
  "already-planned",
] as const;
export const skippedItemSchema = z.strictObject({
  plantId: safeId("plant id"),
  bedId: safeId("bed id").nullable(),
  plantLabel: z.string().min(1).max(120),
  ruleId: z.string().min(1).max(80).nullable(),
  reason: z.enum(SKIP_REASONS),
  detail: z.string().max(300).optional(),
});
export type SkippedItem = z.infer<typeof skippedItemSchema>;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** `buildCarePlan` scope (all optional; default window is today .. +180 days). */
export const planScopeSchema = z
  .strictObject({
    plantIds: z.array(safeId("plant id")).max(500).optional(),
    species: z.array(z.enum(CARE_SPECIES)).max(CARE_SPECIES.length).optional(),
    taskTypes: z.array(taskTypeSchema).max(CARE_TASK_TYPES.length).optional(),
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
  })
  .refine(
    (s) => s.from === undefined || s.to === undefined || s.from <= s.to,
    "scope.from is after scope.to",
  );
export type PlanScope = z.infer<typeof planScopeSchema>;

/** Days the spring frost date differs from the baseline; whole window shifts by it. */
export const springOffsetDaysSchema = z
  .number()
  .int("springOffsetDays must be a whole number")
  .min(-60)
  .max(60)
  .default(0);

/**
 * Deterministic version token for stale-plan detection. Engine contract:
 * `planVersion = computePlanVersion({today, scope, springOffsetDays, garden, rules})`
 * with the exact inputs given to `buildCarePlan`; any change to them changes
 * the token. Not a security primitive (53-bit hash), no crypto dependency so it
 * runs in the browser bundle.
 */
export function computePlanVersion(input: unknown): string {
  const text = canonicalJson(input);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `pv1-${n.toString(16).padStart(14, "0")}`;
}

/** JSON with object keys sorted, so equal data hashes equal. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export const planVersionSchema = z
  .string()
  .regex(/^pv1-[0-9a-f]{14}$/, "planVersion must look like pv1-<14 hex digits>");

/** Full `buildCarePlan` output. */
export const carePlanResultSchema = z.strictObject({
  planVersion: planVersionSchema,
  proposed: z.array(proposedTaskSchema),
  skipped: z.array(skippedItemSchema),
  warnings: z.array(z.string()),
});
export type CarePlanResult = z.infer<typeof carePlanResultSchema>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Human-readable, one line per issue: `rules[3].window.from: message`. */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path
      .map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`))
      .join("");
    return `${path || "(root)"}: ${issue.message}`;
  });
}
