# Reikalavimai: AI padėjėjas programoje

> Statusas: juodraštis, 2026-12-30. English: [sodo-app-ai-padejejas.en.md](sodo-app-ai-padejejas.en.md).
> Rėmiausi `origin/main` kodu (`955bb7e`).
> Dizainas: Design drobė „Garden Journal — dabartiniai dizainai pagal flow“, puslapis **AI padėjėjas** (failai `ai-app-*` ir `ai-web-*`).
> Papildo [sodo-app-tech-spec.md](sodo-app-tech-spec.md) ir [sodo-app-v2-zemelapio-planas.md](sodo-app-v2-zemelapio-planas.md).

## 0. Sprendimai

| Data | Sprendimas | Pasekmė |
|---|---|---|
| 2026-12-30 | **API raktas saugomas tik naršyklėje.** | Rakto nėra DB, serverio veiksmuose ir žurnaluose. Kiekviename įrenginyje jį reikia įvesti atskirai. |
| 2026-12-30 | **Atsijungus raktas lieka naršyklėje.** | Jį pašalina pats naudotojas padėjėjo nustatymuose (R2.7). Bendro kompiuterio rizika priimta (R7.6). |
| 2026-12-30 | **Programos raktas atskiras nuo demo `/agent/`.** | Programa turi savo saugyklą naršyklėje ir nenaudoja demo `byok.js` (R7.5). |
| 2026-12-30 | **Padėjėjas rodomas ir V1 sodams.** | Darbai, augalai ir planai veikia; plano objektų ten nėra. |
| 2026-12-30 | Padėjėjas atidaromas **pokalbio mygtuku**, ne atskirame puslapyje. | Viešas demo `/agent/` lieka kaip yra. |

Kiti pasirinkimai šiame dokumente yra pasiūlymai. Neatsakyti klausimai surašyti 9 skyriuje.

## 1. Tikslas

Prisijungęs naudotojas bet kuriame programos puslapyje paspaudžia pokalbio mygtuką ir savo kalba klausia arba paprašo atlikti darbą savo **tikrame** sode. Dabartinis demo (`/agent/`) moka tik demonstracinį sodą, saugomą naršyklėje.

**Neįeina į pirmą versiją:** nuotraukų analizė ir ligų nustatymas, orų prognozė, preparatų ar dozių rekomendacijos, balso įvestis, pokalbių istorija serveryje, narių, kvietimų ir sodo nustatymų keitimas, objektų, darbų ar įrašų trynimas.

## 2. Ekranai

| Būsena | Telefonas | Web |
|---|---|---|
| Mygtukas | `ai-app-Closed` (su pirmo karto užuomina) | `ai-web-Closed` (su skaičiuku ir pranešimu) |
| Pirmas paleidimas | `ai-app-Setup` | `ai-web-Setup` |
| Pokalbio pradžia | `ai-app-Welcome` | `ai-web-Welcome` |
| Dirba | `ai-app-Working` | `ai-web-Working` |
| Patvirtinimas | `ai-app-Plan` | `ai-web-Plan` (prisegtas šone) |
| Įrašyta | `ai-app-Done` | `ai-web-Done` (prisegtas šone) |
| Nustatymai | `ai-app-Settings` | `ai-web-Settings` |
| Raktas nepriimtas | `ai-app-Error` | toks pats turinys mažame lange |

## 3. Funkciniai reikalavimai

### 3.1 Mygtukas ir langas

- **R1.1** Mygtukas rodomas visuose prisijungusio naudotojo puslapiuose, kai yra aktyvus sodas. Telefone jis virš apatinės juostos dešinėje, nuo 768 px – dešiniame apatiniame kampe. Dydis 56 × 56 px.
- **R1.2** Mygtukas slepiamas, kai atidarytas kitas lapas ar dialogas ir kai plane žymimi arba brėžiami objektai. Jis neuždengia plano valdiklių.
- **R1.3** Telefone langas iškyla iš apačios beveik per visą ekraną. Atsidarius klaviatūrai, žinutės laukas lieka matomas.
- **R1.4** Web versijoje langas yra 400 × 640 px, bet ne aukštesnis už matomą sritį. Mygtuku jis prisegamas šone (420 px) ir puslapio turinys susiaurėja. Pasirinktas vaizdas įsimenamas naršyklėje.
- **R1.5** `Esc` uždaro langą, fokusas grįžta į mygtuką. Telefone langas yra modalinis, web versijoje – ne: puslapiu galima naudotis toliau.
- **R1.6** Pereinant tarp programos puslapių pokalbis ir vykstantis darbas išlieka. Uždarius langą darbas tęsiasi, o baigus rodomas skaičiukas ir trumpas pranešimas.
- **R1.7** Perkrovus puslapį ar uždarius kortelę darbas nutrūksta. Jau įrašyti pakeitimai lieka. Naudotojui tai pasakoma, jei jis bando uždaryti kortelę darbo metu.
- **R1.8** Pirmą kartą prie mygtuko rodoma užuomina. Uždaryta ji daugiau nerodoma.

### 3.2 Prijungimas ir nustatymai

- **R2.1** Jei rakto nėra, atidarius langą rodomas prijungimo ekranas: tiekėjas, API raktas, modelis, „Išsaugoti ir pradėti“.
- **R2.2** Tiekėjų sąrašas atitinka tai, ką moka demo vykdymo aplinka. Numatyta: Otari ir `alibaba/qwen3.8-flash` (`DEFAULT_MODEL` faile `agent/src/about-models.js`).
- **R2.3** Kai tiekėjas tai palaiko (Otari, OpenRouter), galima prisijungti per tiekėją, rakto neįklijuojant.
- **R2.4** Raktas įvedamas `type="password"` lauke su rodymo mygtuku ir `autocomplete="off"`. Įrašius rodomi tik 4 paskutiniai simboliai.
- **R2.5** Prieš įrašant raktas patikrinamas bandomąja užklausa. Nepavykus nustatymai lieka lauke, rodoma priežastis. Taip pat tikrina mygtukas „Tikrinti ryšį“.
- **R2.6** Nustatymai atidaromi krumpliaračiu lango viršuje. Po raktu rašoma: „Saugomas tik šioje naršyklėje. Kitame įrenginyje įveskite jį iš naujo.“
- **R2.7** „Ištrinti raktą ir nustatymus“ prašo patvirtinimo ir pašalina raktą iš `localStorage` ir `sessionStorage`.
- **R2.8** Jungiklis „Klausti prieš kiekvieną pakeitimą“ pagal nutylėjimą įjungtas. Išjungus klausiama tik dėl R4.2 veiksmų.
- **R2.9** Prijungimo ekrane aiškiai parašyta, kad žinutės ir sodo duomenys siunčiami pasirinktam tiekėjui ir kad už naudojimą moka naudotojas.

### 3.3 Pokalbis

- **R3.1** Padėjėjas atsako programos kalba ir žino, kuris sodas aktyvus. Pakeitus sodą pradedamas naujas pokalbis, o vykstantis darbas sustabdomas.
- **R3.2** Pradžioje siūlomi 4 klausimai. Jie parenkami pagal sodą: klausimas apie pavėluotus darbus rodomas tik tada, kai jų yra.
- **R3.3** Kol dirba, rodomi žingsniai naudotojo kalba („Perskaičiau sodą“, „Patikrinau taisykles“), o ne įrankių pavadinimai ar JSON.
- **R3.4** Darbą galima sustabdyti. Tai, kas jau įrašyta, lieka, ir padėjėjas tai pasako.
- **R3.5** Į priežiūros klausimus atsakoma pagal taisykles iš `data/care-rules/` su nuoroda į šaltinį. Jei taisyklės nėra, tai pasakoma tiesiai.
- **R3.6** Purškimo darbai visada rodomi su etiketės įspėjimu (`SPRAYING_LABEL_NOTICE`). Preparatai ir dozės neminimi.
- **R3.7** „Naujas pokalbis“ išvalo žinutes. Pokalbis laikomas tik atmintyje.

### 3.4 Pakeitimai ir patvirtinimas

- **R4.1** Padėjėjas nesako, kad kažką atliko, kol serveris negrąžino `ok: true`.
- **R4.2** Keli darbai iš karto visada įrašomi tik patvirtinus. Sąraše matoma data, darbas, objektas ir šaltinis; kiekvieną eilutę galima atžymėti, o mygtukas rodo tikslų skaičių („Pridėti 3 darbus“).
- **R4.3** Patvirtinimą rodo programos sąsaja, ne modelis. Naudotojo žinutė „taip“ patvirtinimo nepakeičia.
- **R4.4** Įrašius rodoma, kas įrašyta, ir nuoroda „Rodyti darbuose“. Nauji darbai sąraše trumpam pažymimi.
- **R4.5** Pažymėjus darbą atliktu siūlomas „Atšaukti“ (`reopenTask` su `spawnedId`).
- **R4.6** Jei sodas pasikeitė po peržiūros (`planStale`), planas sudaromas iš naujo ir vėl rodomas patvirtinti.
- **R4.7** Pakartotas tas pats prašymas nesukuria dublikatų. `acceptCarePlan` tai jau užtikrina.

### 3.5 Klaidos

| Situacija | Ką mato naudotojas |
|---|---|
| Raktas atmestas (401, 403) | „Tiekėjas nepriėmė rakto“ ir mygtukas į nustatymus. Klausimas išsaugomas ir išsiunčiamas pataisius raktą. |
| Per daug užklausų (429) | Palaukti arba pasirinkti kitą modelį. |
| Nėra ryšio arba tiekėjas neleidžia užklausų iš naršyklės | Patikrinti ryšį ir tiekėją. |
| Neatsako per 90 s | Bandyti dar kartą arba rinktis greitesnį modelį. |
| Modelis nenaudoja įrankių | Pasirinkti modelį, kuris moka naudoti įrankius. |
| Serverio veiksmas grąžino klaidą | Tekstas iš `errors.*`. Padėjėjas nekartoja veiksmo be galo (ne daugiau kaip 2 kartus). |

Neveikiant padėjėjui visa kita programa veikia įprastai.

## 4. Teisės

| Rolė | Ką gali padėjėjas |
|---|---|
| Savininkas, redaktorius | Skaityti, planuoti ir keisti |
| Stebėtojas | Tik skaityti ir rodyti plano peržiūrą. Keitimo įrankiai jam neperduodami. |

Teises visada tikrina serverio veiksmas per `requireGardenAccess`. Tai, kad įrankis paslėptas naršyklėje, nėra apsauga.

## 5. Įrankiai

| Įrankis | Kas daroma | Serverio veiksmas | Būsena |
|---|---|---|---|
| `get_garden_state` | Skaito šiandienos datą, objektus, lysves, augalus, darbus | naujas `getAssistantGardenState(gardenId)`, teisė `view` | **Sukurti** |
| `list_care_rules` | Skaito priežiūros taisykles | taisyklės iš `getCareDataset()` | **Sukurti** |
| `preview_care_plan` | Plano peržiūra, nieko nekeičia | `suggestCarePlan` | Yra, **trūksta filtrų** (5.1) |
| `apply_care_plan` | Įrašo pasirinktus darbus | `acceptCarePlan` (iki 100 vienu kartu) | Yra |
| `create_task` | Vienas darbas | `createTask` | Yra |
| `complete_task` | Pažymi atliktu | `completeTask` | Yra |
| `reschedule_task` | Perkelia datą | naujas `rescheduleTask(taskId, dueDate)` | **Sukurti** (5.2) |
| `add_plant` | Augalas į esamą lysvę | `createPlant` | Yra |
| `open_page` | Nuoroda į darbą, objektą ar planą | tik navigacija | **Sukurti** |

### 5.1 Planas kitiems metams

`suggestCarePlan` dabar neturi filtrų, o `buildCarePlan` (`src/lib/care/plan.ts`) planuoja tik einamuosius kalendorinius metus. Todėl gruodį paprašius pavasario plano sąrašas būtų **tuščias**, nors dizaine parodytas būtent toks prašymas.

- **R5.1** Plano peržiūra priima `from`, `to`, `plantIds` ir `taskTypes`.
- **R5.2** Laikotarpis gali apimti kitus kalendorinius metus. Rekomenduojama riba – 12 mėnesių nuo šiandien.
- **R5.3** `acceptCarePlan` planą perskaičiuoja su tais pačiais filtrais, kitaip `planVersion` nesutaps.
- **R5.4** Dublikatų patikra veikia pagal darbo metus, nes ta pati taisyklė kitais metais yra naujas darbas.
- **R5.5** Esamas planų lapas (`care-plan-sheet.tsx`) be filtrų veikia kaip anksčiau.

### 5.2 Kitos pastabos

- `updateTask` reikalauja viso darbo (`taskSchema`), todėl datai keisti reikia siauro veiksmo. Kitaip modelis netyčia ištrintų pastabas ar pasikartojimą.
- Medžio ar kito objekto vietos padėjėjas **nespėlioja**. Paprašius pridėti medį, jis atidaro planą ir ten naudotojas pažymi vietą.
- `getAssistantGardenState` grąžina tik tai, ko reikia: be el. pašto adresų, narių sąrašo, sodo adreso, koordinačių ir nuotraukų nuorodų. Atsakymas ribojamas, o apkarpius nurodoma, kiek įrašų praleista.

## 6. Architektūra

Raktas negali patekti į serverį, todėl modelis kviečiamas **tiesiai iš naršyklės**, o sodo duomenys skaitomi ir rašomi per serverio veiksmus su naudotojo sesija.

```
Naršyklė: pokalbio langas ── raktas, žinutės ──► AI tiekėjas
      │
      └── įrankiai (be rakto) ──► serverio veiksmai ──► requireGardenAccess ──► DB
```

- **Vykdymo aplinka.** Siūloma naudoti esamą `public/agent/runtime/` be pakeitimų, imant tik variklį (`engine.js`), o sąsają ir rakto saugojimą kurti patiems. Variklis raktą, tiekėjo adresą ir modelį gauna per konstruktorių, todėl `byok.js` jam nereikalingas. Runtime sąsaja (`ui.js`) netinka: jos tekstai angliški, o žinutės laukas vienos eilutės.
- **Pirmas darbas – techninis bandymas.** Reikia įrodyti, kad variklis veikia be `ui.js`, su atskiru programos manifestu ir programos įrankiais. Jei ne, renkamasi: plonas savas klientas arba biblioteka.
- **Atskiras tinklas.** Programos agentų tinklas ir manifestas laikomi atskirai nuo `/agent/`, kad konkursinis demo nepasikeistų.
- **Įkėlimas.** Vykdymo aplinka įkeliama tik pirmą kartą atidarius langą.
- **Vieta kode:** `src/components/assistant/` (mygtukas, langas, pokalbis, nustatymai), `src/lib/assistant/` (įrankių aprašai, klaidų rūšys, būsenos), `src/actions/assistant.ts`. Mygtukas montuojamas `src/components/shell/app-shell.tsx`, kad pokalbis išliktų keičiant puslapius.
- **Duomenų bazė** nekeičiama.

## 7. Saugumas ir privatumas

- **R7.1** Raktas nesiunčiamas į mūsų serverį, nededamas į URL, žurnalus, klaidų pranešimus ar analitiką.
- **R7.2** `localStorage` gali perskaityti bet koks puslapyje veikiantis scenarijus. Todėl modelio atsakymai rodomi kaip tekstas arba išvalytas Markdown, be neapdoroto HTML, o nuorodos leidžiamos tik `https` ir programos vidaus.
- **R7.3** Siūloma `Content-Security-Policy`, ribojanti `script-src`. `connect-src` sąrašą sunku padaryti griežtą, jei leidžiamas laisvas tiekėjo adresas; tai nuspręsti įgyvendinant.
- **R7.4** Darbų pavadinimai, pastabos ir objektų vardai, kuriuos įrašė kiti nariai, modeliui perduodami kaip duomenys, ne nurodymai. Vien instrukcijos modeliui nepakanka, todėl galioja R4.2–R4.3 ir serverio teisės.
- **R7.5** Demo ir programa veikia tame pačiame domene, o raktai laikomi atskirai: programa naudoja savo `localStorage` ir `sessionStorage` raktų vardus ir neskaito bei nekeičia `nsweb-byok-*` įrašų. `otari-connect.js` ir `openrouter-connect.js` raktą įrašo į demo saugyklą, todėl R2.3 prisijungimui reikia savo kodo. Atskiri vardai nėra saugumo riba: tame pačiame domene veikiantis scenarijus gali perskaityti abu.
- **R7.6** Raktas priklauso naršyklei, ne paskyrai. Atsijungus jis lieka, todėl bendrame kompiuteryje jį galėtų naudoti kitas prisijungęs žmogus. Ši rizika priimta; raktą pašalina R2.7.
- **R7.7** Privatumo tekste nurodyti, kad bendro sodo duomenys siunčiami to nario, kuris kalbasi, pasirinktam tiekėjui.

## 8. Prieinamumas, kalba ir testai

- Lietimo taikiniai bent 44 px, pokalbio tekstas bent 16 px, kontrastas ne mažesnis kaip 4,5:1 abiejose temose.
- Nauji atsakymai skelbiami `aria-live="polite"` sritimi, bet ne po vieną žodį. Žingsnių būsena perteikiama ne vien spalva.
- Visi tekstai – naujame `assistant` skyriuje `messages/lt.json` ir `messages/en.json`, su vienodais raktais.
- Vienetiniai testai: įrankių aprašai ir jų teisės, klaidų rūšiavimas, sodo būsenos apkarpymas, plano filtrai ir metų riba, `rescheduleTask`.
- Testas, kad jokiame serverio veiksme nėra rakto parametro.
- Rankinis patikrinimas su tikru raktu: bent Otari ir OpenRouter. Demo dokumentuose tokia patikra dar neužfiksuota (`agent/EVAL.md`).

## 9. Neatsakyti klausimai

Šiuo metu nėra. Visi atsakyti 2026-12-30, žr. 0 skyrių.

## 10. Etapai

1. **Bandymas:** variklis be `ui.js`, vienas skaitymo įrankis, tikras raktas.
2. **Klausimai:** mygtukas, langas, nustatymai, klaidos, skaitymo įrankiai. Veikia ir stebėtojams.
3. **Pakeitimai:** vieno darbo veiksmai, `rescheduleTask`, patvirtinimas.
4. **Planai:** filtrai ir kitų metų laikotarpis (5.1), patvirtinimo sąrašas.
5. **Patogumas:** prisegimas šone, pranešimas uždarius langą, pirmo karto užuomina.

## 11. Priėmimo kriterijai

- [ ] Padėjėjas atidaromas iš bet kurio programos puslapio telefone ir kompiuteryje.
- [ ] Įvedus raktą ir modelį nustatymai išlieka perkrovus puslapį toje pačioje naršyklėje.
- [ ] Naršyklės tinklo žurnale raktas matomas tik užklausose tiekėjui.
- [ ] Ištrynus nustatymus rakto nelieka nei `localStorage`, nei `sessionStorage`.
- [ ] „Suplanuok šio pavasario darbus“ gruodį pateikia kitų metų pavasario darbus.
- [ ] Nė vienas darbų sąrašas neįrašomas be mygtuko paspaudimo.
- [ ] Atžymėti darbai neįrašomi; pakartojus dublikatų nėra.
- [ ] Stebėtojas gauna atsakymus, bet nieko pakeisti negali, net kviesdamas serverio veiksmą tiesiogiai.
- [ ] Pereinant tarp puslapių pokalbis ir darbas nenutrūksta.
- [ ] Atmetus raktą klausimas nedingsta.
- [ ] Kenkėjiškas tekstas darbo pastaboje nesukelia nepatvirtinto pakeitimo.
- [ ] `/agent/` elgsena ir `npm run agent:check` nepasikeitė.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` ir `npm run format:check` praeina.
