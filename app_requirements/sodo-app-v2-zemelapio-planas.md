# V2 reikalavimai: sodo planas ant žemėlapio

> Statusas: juodraštis, 2026-12-16. Dizainas: Design drobė „Garden Journal — dabartiniai dizainai pagal flow“, puslapis **V2 — žemėlapio planas** (perdaryta versija).
> Šis dokumentas papildo [sodo-app-tech-spec.md](sodo-app-tech-spec.md) ir [sodo-app-dizaino-reikalavimai.md](sodo-app-dizaino-reikalavimai.md).

## 0. Priimti sprendimai

| Data | Sprendimas | Pasekmė |
|---|---|---|
| 2026-12-23 | **Google Maps pašalintas (IMG-11).** Planas ant įkelto paveikslėlio arba tuščias planas. Šiame dokumente Google Maps, Places ir `NEXT_PUBLIC_GOOGLE_MAPS_*` aprašymai nebegalioja. | Esami sodai, sukurti ant žemėlapio, išlaiko kontūrą, lysves, augalus, užduotis ir įrašus; neteko tik palydovinio fono. Paveikslėlio pridėjimas prie jų kol kas neįgyvendintas. |
| 2026-12-16 | **Google žemėlapis naudojamas tik kaip fonas.** Automatinio objektų atpažinimo nėra. | Ribas ir objektus žymi naudotojas. Iš Google nieko nesaugome; žemėlapis rodomas per Maps JavaScript API su matomu logotipu ir priskyrimu. |
| 2026-12-16 | **Vedlys — 2 žingsniai** (sklypas → pavadinimas). Objektai žymimi plane, ne vedlyje. | Viena žymėjimo sąsaja vietoj dviejų. |
| 2026-12-16 | **Planas per visą ekraną**, valdikliai plaukia virš žemėlapio. | Nėra konflikto tarp puslapio slinkimo ir žemėlapio tempimo. |
| 2026-12-16 | **Greitas žymėjimas**: pasirinktas tipas lieka aktyvus, detalės pildomos vėliau. | 14 medžių = 14 bakstelėjimų, ne 14 formų. |
| 2026-12-16 | **Vienas filtrų modelis**: kelių pasirinkimų filtrai + mažas fono meniu. | Atskiro sluoksnių lapo nėra. |
| 2026-12-16 | **6 pagrindiniai objektų tipai**, likę — po „Daugiau“. | Paprastesnis pasirinkimas. |
| 2026-12-16 | **Darbai ir įrašai siejami su bet kuriuo objektu**, ne tik su lysve ar augalu. | Schemos pakeitimai `task`, `progress_log`, `plant` (§5). |

## 1. Tikslas

Šiandien naujas sodas kuriamas nurodant abstraktų tinklelį (`grid_cols` × `grid_rows`), o lysvės dedamos ant tuščio langelių lauko. V2 tikslas: plane rodyti **tikrą sklypą**:

1. Kurdamas sodą naudotojas sklypą randa Google žemėlapyje ir pažymi jo ribas.
2. Plotas skaičiuojamas automatiškai pagal ribas.
3. Plano fonas — šiek tiek blankesnis Google palydovinis vaizdas.
4. Plane naudotojas greitai pažymi medžius, krūmus, lysves, šiltnamį, pastatus ir kt. Veja = likusi sklypo dalis (automatiškai).
5. Kiekvieną tipą galima rodyti arba paslėpti.
6. Objektus galima dėti ir ten, kur senoje nuotraukoje jų nėra.
7. Visur — pridėjime, žymėjime, filtruose, sąraše, darbuose ir įrašuose — naudojamas **tas pats objektų katalogas**.

## 2. Ekranai ir flow

| Flow | Artboard'ai | Esmė |
|---|---|---|
| 1. Naujas sodas | `v2-new-Locate`, `v2-new-Adjust`, `v2-new-Name`, `v2-new-SearchError`, `v2-new-BoundaryError` | Paieška ir ribos viename žemėlapyje; stačiakampis pagal nutylėjimą; lupa; pavadinimas iš adreso; klaidų būsenos. |
| 2. Planas | `v2-plan-FirstRun`, `v2-plan-Map`, `v2-plan-Add`, `v2-plan-Mark`, `v2-plan-DrawArea`, `v2-plan-Filters`, `v2-plan-List`, `v2-plan-Object` | Pilno ekrano žemėlapis, „+“ = objektas, greitas žymėjimas, filtrai, sąrašo vaizdas, pusės lapo kortelė. |
| 3. Objektas | `v2-object-Page`, `v2-object-Edit` | Bendras objekto puslapis (pakeičia `/beds/[id]`), rūšis iš katalogo. |
| 4. Susiję ekranai | `v2-home-Dashboard`, `v2-home-QuickAdd`, `v2-tasks-List`, `v2-tasks-Form`, `v2-progress-Form`, `v2-settings`, `v2-home-Empty` | Apžvalga su mini žemėlapiu, darbai ir įrašai su objektais, nustatymai su sklypu. |
| 5. Rolės ir būsenos | `v2-plan-Viewer`, `v2-plan-NoMap`, `v2-plan-Dark`, `v2-plan-Desktop` | Stebėtojas, be žemėlapio, tamsi tema, kompiuteris. |
| 6. V1 sodų perkėlimas | `v2-migrate-Banner`, `v2-migrate-Place` | Kvietimas susieti ir seno tinklelio uždėjimas ant žemėlapio. |
| 7. Katalogas | `v2-Catalog` | 6 pagrindiniai + 5 po „Daugiau“ + veja (auto). |

## 3. Funkciniai reikalavimai

### 3.1 Naujo sodo vedlys (2 žingsniai)

- **R1.1** 1 žingsnis — viename žemėlapyje: paieškos laukas viršuje (Google Places Autocomplete), žemėlapis centruojamas pagal įrenginio vietą (jei leista) arba Lietuvos centrą.
- **R1.2** Ribos pradžioje rodomos kaip stačiakampis ekrano centre. Kampus galima tempti; „+“ kraštinės viduryje prideda kampą; ilgas paspaudimas ant kampo jį pašalina (mažiausiai 3 kampai).
- **R1.3** Tempiant kampą rodoma lupa (padidintas vaizdas po pirštu), kad tašką būtų galima padėti tiksliai.
- **R1.4** Realiu laiku rodomas plotas (m² ir arai), perimetras ir kampų skaičius. Plotas skaičiuojamas geodeziškai (pvz. `@turf/area`).
- **R1.5** Ribos, kurios kertasi, pažymimos raudonai, o „Toliau“ išjungiamas su paaiškinimu (`v2-new-BoundaryError`).
- **R1.6** Jei vieta neleista arba adresas nerastas, rodomas aiškus pranešimas ir galimybė pastumti žemėlapį ranka (`v2-new-SearchError`).
- **R1.7** 2 žingsnis: sklypo peržiūra, plotas, adresas ir pavadinimas, pasiūlytas iš adreso („Sodas Sodų gatvėje“) ir redaguojamas. „Sukurti sodą“ veda į planą (R2.9).
- **R1.8** Google logotipas ir priskyrimas visada matomi, jų neuždengia jokie lapai ar kortelės.

### 3.2 Planas per visą ekraną

- **R2.1** Žemėlapis užima visą ekraną; viršutinė juosta, filtrai, valdikliai ir apatinė navigacija plaukia virš jo (stiklo efektas).
- **R2.2** Fonas — Google Maps JavaScript API (`mapTypeId: "satellite"`). Blankumas — permatomas `--background` sluoksnis (0–100 %, pagal nutylėjimą 55 %, tamsioje temoje 35 %). Pati nuotrauka nekeičiama.
- **R2.3** Objektai piešiami kaip Google Maps overlay (`Polygon`, `Circle`, `Polyline`, `AdvancedMarkerElement` arba `OverlayView`) pagal katalogo spalvą ir geometriją.
- **R2.4** Valdikliai: tempti, pinch, +/−, „Mano vieta“, mastelio juosta.
- **R2.5** Perjungiklis „Žemėlapis / Sąrašas“. Sąrašas: paieška, objektai sugrupuoti pagal tipą su kiekiais, ploto santrauka. Tai ir prieinama alternatyva žemėlapiui (klaviatūra, ekrano skaitytuvai).
- **R2.6** Bakstelėjus objektą atsidaro pusės lapo kortelė: tipas, matmenys, darbų ir įrašų skaičius, derlius; mygtukai „Atidaryti“ (→ objekto puslapis), „Redaguoti“, „Perkelti“. Patraukus aukštyn atsidaro pilnas puslapis.
- **R2.7** Perkėlimas ir dydžio keitimas — tik `owner` ir `editor` (`can(role, "editContent")`). Pasirinkus objektą rankenėlės matomos ir telefone.
- **R2.8** Jei žemėlapis neužsikrauna (nėra interneto, kvota, raktas), planas rodomas be fono su pranešimu (`v2-plan-NoMap`). Visi duomenys yra mūsų DB.
- **R2.9** Pirmą kartą atidarius ką tik sukurtą sodą rodoma užuomina „Bakstelėkite +, kad pažymėtumėte medžius, lysves ir šiltnamį“ (`v2-plan-FirstRun`). Kartą uždaryta, ji daugiau nerodoma (`localStorage`).

### 3.3 Filtrai ir fonas

- **R3.1** Filtrai po viršutine juosta: po vieną kiekvienam sode esančiam tipui, su kiekiu. Kiekvienas filtras įjungiamas ir išjungiamas atskirai (kelių pasirinkimų). Pagal nutylėjimą visi įjungti.
- **R3.2** Mažas fono meniu (sluoksnių ikona): žemėlapio fonas įjungtas/išjungtas, ryškumas, pavadinimų rodymas.
- **R3.3** Būsena saugoma kiekvienam naudotojui ir sodui atskirai (`localStorage`, `gj:plan:<gardenId>`).

### 3.4 Objektų pridėjimas ir greitas žymėjimas

- **R4.1** Plano ekrane apatinis „+“ atidaro lapą „Ką pažymėti?“: 6 pagrindiniai tipai, „Daugiau tipų“, taip pat „Naujas darbas“ ir „Naujas įrašas“. Atskiro „+ Objektas“ mygtuko antraštėje nėra.
- **R4.2** Taškiniai tipai (medis, krūmas, augalas, kita) — **greitas žymėjimas**: viršuje juosta „Žymite medžius · Pažymėta 14 · Atšaukti · Baigti“, apačioje tipų juosta tipui pakeisti. Kiekvienas bakstelėjimas iškart sukuria objektą su numatytu skersmeniu. Rūšis ir kitos detalės pildomos vėliau.
- **R4.3** Plotų tipai (lysvė, šiltnamis, pastatas, daržas, vanduo): stačiakampis su tempiamais kampais arba matmenys metrais (+/−). Plotas rodomas automatiškai.
- **R4.4** Linijų tipai (takas, gyvatvorė / tvora): brėžiama taškais, ilgis rodomas automatiškai.
- **R4.5** Veja nebrėžiama: ji lygi sodo riboms atėmus visus plotinius objektus ir perskaičiuojama serveryje po kiekvieno pakeitimo.
- **R4.6** Kitose skiltyse (Pradžia, Darbai, Progresas) „+“ atidaro „Pridėti“ lapą su „Naujas darbas“, „Naujas įrašas“ ir „Naujas objektas plane“.

### 3.5 Objekto puslapis (`/objects/[id]`)

- **R5.1** Vienas puslapis bet kuriam tipui: antraštė su ikona, mini žemėlapis su pažymėtu objektu, „Redaguoti“ ir „Rodyti plane“.
- **R5.2** Faktų blokas pagal tipą (medžiui: sodinta, lajos Ø, derliaus ir genėjimo laikas iš katalogo).
- **R5.3** Darbai (su „+ Naujas“, iš anksto susietu su objektu), derlius pagal metus (iš `progress_log.metrics.harvestKg`), įrašai su nuotraukomis.
- **R5.4** Lysvėms puslapis papildomai rodo augalų sąrašą (dabartinis `/beds/[id]` turinys). `/beds/[id]` nukreipia į `/objects/[objectId]`.
- **R5.5** Redagavimo forma: rūšis su paieška kataloge, veislė, sodinimo metai, skersmuo, tipo keitimas.

### 3.6 Susiję ekranai

- **R6.1 Pradžia:** „Sodo apžvalga“ — mini žemėlapis, plotas, objektų kiekiai, veja. „Artimiausias derlius“ apima ir medžius bei krūmus. Šiandienos darbai rodo objekto žymą.
- **R6.2 Darbai:** antraštė „Darbai“ + „Naujas“ vienoje eilutėje, segmentai „Sąrašas / Kalendorius“ — atskiroje, per visą plotį (V1 netilpo). Eilutėse rodoma objekto žyma (ikona + pavadinimas).
- **R6.3 Darbo forma:** laukai „Susieti su lysve“ ir „Susieti su augalu“ pakeičiami vienu lauku „Objektas“ — paieška, sugrupuota pagal tipą, ir „Pasirinkti žemėlapyje“. Pasikartojimas ir pastabos lieka po „Daugiau“.
- **R6.4 Progreso įrašas:** laukas „Objektas“ vietoj „Lysvė / Augalas“; datos laukas vadinamas „Data“ (V1 klaida); limitas rodomas kaip „Limitas — 10 nuotraukų“.
- **R6.5 Nustatymai:** skiltis „Sklypas“ (peržiūra, plotas, perimetras, „Redaguoti ribas“, „Pasukti planą“), „Bendra“ (pavadinimas, adresas, fono ryškumas pagal nutylėjimą), „Nariai“, „Pavojinga zona“. Tinklelio ir ploto laukų nebėra. Redaguojant rodomas pranešimas „Išsaugota“, ne „Sodas sukurtas“ (V1 klaida).
- **R6.6 Pradžia be sodo:** „Pradėkime nuo sklypo“ → vedlys; nuoroda „Turiu kvietimą į sodą“.
- **R6.7 Stebėtojas:** plane nėra „+“, rankenėlių ir redagavimo mygtukų; rodoma žyma „Stebėtojas · tik peržiūra“.
- **R6.8 Kompiuteris (≥ 768 px):** objekto kortelė rodoma šoniniame skydelyje dešinėje, ne apatiniame lape; filtrai vienoje eilutėje virš žemėlapio.

## 4. Bendras objektų katalogas

Vienas TypeScript šaltinis `src/lib/garden-objects.ts`: tipas → ikona (Lucide), spalvos CSS kintamasis, geometrija, žymėjimo būdas, ar pagrindinis, numatyti laukai. Iš jo generuojami pridėjimo lapas, greito žymėjimo juosta, filtrai, sąrašo grupės ir objekto pasirinkimas darbuose bei įrašuose; Zod `enum` validuoja serverio veiksmus.

| Tipas (`kind`) | LT | Geometrija | Žymėjimas | Grupė |
|---|---|---|---|---|
| `bed` | Lysvė | Stačiakampis (gali būti pasuktas) | Brėžti kampais | Pagrindinis |
| `tree` | Medis | Taškas + spindulys | Bakstelėti | Pagrindinis |
| `bush` | Krūmas | Taškas + spindulys | Bakstelėti | Pagrindinis |
| `greenhouse` | Šiltnamis | Stačiakampis | Brėžti kampais | Pagrindinis |
| `building` | Pastatas | Daugiakampis | Brėžti kampais | Pagrindinis |
| `other` | Kita | Taškas arba plotas | Bakstelėti arba brėžti | Pagrindinis |
| `patch` | Daržas | Daugiakampis | Brėžti kampais | Daugiau |
| `plant` | Augalas | Taškas | Bakstelėti | Daugiau |
| `path` | Takas | Linija | Brėžti liniją | Daugiau |
| `hedge` | Gyvatvorė / tvora | Linija | Brėžti liniją | Daugiau |
| `water` | Tvenkinys | Daugiakampis | Brėžti kampais | Daugiau |
| `lawn` | Veja | Daugiakampis (išvestinis) | Automatiškai | — |

Spalvos pridedamos prie `globals.css` kaip `--object-<kind>`, su šviesia ir tamsia versija. Lysvių spalvos pagal augalų šeimą (`--family-*`) lieka.

## 5. Duomenų modelio pakeitimai (`src/db/schema.ts`)

### 5.1 `gardens`

| Laukas | Tipas | Pastaba |
|---|---|---|
| `boundary` | `jsonb` (GeoJSON Polygon, WGS84) | naudotojo pažymėtos ribos; `null` V1 sodams |
| `area_m2` | `numeric` | skaičiuojama serveryje; pakeičia `size_m2` |
| `address` | `text` | iš paieškos; pakeičia `location` |
| `origin_lat`, `origin_lng` | `double precision` | lokalios metrų sistemos pradžia |
| `bearing_deg` | `real` default 0 | plano pasukimas |
| `map_veil` | `smallint` default 55 | numatytas blankumas, % |

Iš Google nesaugome jokių nuotraukų ar iš jų išvestų duomenų.

### 5.2 Nauja lentelė `garden_object`

```ts
export const objectKind = pgEnum("object_kind", [
  "bed", "patch", "tree", "bush", "plant", "greenhouse",
  "lawn", "building", "hedge", "path", "water", "other",
]);

export const gardenObjects = pgTable("garden_object", {
  id: id(),
  gardenId: text("garden_id").notNull().references(() => gardens.id, { onDelete: "cascade" }),
  kind: objectKind("kind").notNull(),
  name: text("name"),
  catalogId: text("catalog_id").references(() => plantCatalog.id, { onDelete: "set null" }), // medis, krūmas, augalas
  geometry: jsonb("geometry").notNull(),   // lokalūs metrai, žr. žemiau
  attributes: jsonb("attributes").notNull().default({}), // tipo laukai: veislė, sodinimo metai… (Zod pagal kind)
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("garden_object_garden_idx").on(t.gardenId, t.kind)]);
```

Geometrija (Zod discriminated union, `src/lib/validation.ts`), visi dydžiai metrais nuo `gardens.origin`:

- `{ type: "point", x, y, r? }` — medis, krūmas, augalas, kita;
- `{ type: "rect", x, y, w, h, rot }` — lysvė, šiltnamis; `x, y` yra stačiakampio centras, `w` driekiasi išilgai x (rytai), `h` išilgai y (šiaurė), `rot` — laipsniai prieš laikrodžio rodyklę (y į viršų) apie centrą; kampus skaičiuoja `rectToRing` (`src/lib/lawn.ts`);
- `{ type: "polygon", points: [x,y][] }` — daržas, pastatas, vanduo;
- `{ type: "multipolygon", polygons: [{ outer: [x,y][], holes: [x,y][][] }] }` — tik išvestinė veja (serveris; vartotojas negali pateikti);
- `{ type: "line", points: [x,y][], width? }` — takas, gyvatvorė.

### 5.3 Lysvės, augalai, darbai, įrašai

- **`beds`** lieka kaip lysvės detalių lentelė (saulė, dirvožemis, pastabos), bet gauna `object_id` (unikalus, `garden_object.kind = bed`). `grid_x/y/w/h` paliekami tik V1 sodams.
- **`plant`**: `bed_id` tampa **neprivalomas** (dabar `notNull`) ir pridedamas `object_id` — augalas gali augti lysvėje arba būti pavienis / šiltnamyje. Patikra: bent vienas iš jų užpildytas.
- **`task`**: pridedamas `object_id` (`on delete set null`). `bed_id` ir `plant_id` lieka; formoje rodomas tik „Objektas“.
- **`progress_log`**: pridedamas `object_id` (`on delete set null`).
- **`plant_catalog`**: pridedamas `category` (`vegetable | herb | berry | fruit_tree | shrub | ornamental`), o `seed.ts` papildomas vaismedžiais ir krūmais (obelis, kriaušė, slyva, vyšnia, trešnė, svarainis, šaltalankis, aronija, lazdynas…) su derliaus ir genėjimo mėnesiais. Dabar kataloge 42 įrašai ir vaismedžių nėra.

Po schemos pakeitimų: `npm run db:generate`, tada `npm run db:migrate` Neon dev šakoje.

## 6. Serverio veiksmai ir moduliai

Pagal esamas konvencijas: `src/actions/`, `requireGardenAccess(gardenId, action)`, `ActionResult`, klaidos — `errors.*`.

| Veiksmas | Failas | Teisė |
|---|---|---|
| `createGardenFromMap({ name, address, boundary })` | `src/actions/gardens.ts` | prisijungęs |
| `updateGardenBoundary(gardenId, boundary)` | `src/actions/gardens.ts` | `manageGarden` |
| `createObject / createObjects (greitas žymėjimas, paketu) / updateObject / deleteObject` | `src/actions/objects.ts` | `editContent` |
| `linkV1Plan(gardenId, { cellM, rotationDeg, offset })` | `src/actions/migrate.ts` | `manageGarden` |

Vejos daugiakampis perskaičiuojamas toje pačioje transakcijoje, kurioje keičiamas plotinis objektas.

Moduliai:

- `src/lib/geo.ts` — WGS84 ↔ metrai, plotas, perimetras, savęs kirtimo patikra (+ `geo.test.ts`);
- `src/lib/garden-objects.ts` — katalogas (§4);
- `src/lib/lawn.ts` — veja = riba − plotai (pvz. `polygon-clipping`) (+ `lawn.test.ts`);
- `src/components/plan/` — `GoogleMapBackground` (`@vis.gl/react-google-maps`), `ObjectLayer`, `PlanFilters`, `BackgroundMenu`, `AddObjectSheet`, `QuickMark`, `DrawArea`, `ObjectPeek`, `ObjectList`, `BoundaryEditor` (su lupa);
- `src/components/objects/ObjectPicker` — paieška + grupės + „Pasirinkti žemėlapyje“ (darbams ir įrašams);
- `src/app/[locale]/(app)/objects/[objectId]/page.tsx` — objekto puslapis;
- `src/app/[locale]/(app)/gardens/new/` — 2 žingsnių vedlys (būsena kliente, vienas serverio veiksmas).

Aplinka: `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` ir `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` į `.env.example`. Raktą apriboti HTTP referrer'iais ir tik Maps JavaScript, Places ir Geocoding API.

CLAUDE.md eilutė „Plan editor — CSS grid + dnd-kit (no canvas library)“ turi būti pakeista kartu su kodu: V2 plano redaktorius yra Google Maps su overlay; dnd-kit lieka tik V1 sodams.

## 7. V1 sodų perkėlimas

- **R7.1** V1 sodai (`boundary = null`) veikia kaip anksčiau. Plane savininkui rodoma kortelė „Naujiena: planas ant žemėlapio“ su „Susieti“ ir „Vėliau“ (`v2-migrate-Banner`).
- **R7.2** „Susieti“: pirmiausia vedlio 1 žingsnis (ribos), tada senas tinklelis uždedamas ant žemėlapio kaip vienas permatomas blokas, kurį galima tempti, sukti ir keisti langelio dydį metrais (`v2-migrate-Place`). Išsaugojus kiekviena lysvė tampa `garden_object` (`kind = bed`) su metrinėmis koordinatėmis.
- **R7.3** Stebėtojai ir redaktoriai kortelės nemato; jiems planas lieka V1, kol savininkas nesusieja.

## 8. Rizikos ir likę klausimai

1. **Google sąlygos.** Patikrinti dabartinėse Google Maps Platform sąlygose: (a) ar naudotojo vykdomas savo sklypo ribų ir objektų žymėjimas ant palydovinio vaizdo leidžiamas; (b) ar permatomas blankinimo sluoksnis virš žemėlapio leidžiamas — logotipas ir priskyrimas turi likti virš jo.
2. **Kaina.** Maps JavaScript API apmokestinamas už užkrovimą. Nekurti žemėlapio iš naujo keičiant skirtukus; sąrašo vaizdas ir išjungtas fonas žemėlapio nekrauna; mini žemėlapiai (Pradžia, objekto puslapis, nustatymai) — Maps Static API arba vektorinis eskizas be fono. Biudžeto įspėjimas Google Cloud konsolėje.
3. **Tikslumas.** Palydovinio vaizdo poslinkis 1–3 m — objektai turi būti lengvai pastumiami, ribos redaguojamos.
4. **Privatumas.** Koordinatės yra asmens duomenys: rodyti tik nariams, neįtraukti į `/join/[token]` ir viešus URL; paminėti privatumo politikoje, kad žemėlapio užklausos siunčiamos Google.
5. **Ateitis.** Jei prireiks automatinio objektų siūlymo — reikės kito nuotraukų šaltinio su tinkama licencija. Schema pasiruošusi: pakaks pridėti `source` ir `confidence`.

## 9. Kopija ir i18n

Nauji tekstai — `messages/lt.json` ir `messages/en.json` (raktai sutampa): `map.*` (vedlys, valdikliai, klaidos), `objects.*` (tipai, žymėjimas), `plan.*` (filtrai, sąrašas, užuomina). Klaidos: `errors.boundaryInvalid`, `errors.boundaryTooSmall`, `errors.mapUnavailable`, `errors.addressNotFound`.

## 10. Priėmimo kriterijai

- [ ] Naujas sodas sukuriamas per 2 žingsnius be tinklelio laukų; plotas sutampa su ribomis (±1 %).
- [ ] Ribų žymėjimas veikia telefone: stačiakampis, „+“ kraštinėje, lupa, klaida kertantis.
- [ ] Planas užima visą ekraną; Google logotipas ir priskyrimas visada matomi.
- [ ] 14 medžių pažymima 14 bakstelėjimų be formų; atšaukimas veikia.
- [ ] Filtrai įjungiami po kelis; fono ryškumas keičiamas ir išsaugomas.
- [ ] Sąrašo vaizdas rodo visus objektus su paieška ir veikia su klaviatūra bei ekrano skaitytuvu.
- [ ] Darbą ir progreso įrašą galima susieti su medžiu, šiltnamiu ar kitu objektu; objekto puslapyje matomi jo darbai, įrašai ir derlius.
- [ ] Kataloge yra vaismedžiai; medžio rūšis pasirenkama iš katalogo.
- [ ] Veja perskaičiuojama po kiekvieno plotinio objekto pakeitimo.
- [ ] Stebėtojas negali nieko pridėti ar perkelti.
- [ ] Be žemėlapio planas rodomas su visais objektais.
- [ ] V1 sodai veikia, kol nesusieti; susiejus lysvės išlaiko augalus, darbus ir įrašus.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` praeina; nauji `geo.test.ts` ir `lawn.test.ts`.
