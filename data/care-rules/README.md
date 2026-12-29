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
5. AW-16 adds the lint: denylist for dose patterns (`ml/l`, `g/10 l`, `%`) and
   product names in spraying text.

## Species list (12, final for the MVP)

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
- **Skip reasons**: `no-rule-for-species`, `variety-group-mismatch`, `age-out-of-range`, `age-unknown`, `region-mismatch`, `window-passed`, `already-planned`.
- **Planted year unknown**: `plantedYear` is nullable (default null); see `ageYears` above.
- **Scope and output**: `planScopeSchema` (plantIds, species, taskTypes, from, to), `springOffsetDaysSchema`, `carePlanResultSchema` = `{planVersion, proposed, skipped, warnings}`.
- **`planVersion`**: `computePlanVersion({today, scope, springOffsetDays, garden, rules})` returns `pv1-<14 hex>`, a deterministic hash of the canonical (key-sorted) JSON of the inputs. Site actions compare it for stale-plan detection. Not a security primitive.

## Known limitations (accepted for the MVP)

- `source.retrieved` is only checked to be a real date; no future-date or review metadata (reviewer, review date) is recorded per rule.
- Only the `LT-central` region is defined; `regions` is a free `CC-name` slug with no registry.
- Mapping dataset rules to the main-app plan features (stretch epic E10) is not designed here.
- Autumn shifts are not supported (see `springShiftable`).
