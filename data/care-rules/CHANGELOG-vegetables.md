# Care rules changelog: vegetables (AW-13)

Merged into `CHANGELOG.md` by the orchestrator. Dated 2026-12-29 (submission period).

- Added `tomato.json` (9 rules, variety groups `determinate` / `indeterminate`).
- Added `cucumber.json` (8 rules, no variety groups).
- Added `potato.json` (9 rules, variety groups `early` / `maincrop`; a wide `*` harvest rule covers unmapped varieties, group rules are narrower reminders).
- Added `carrot.json` (6 rules, no variety groups); species `carrot` added to `CARE_SPECIES` as the
  optional 13th species (issue AW-13 asks for "one additional vegetable from the seeded catalog").
- Regenerated `rules.schema.json`; README species table updated.
- Sources: LAMMC IKOK guides (potato, field cucumber, greenhouse tomato), Visuotinė lietuvių
  enciklopedija (tomato, potato), RHS grow-your-own guides (tomato, potato, cucumber, carrot).
  All retrieved 2026-12-29. Lithuanian text needs native review before release.
- QA fixes: removed unsourced claims, labelled all RHS rules as UK guidance, moved the cucumber top-up feed window, made the carrot fly cover start with sowing.
