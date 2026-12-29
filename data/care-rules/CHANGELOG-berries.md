# Care rules changelog: berries (AW-12, issue #54)

The orchestrator merges this into `CHANGELOG.md` once AW-11 lands.

## 2026-12-29

- Added `red-currant.json`, `black-currant.json`, `gooseberry.json`, `raspberry.json`, `strawberry.json`.
- Raspberry groups: `summer`, `autumn` (remontant). Strawberry groups: `june-bearing`, `everbearing`.
- Sources are public pages opened on 2026-12-29: LAMMC IKOK raspberry guide (Lithuania), Luke/SataVarMa strawberry autumn care (Finland), RHS (UK) fruit pages. Where only a UK source gives a date, the rule says "RHS (UK)" and uses a narrower window.
- Not scheduled for lack of a source: strawberry and currant spraying, winter protection, currant and gooseberry fertilising beyond early spring.
- Lithuanian text needs native review before release.

## 2026-12-29 (content QA fixes)

- `strawberry.renovate.post-harvest`: now optional wording, states the mixed trial outcomes (no effect, a third loss, reduced yield and berry size) and that the source is a conference slide from a cooler climate; window starts 07-20.
- `strawberry.fertilize.autumn-nitrogen`: marked preliminary and still under trial in the source.
- Currant `fertilize.early-spring`: wording now says the RHS (UK) gives mulch as November to February and no feeding date; late March is a conservative Vilnius start.
- `gooseberry.spray.sawfly` became `gooseberry.inspect.sawfly` (type `other`, no safety flag, hand-picking only). The only spraying rule in the berry files is now `raspberry.spray.bud-moth`.
- Harvest rules that differ from `src/db/catalog-data.ts` now say the catalog shows only the main season. `catalogName` set for strawberry (Braškės), raspberry (Avietės), black currant (Juodieji serbentai), gooseberry (Agrastai); red currant has no catalog entry.
- Raspberry: bud-moth lt title "Avietinė pumpurinė kandis", class word "insecticide" replaced by "treatment"; remontant cut-all starts 03-15; summer harvest starts 07-01.
