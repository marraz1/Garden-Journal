# Care rules dataset

Versioned, human-reviewed JSON that drives the Garden Care Agent plan engine
(Open Agentic Web Challenge, epic #42; spec section 6.2). The model never
authors rules. Rules are validated by `src/lib/care/schema.ts` (Zod, source of
truth); invalid data fails CI.

| File | Purpose |
|---|---|
| `<species>.json` | One file per species (rules, variety groups). Authored by AW-11/12/13. |
| `../varieties.json` | Cultivar to species/variety-group mapping. Authored by AW-14. |
| `rules.schema.json` | Generated JSON Schema for editors. Do not edit; run `npm run care:schema`. |
| `_example.json` | Tiny valid example. Files starting with `_` are not data; loaders and lint must skip them. |

## Rule file shape

```jsonc
{
  "$schema": "./rules.schema.json", // optional editor hint
  "schemaVersion": 1, // literal 1
  "species": "apple", // must be one of CARE_SPECIES (list below); a typo fails
  "names": { "en": "Apple", "lt": "Obelis" },
  "latin": "Malus domestica",
  "catalogName": null, // plant_catalog.name_lt when one exists
  "varietyGroups": [{ "id": "summer", "label": { "en": "...", "lt": "..." } }],
  "rules": [
    /* care rules */
  ],
}
```

### Care rule fields

| Field | Meaning |
|---|---|
| `id` | `<species>.<topic>.<variant>`, e.g. `apple.prune.formative`. Dot-separated kebab-case segments (no leading/trailing `-`, no `--`), 3-80 chars. Unique in the file and must start with `<species>.`. Stored on created tasks (`ruleId`) so re-planning is idempotent; never rename a published id. |
| `taskType` | `watering fertilizing sowing planting weeding pruning harvest other` (the app's task types) plus `spraying` (agent model only). |
| `appliesTo.varietyGroups` | Group ids declared in the same file, or `["*"]` (default) for all, including unmapped varieties. No duplicates; `"*"` must not be mixed with named groups. |
| `appliesTo.ageYears` | Optional `{min, max}`, whole years 0-100, inclusive, at least one bound. Age = `year(today) - plantedYear`. If a plant's `plantedYear` is unknown (null), the engine skips rules that have an `ageYears` limit with reason `age-unknown` and applies rules without one. |
| `appliesTo.regions` | Default `["LT-central"]`. Format `CC-name`. |
| `window` | `{from, to}` as `MM-DD`, Vilnius baseline. `from <= to`; windows never wrap the new year (split into two rules). `02-29` is rejected so every window exists every year. |
| `recurrence` | `{freq, interval, weekdays?}` accepted by `isValidRule` in `src/lib/recurrence.ts` (the schema adds: `weekdays` only with `weekly`, no duplicates), or `null` for a one-off per season. Yearly = `{freq: "monthly", interval: 12}`. |
| `title`, `reason` | `{en, lt}`, both required and non-empty. Title max 80 chars, reason max 600. `reason` explains why this window (and says so when sources disagree). |
| `springShiftable` | The whole window, start AND end, moves by the garden's spring offset (`springOffsetDays`, integer -60..60, from an optional frost-date partner; default 0). The only frost-date field: the offset is an engine input, not stored in rules. Autumn (end-of-season) shifts are out of scope for the MVP, so only spring-driven rules should set it. |
| `source` | `{title, url, retrieved}`. `url` is an absolute http(s) URL with a host, max 2048 chars, no credentials (`user:pw@`), no whitespace or control characters; `title` max 200; `retrieved` is `yyyy-MM-dd`. Required on every rule. |
| `safety` | `"label-notice"` and mandatory when `taskType` is `spraying`; must be `null` otherwise. |

Dates: real dates are `yyyy-MM-dd` (Europe/Vilnius, never the device clock);
yearly windows are `MM-DD`.

## Content-safety rules

1. Every rule has a source a human has read and recorded (title, URL, retrieval
   date). Public Lithuanian/Nordic horticultural sources; second-person review
   before merge. No source, no merge.
2. `spraying` rules carry timing and purpose only (for example "before bud
   break, preventive treatment of overwintering pests"). Never product names,
   active ingredients, concentrations, doses or re-treatment intervals.
3. Every spraying task shows the fixed notice (`SPRAYING_LABEL_NOTICE` in
   `schema.ts`, en and lt): "Choose a registered product and follow its label;
   check the pre-harvest interval." The schema enforces `safety: "label-notice"`;
   the plan engine appends the notice, authors do not write it.
4. Where sources disagree or guidance is regional, use the conservative window
   and say so in `reason`.
5. AW-16 adds the lint (`src/lib/care/dataset-lint.ts`): denylist for dose patterns
   (`ml/l`, `g/10 l`, `%`, `1:10` dilutions, spoons, spelled-out units), re-treatment
   intervals (digits or spelled out in en/lt: "after 10 days", "7-day intervals",
   "every two weeks", "kas dvi savaites", "repeat in two weeks"; spraying rules only,
   except `every/kas <number> days/weeks`), product and brand names, and paraphrases of the
   label notice in spraying text. `LINT_TODAY` is a fixed constant: bump it when you add a
   `source.retrieved` date later than it (a test says so).

## Species list (13: the 12 below plus carrot added by AW-13)

| Species id | en / lt | Authored by |
|---|---|---|
| `apple` | Apple / Obelis | AW-11 |
| `pear` | Pear / Kriaušė | AW-11 |
| `plum` | Plum / Slyva | AW-11 |
| `cherry` | Cherry / Vyšnia | AW-11 |
| `red-currant` | Red currant / Raudonieji serbentai | AW-12 |
| `black-currant` | Black currant / Juodieji serbentai | AW-12 |
| `gooseberry` | Gooseberry / Agrastas | AW-12 |
| `raspberry` | Raspberry / Avietė | AW-12 |
| `strawberry` | Strawberry / Braškė | AW-12 |
| `tomato` | Tomato / Pomidoras | AW-13 |
| `cucumber` | Cucumber / Agurkas | AW-13 |
| `potato` | Potato / Bulvė | AW-13 |
| `carrot` | Carrot / Morka | AW-13 |

The spec allows "+1-2 more" (AW-13 mentions one extra vegetable). A 13th
species is optional; to add one, add its id to `CARE_SPECIES` in `schema.ts`
and to this table in the same change. Coverage target across the dataset:
`pruning`, `fertilizing`, `spraying` (where relevant), `watering`, `harvest`.

## Variety-group scheme

Groups are ripening-season based (they decide harvest timing and storage
behaviour), declared per species file:

| Species | Groups (id: en / lt) |
|---|---|
| `apple` (required) | `summer`: Summer varieties / Vasarinės veislės; `autumn`: Autumn varieties / Rudeninės veislės; `winter`: Winter varieties / Žieminės veislės |
| `pear` (required) | `summer`, `autumn`, `winter`, same ids and labels |
| plum, cherry, others | Optional. Declare groups only when timing really differs (for example early/late). Otherwise `varietyGroups: []` and rules use `["*"]`. |

Mapping a cultivar to a group is `varieties.json` (AW-14):
`{schemaVersion: 1, varieties: [{name, species, group, aliases?}]}`. Lookup is
case, diacritic and whitespace insensitive via `normalizeVarietyName`
(`Žaliasis  Kauliukas` equals `zaliasis kauliukas`). An unknown cultivar falls
back to `["*"]` rules and the agent says the variety is not mapped. Use
`checkVarietyGroups(varieties, ruleSet)` to verify every mapped group exists in
its species file.

### Sources and caveats for `varieties.json`

Groups come from the LAMMC "Sodo augalų veislės" 2024 list (Poema, Alemanda,
Bosanova, Lauda) and the Vilnius encyclopedia (vle.lt, "Obelys" and "Kriaušės"
and per-cultivar articles). The JSON schema is strict, so notes live here.

- **Bosanova** is `autumn` per LAMMC (picking in the first ten days of October,
  matching the `apple.harvest.autumn` rule). VLE lists it as winter; LAMMC wins.
- **Mariana** and **Aleksandrinė** (pear) are deliberately left out: their VLE
  ripening dates fall outside the pear harvest windows, so they stay `unmapped`.
- **Aliases not verified by a source** (general knowledge): `Antonovka`,
  `Antonovka obyknovennaja`, `Antaninis` (for `Paprastasis antaninis`, whose
  autumn group is VLE-verified), `Clapp's Favourite` (for `Kliapo mėgstamoji`)
  and `Konferencija` (`Konferencinė` is the VLE form of `Conference`).
- **Raspberry** (AW-14b): LAMMC IKOK guide for raspberries, tables 6 (cultivars
  fruiting on two-year canes: Canby, Benefis, Glen Ample, Norna -> `summer`) and
  7 (remontant cultivars: Pokusa, Polana, Polesie, Polka -> `autumn`). LAMMC
  "Sodo augalų veislės" 2024 lists the raspberry Mistika (picking July) without
  a fruiting type, so it is left out.
- **Potato**: VLE "Bulvės" (2024 national variety list, ripening classes).
  Very early and early (VB Venta, Carlita, Goda, Lady Claire) -> `early`; late
  and very late (Rodeo, VB Aista) -> `maincrop`. Medium-early (Lady Rosetta, VB
  Meda) is deliberately unmapped: the rule file defines `early` as 65-90 days and
  `maincrop` as 110-130+ days, so 90-110 days fits neither.
- **Tomato**: VLE articles "Pomidorai", "Aušriai", "Vytėnų didieji", "Ryčiai"
  (determinate: Slapukai BS, Viltis, Jurgiai, Balčiai, Aušriai, Vytėnų didieji,
  Ryčiai; indeterminate: Dručiai, Rutuliai, Skariai, Milžinai, Arvaisa,
  Sveikutis BS). Svara and Laukiai are left out (no determinate/indeterminate
  statement).
- **Strawberry**: no LAMMC or VLE page states the fruiting type. `everbearing`
  (Favori, Murano) comes from two Lithuanian nursery guides (manoaugalas.lt,
  floramore.lt) that list them as remontant. `june-bearing` (Honeoye, Elkat,
  Elsanta, Polka) is **inferred**: both guides place them in single-season
  ripening classes and not in the remontant list. Day-neutral cultivars (Evie 2,
  San Andreas, Selva) and the alpine strawberry Elina are not mapped.
- **Aliases**: none added for these species; no source gives alternative names.
  Hybrid markers (H) in VLE names are dropped.

## Design decisions the next stories rely on

- Entry points: `speciesRuleFileSchema` and `varietiesFileSchema` are guarded (they reject an own `__proto__` key in the raw JSON, which a strict object would silently drop); use these in loaders and lint. `speciesRuleFileCoreSchema` is the unguarded shape the JSON Schema is generated from.
- Strict objects: unknown keys are errors (typos fail loudly).
- `schemaVersion: 1` is a literal in every file; bump it for breaking changes.
- Plan engine contracts (`GardenSnapshot`, `ProposedTask`, `SkippedItem`,
  `CareRuleSet`, `CareRule`) are exported from `src/lib/care/schema.ts`.
  `ProposedTask` keeps `title` and `notes` bilingual; the consumer picks a
  locale when creating the real task. `proposalId` is `<ruleId>@<plantId>@<year>`.
- `Zod` is the source of truth. `rules.schema.json` cannot express cross-field
  rules (unique ids, spraying safety, window order, `isValidRule`, group
  references); a unit test keeps it in sync with the Zod schema.
- Regenerate after any schema change: `npm run care:schema`.
- Schema error messages are developer-facing English by design; they are shown
  by CI to authors and are not in `messages/*.json`.

## Plan engine contracts (AW-15)

- **Ids**: plant, bed and task ids in a snapshot match `^[A-Za-z0-9_-]{1,64}$` (no `@` or `.`). `proposalId` = `makeProposalId(ruleId, plantId, dueDate)` = `<ruleId>@<plantId>@<yyyy-MM-dd>` (due date after any spring shift); unique per rule x plant x occurrence and checked by the schema.
- **`ProposedTask.recurrenceEndsAt`**: the engine sets it to `windowEnd` when the rule's recurrence repeats inside the window (daily, weekly, or monthly with interval below 12); `null` for one-offs and for yearly series (`monthly`/12) that continue each year.
- **Grouping fields**: `ProposedTask` and `SkippedItem` carry `bedId` (nullable) and `plantLabel` (variety when known, else the species name).
- **Skip reasons**: `no-rule-for-species`, `variety-group-mismatch`, `age-out-of-range`, `age-unknown`, `region-mismatch`, `window-passed`, `shift-out-of-year`, `already-planned`.
- **Planted year unknown**: `plantedYear` is nullable (default null); see `ageYears` above.
- **Scope and output**: `planScopeSchema` (plantIds, species, taskTypes, from, to), `springOffsetDaysSchema`, `carePlanResultSchema` = `{planVersion, proposed, skipped, warnings}`.
- **`planVersion`**: `computePlanVersion({today, scope, springOffsetDays, garden, rules})` returns `pv1-<14 hex>`, a deterministic hash of the canonical (key-sorted) JSON of the inputs. Site actions compare it for stale-plan detection. Not a security primitive.

## Plan engine behaviour (AW-15, `src/lib/care/plan.ts`)

- **Planning year** = `year(today)`. Windows of past years are ignored. Without `scope.to` only the planning year is planned. An explicit `scope.to` may reach into next year, at most 12 months from today (a later end is limited to that with a `scope-clamped` warning; a `scope.from` after the end of the period gives `scope-outside-horizon`). Each calendar year the period touches is planned on its own, so the plant's age and the duplicate check use the year of the task.
- **Window rule**: a window is `MM-DD..MM-DD` in the planning year, shifted as a whole by `springOffsetDays` when `springShiftable`, then clamped to the year. Ended before `today`: skipped `window-passed`. **Open today** (`start <= today <= end`): proposed **due today**, `windowEnd` is the deadline. Future: due on the window start.
- **Scope**: items excluded by scope (species, plantIds, taskTypes, from/to) are omitted, not listed as skipped. Default scope is today .. Dec 31 of the planning year; `from` before today is raised to today. When an explicit `scope.to` hides otherwise-eligible tasks, one warning `scope-excluded: N task(s) after <to>` is added.
- **Matching order per plant x rule**: species, region, variety group, age, idempotency, window. Varieties come from a `resolveVariety(species, variety)` function (`createVarietyResolver` in `rules.ts` builds one from `varieties.json`); a null or unknown variety is `unmapped` (rules with `["*"]` apply, named-group rules are skipped `variety-group-mismatch`; an unknown non-null cultivar adds a warning).
- **Shift out of year**: if the shifted window lies entirely outside the planning year (start after Dec 31 or end before Jan 1) the rule is skipped for that plant with `shift-out-of-year` and a warning; no one-day window is invented. A window that only partly overlaps the year keeps the overlapping part (the side that spills over is clamped to Jan 1 or Dec 31).
- **Caller duties**: validate the garden with `gardenSnapshotSchema.parse` before calling (duplicate plant ids would give duplicate `proposalId`s; the engine does not re-check). `planVersion` is computed over the inputs after normalising `scope` (undefined becomes `{}`) and `springOffsetDays` (undefined becomes 0); recompute it with `computePlanVersion({today, scope: scope ?? {}, springOffsetDays: springOffsetDays ?? 0, garden, rules})`. Nothing else is normalised: other differences (array order, extra keys) change the version.
- **Idempotency**: a snapshot task with the same `ruleId` and `plantId` and a `dueDate` in the year being planned, any status, skips the pair as `already-planned` (key `ruleId@plantId@yyyy`; the same rule next year is a new task).
- **Covered by the garden (app layer, `isCovered` in `src/lib/care/app-plan.ts`; Suggest and Accept both use it)**: a proposal is hidden when (1) a task of the series is due in the proposal's year (any status), or (2) an OPEN task of the series is due on or after the proposal's own due date, in that year or any later one (a task rescheduled forward). A done or skipped task never hides another year.
- **Ordering**: proposed by dueDate, species, plantLabel, ruleId, plantId; skipped by species, plantLabel, plantId, ruleId, reason; warnings sorted and de-duplicated.

## Known limitations (accepted for the MVP)

- `source.retrieved` is only checked to be a real date; no future-date or review metadata (reviewer, review date) is recorded per rule.
- Only the `LT-central` region is defined; `regions` is a free `CC-name` slug with no registry.
- Mapping dataset rules to the main-app plan features (stretch epic E10) is not designed here.
- Autumn shifts are not supported (see `springShiftable`).

## Unmapped varieties and group rules (AW-13)

The engine applies `["*"]` rules to every plant and group rules only to mapped
varieties; a rule cannot say "only when no group rule matches". To make sure an
unmapped Potato still gets a harvest task, `potato.harvest.any` is a wide `["*"]`
harvest rule and the group rules (`potato.dig.early`, `potato.lift.maincrop`)
are narrower `other` reminders, not second harvest tasks. Trade-off: mapped
plants get the wide harvest task plus a group reminder; the exact harvest date is
not group-specific. Tomato has a `["*"]` harvest rule; its support rules are
group-specific, so an unmapped tomato gets no support task.

## Reusing this dataset and the plan engine (AW-46)

The dataset (`data/care-rules/*.json`, `data/varieties.json`) and the plan engine
(`src/lib/care/`) are built to be reused without the Garden Journal app. See
[`agent/OPEN-ASSETS.md`](../../agent/OPEN-ASSETS.md) for the licence record, the source list and the
submission text. This section is the how-to.

### What you get

| Asset | Where | Notes |
|---|---|---|
| Rules, 13 species | `data/care-rules/<species>.json` | Every rule has a title and reason in `en` and `lt`, a window, a recurrence, a source (title, URL, retrieval date) |
| Varieties to groups | `data/varieties.json` | Cultivar name (case and diacritic insensitive) to variety group |
| JSON Schema | `data/care-rules/rules.schema.json` | For editors and other languages. Generated: `npm run care:schema` |
| Validation | `src/lib/care/schema.ts` (Zod, source of truth), `dataset-lint.ts` | Rejects typos, bad windows, missing sources, spraying text with doses or products |
| Plan engine | `src/lib/care/plan.ts`, `rules.ts` | Pure functions: garden snapshot and rules in, `{planVersion, proposed, skipped, warnings}` out. No database, no network, no `node:*`; `today` is always an argument |
| Page object | `src/lib/care/agent-page.ts` | The browser-safe layer the agent's actions call |
| Shared read | `public/agent/bridge/` | Other agent sites can query the rules; see `agent/README.md` |

### Using the data from another project

1. Copy `data/care-rules/*.json` (skip files starting with `_`) and `data/varieties.json`.
2. Validate with `rules.schema.json` in any language, or with `careRuleSetSchema` and
   `varietiesFileSchema` from `src/lib/care/schema.ts` in TypeScript.
3. For plans, call the engine in `plan.ts` with a `GardenSnapshot` (validate it with
   `gardenSnapshotSchema.parse` first, see "Plan engine contracts") and the parsed rule set.
4. Keep the `source` of each rule when you show it, and keep the spraying label notice
   (`SPRAYING_LABEL_NOTICE`). Windows are a Vilnius baseline (`LT-central`); other regions are
   not defined yet.

### Adding or changing rules

1. Pick the species file (`<species>.json`). For a new species add its id to `CARE_SPECIES` in
   `src/lib/care/schema.ts`, add the file, and add a row to the species table above.
2. Copy a rule from `_example.json` and fill every field (see "Care rule fields"). The id is
   `<species>.<topic>.<variant>` and is never renamed once published.
3. Read the source yourself and record its title, URL and retrieval date. No source, no rule.
   Write `reason` in your own words in both languages; do not copy source text.
4. Spraying rules: timing and purpose only, `safety: "label-notice"`, never a product, active
   ingredient, dose or interval.
5. Map new cultivars in `data/varieties.json` with a source (see "Sources and caveats").
6. Run `npm test -- src/lib/care` (schema, dataset lint, plan tests), then `npm run care:schema` if
   the schema changed, and add an entry to `CHANGELOG.md` in this folder.
7. If you added a species file, add its import to `agent/src/bridge/care-data.js` and run
   `npm run agent:build`: the shared read bundles the rules. `agent:test` fails if the list is
   out of date.

### Licence

Not decided yet. The recommendation, the check of the sources and the open decision are in
[`agent/OPEN-ASSETS.md`](../../agent/OPEN-ASSETS.md). Until a licence file is added to the repository, no
reuse licence is granted.

## Postgres import (AW-53)

The JSON stays the source of truth; the database holds a read-only mirror for the signed-in app.

```bash
npm run db:migrate     # creates care_species, care_variety_group, care_source, care_rule, care_variety
npm run db:seed:care   # loads data/care-rules/*.json + data/varieties.json
```

- `db:seed:care` is separate from `db:seed` (plant catalog) and is not part of the build or the production deploy; nobody is seeded until someone runs it against a chosen database.
- Loader: `src/lib/care/db-loader.ts` (script `src/db/seed-care.ts`). It validates every file with the same Zod schemas as CI (`careRuleSetSchema`, `varietiesFileSchema`, `checkVarietyGroups`) first. Any problem throws, the script exits non-zero, and nothing is written. Valid data is written in one transaction.
- Idempotent: upserts (`ON CONFLICT DO UPDATE`) keyed by stable ids: species id, `(species, group)`, rule id, `<species>:<normalised variety name>`, and a hash of `(url, title, retrieved)` for sources (rules with an identical source share one row). Running twice gives identical row counts and no duplicates.
- Mirror semantics: rows whose id is no longer in the JSON are deleted in the same transaction (removing a species cascades to its groups, rules and varieties; unused sources are removed). Never rename a published rule id: the rename would delete and recreate the row.
- Column mapping: `appliesTo` becomes `variety_groups`, `age_min_years`, `age_max_years`, `regions`; `window` becomes `window_from`/`window_to` (`MM-DD`); `recurrence` is `jsonb`; bilingual text is `_en`/`_lt` columns; `taskType` uses the existing `task_type` enum.
