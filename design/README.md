# Dizainai

Garden Journal ekranų maketai, sukurti Claude Design drobėje
„Garden Journal — dabartiniai dizainai pagal flow“
(<https://claude.ai/artifact/XXnT5kHiqpVnxn4QurHwTe>, privati — matoma tik savininkui).
Šiame aplanke yra drobės kopija, išsaugota 2026-12-16 (drobės versija `1797409053-fd76`).

Reikalavimai kodui: [../app_requirements/sodo-app-v2-zemelapio-planas.md](../app_requirements/sodo-app-v2-zemelapio-planas.md).

## Turinys

| Kelias | Kas tai |
|---|---|
| `canvas/canvas.json` | Drobės indeksas: puslapiai, artboard'ų vietos, lipnūs lapeliai su pastebėjimais |
| `canvas/*.dc.html` | 64 ekranai (Design Component formatas) |
| `assets/gj.css` | Bendri stiliai — app spalvos ir komponentai, perkelti iš `src/app/globals.css` ir shadcn |
| `tools/gen.js`, `tools/v2b.js` | Generatorius, iš kurio ekranai buvo sukurti |

## Puslapiai

**V1 — dabartinis** (35 ekranai, failai be `v2-` priešdėlio): esama programa, atkurta iš kodo ir sugrupuota pagal flow:
prisijungimas, kvietimas, pirmas sodas, pradžia, planas ir lysvės, darbai, progresas, nustatymai.

**V2 — žemėlapio planas** (29 ekranai, `v2-*`): sodas ant Google žemėlapio (tik kaip fono):

| Grupė | Failai |
|---|---|
| Naujas sodas (2 žingsniai) | `v2-new-*` |
| Planas per visą ekraną | `v2-plan-FirstRun`, `-Map`, `-Add`, `-Mark`, `-DrawArea`, `-Filters`, `-List`, `-Object` |
| Objekto puslapis | `v2-object-*` |
| Susiję ekranai | `v2-home-*`, `v2-tasks-*`, `v2-progress-Form`, `v2-settings` |
| Rolės, būsenos, kompiuteris | `v2-plan-Viewer`, `-NoMap`, `-Dark`, `-Desktop` |
| V1 sodų perkėlimas | `v2-migrate-*` |
| Objektų katalogas | `v2-Catalog` |

## Pastabos

- Failai atsidaro tik Design drobėje: jiems reikia drobės vykdymo aplinkos (`support.js`), o stiliai ir paveikslėlis
  nurodomi drobės įkeltais adresais (`/_blob/…`). Stilių failo kopija yra `assets/gj.css`.
- Drobė yra pagrindinis šaltinis. Pakeitus ekranus drobėje, šį aplanką reikia atnaujinti iš naujo.
- `tools/gen.js` sugeneruoja artboard'us į `tools/project/` (`node design/tools/gen.js messages/lt.json`).
  V2 puslapio indeksas į `canvas.json` buvo sujungtas atskirai, todėl sugeneruotas `canvas.json` turi tik V1 dalį.
- V2 maketuose naudota palydovinė sklypo nuotrauka sąmoningai neįtraukta į repozitoriją (privatumas); ji yra tik privačioje drobėje.
