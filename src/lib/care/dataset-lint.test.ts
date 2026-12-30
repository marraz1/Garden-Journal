import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOG } from "@/db/catalog-data";
import {
  CLASS_WORD_PATTERN,
  DOSE_PATTERNS,
  LINT_IDS,
  LINT_TODAY,
  PRODUCT_NAME_PATTERNS,
  formatViolation,
  lintDataset,
  lintSpeciesFile,
  type LintContext,
  type LintId,
} from "./dataset-lint";
import { CARE_SPECIES, SPRAYING_LABEL_NOTICE } from "./schema";

/**
 * AW-16: the authoritative lint over every file in data/care-rules. The lint
 * logic lives in `dataset-lint.ts`; this file runs it on the real data and
 * proves, with deliberately bad fixtures, that each lint rejects what it must.
 */

const dir = path.resolve(import.meta.dirname, "../../../data/care-rules");
const SKIP = new Set(["rules.schema.json"]);
const dataFiles = readdirSync(dir)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_") && !SKIP.has(f))
  .sort();
const files = dataFiles.map((file) => ({
  file,
  json: JSON.parse(readFileSync(path.join(dir, file), "utf8")) as unknown,
}));
const ctx: LintContext = { catalog: CATALOG };

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function fixture(species: string): Obj {
  const f = files.find((x) => x.file === `${species}.json`);
  if (!f) throw new Error(`fixture ${species} missing`);
  return structuredClone(f.json) as Obj;
}
const ruleOf = (file: Obj, type: string) => (file.rules as Obj[]).find((r) => r.taskType === type)!;

describe("dataset lint: real data (all files in data/care-rules)", () => {
  it("covers all 13 species files and nothing else", () => {
    expect(dataFiles.map((f) => f.replace(/\.json$/, "")).sort()).toEqual([...CARE_SPECIES].sort());
  });

  it("has no violations", () => {
    const { violations } = lintDataset(files, CARE_SPECIES, ctx);
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("reports texts close to the schema length limit as warnings only", () => {
    const { violations, warnings } = lintDataset(files, CARE_SPECIES, ctx);
    expect(violations.filter((v) => v.lint === "length")).toEqual([]);
    for (const w of warnings) expect(w.length).toBeLessThanOrEqual(w.limit);
    if (warnings.length) {
      console.warn(
        `dataset-lint: ${warnings.length} text(s) over 90% of their limit: ` +
          warnings
            .map((w) => `${w.file} ${w.ruleId} ${w.field} (${w.length}/${w.limit})`)
            .join("; "),
      );
    }
  });

  it("every species has at least 4 rules and a harvest rule", () => {
    for (const { file, json } of files) {
      const rules = (json as Obj).rules as Obj[];
      expect(rules.length, file).toBeGreaterThanOrEqual(4);
      expect(
        rules.some((r) => r.taskType === "harvest"),
        `${file} harvest`,
      ).toBe(true);
    }
  });

  it("apple and pear declare at least 2 groups and a group-specific rule", () => {
    for (const species of ["apple", "pear"]) {
      const f = fixture(species);
      expect(f.varietyGroups.length).toBeGreaterThanOrEqual(2);
      expect((f.rules as Obj[]).some((r) => !r.appliesTo.varietyGroups.includes("*"))).toBe(true);
    }
  });

  it("has unique rule ids across the dataset", () => {
    const ids = files.flatMap((f) => ((f.json as Obj).rules as Obj[]).map((r) => r.id as string));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("species with a plant-catalog entry set catalogName to an existing catalog name", () => {
    const withCatalog = files.filter((f) => (f.json as Obj).catalogName !== null);
    expect(withCatalog.length).toBeGreaterThan(0);
    for (const { json } of withCatalog) {
      expect(CATALOG.some((c) => c.nameLt === (json as Obj).catalogName)).toBe(true);
    }
  });
});

describe("dataset lint: every lint id rejects a bad fixture (mutation tests)", () => {
  type Case = {
    lint: LintId;
    name: string;
    species?: string;
    mutate: (file: Obj) => { ruleId?: string; text: string };
  };

  /** Mutates the first rule and returns its id and the text the message must quote. */
  const onFirst = (fn: (rule: Obj, file: Obj) => string) => (file: Obj) => {
    const rule = file.rules[0] as Obj;
    return { ruleId: rule.id as string, text: fn(rule, file) };
  };

  const cases: Case[] = [
    {
      lint: "source-title",
      name: "missing source title",
      mutate: onFirst((r) => ((r.source.title = ""), "")),
    },
    {
      lint: "source-url",
      name: "missing source url",
      mutate: onFirst((r) => ((r.source.url = ""), "")),
    },
    {
      lint: "source-url",
      name: "http url",
      mutate: onFirst((r) => ((r.source.url = "http://www.rhs.org.uk/x"), r.source.url)),
    },
    {
      lint: "source-url",
      name: "url without hostname",
      mutate: onFirst((r) => ((r.source.url = "https:///path"), r.source.url)),
    },
    {
      lint: "source-retrieved",
      name: "missing retrieved date",
      mutate: onFirst((r) => (delete r.source.retrieved, "")),
    },
    {
      lint: "source-retrieved",
      name: "not a real date",
      mutate: onFirst((r) => ((r.source.retrieved = "2026-02-30"), r.source.retrieved)),
    },
    {
      lint: "source-retrieved",
      name: "future date",
      mutate: onFirst((r) => ((r.source.retrieved = "2027-01-01"), r.source.retrieved)),
    },
    {
      lint: "source-retrieved",
      name: "date before 2026",
      mutate: onFirst((r) => ((r.source.retrieved = "2025-12-31"), r.source.retrieved)),
    },
    {
      lint: "safety",
      name: "spraying rule without label-notice",
      species: "tomato",
      mutate: (f) => {
        const r = ruleOf(f, "spraying");
        r.safety = null;
        return { ruleId: r.id, text: "null" };
      },
    },
    {
      lint: "safety",
      name: "non-spraying rule with a safety value",
      mutate: onFirst((r) => ((r.safety = "label-notice"), "label-notice")),
    },
    ...[
      "Apply 5 ml of product",
      "Dilute 2 g per bucket",
      "Use 0,5 % solution",
      "Spray 10 kg per hectare",
      "Mix 2 litres of water",
      "Spray at 3 ml/l",
      "Spray at 20 g/10 l",
      "Use per 10 l of water",
      "Spray every 7 days",
      "Repeat in 10-14 days",
      "Purkšti kas 10 dienų",
      "Pakartoti po 14 dienų",
      "Purkšti 20 g 10 l vandens",
      "Higher concentration needed",
      "Check the dose",
      "Naudoti didesnę koncentraciją",
      "Laikytis dozės",
      "Laikytis normos",
      "Purkšti 2 proc. tirpalu",
      // #296: spelled-out and paraphrased variants
      "Repeat in two weeks",
      "Apply again after 10 days",
      "Use 7-day intervals",
      "Respray after ten days",
      "Spray every two weeks",
      "Spray every other week",
      "Spray weekly",
      "Pakartoti po dviejų savaičių",
      "Purkšti kas dvi savaites",
      "Purkšti kas antrą savaitę",
      "Purkšti kas savaitę",
      "Purkšti po savaitės",
      "Naudoti 7 dienų intervalais",
      "Add five mililitrai to the tank",
      "Pilti du šaukštus",
      "One tablespoon per bucket",
      "Mix a litre of water",
      "Skiesti 1:10",
      "Mix 1 : 100",
      "Dilute 1 to 10",
      "Dilute before use",
      "Skiesti vandeniu",
    ].map((text): Case => ({
      lint: "dose-pattern",
      name: `dose text: ${text}`,
      species: "tomato",
      mutate: (f) => {
        // Spraying rule: every dose/interval pattern, including the spraying-only ones, applies there.
        const r = ruleOf(f, "spraying");
        r.reason.en = text;
        r.reason.lt = `${text} ąž`;
        return { ruleId: r.id, text };
      },
    })),
    ...[
      "copper",
      "Copper sulphate",
      "vario preparatas",
      "sulphur",
      "sulfur",
      "sieros preparatas",
      "mancozeb",
      "glyphosate",
      "glifosatas",
      "spinosad",
      "neem oil",
      "paraffin oil",
      "bordeaux mixture",
      "bordo misinys",
      "imidacloprid",
      "deltamethrin",
      "captan",
      "difenoconazole",
      "tebuconazole",
      "pyrethrin",
      "rapeseed oil",
      "rapsų aliejus",
      "soap solution",
      "muilo tirpalas",
      // #296: brand names
      "Topsin M",
      "Karate Zeon",
      "Scala",
      "Decis",
      "Teldor",
      "Mospilan",
      "Signum",
    ].map((text): Case => ({
      lint: "product-name",
      name: `product name: ${text}`,
      mutate: onFirst(
        (r) => ((r.title.en = text), (r.title.lt = `${text} ąž`), text.split(" ")[0]),
      ),
    })),
    {
      lint: "class-word",
      name: "fungicide in a non-spraying rule",
      mutate: onFirst((r) => ((r.reason.en = "Use a fungicide here"), "fungicide")),
    },
    {
      lint: "class-word",
      name: "Lithuanian pesticidai in a non-spraying rule",
      mutate: onFirst((r) => ((r.reason.lt = "Naudoti pesticidai čia"), "pesticidai")),
    },
    ...(["en", "lt"] as const).flatMap((lang) =>
      (["title", "reason"] as const).flatMap((field) => [
        {
          lint: "bilingual-missing" as const,
          name: `${field}.${lang} empty`,
          mutate: onFirst((r) => ((r[field][lang] = "  "), `${field}.${lang}`)),
        },
        {
          lint: "bilingual-missing" as const,
          name: `${field}.${lang} absent`,
          mutate: onFirst((r) => (delete r[field][lang], `${field}.${lang}`)),
        },
      ]),
    ),
    {
      lint: "bilingual-identical",
      name: "lt equal to en",
      mutate: onFirst((r) => ((r.title.lt = r.title.en), r.title.en)),
    },
    {
      lint: "bilingual-diacritic",
      name: "long lt text without any diacritic",
      mutate: onFirst(
        (r) => (
          (r.reason.lt = "This text is not translated into the target language at all."),
          r.reason.lt
        ),
      ),
    },
    {
      lint: "whitespace",
      name: "leading space",
      mutate: onFirst((r) => ((r.title.en = ` ${r.title.en}`), r.title.en)),
    },
    {
      lint: "whitespace",
      name: "trailing space",
      mutate: onFirst((r) => ((r.reason.lt = `${r.reason.lt} `), r.reason.lt)),
    },
    {
      lint: "whitespace",
      name: "double space",
      mutate: onFirst((r) => ((r.reason.en = "Prune  the tree"), r.reason.en)),
    },
    ...["TODO", "TBD", "lorem ipsum"].map((word): Case => ({
      lint: "placeholder",
      name: `placeholder ${word}`,
      mutate: onFirst((r) => ((r.reason.en = `${word} write this later`), r.reason.en)),
    })),
    {
      lint: "length",
      name: "title over 80",
      mutate: onFirst((r) => ((r.title.en = "x".repeat(81)), r.title.en)),
    },
    {
      lint: "length",
      name: "reason over 600",
      mutate: onFirst((r) => ((r.reason.lt = "ą".repeat(601)), r.reason.lt)),
    },
    {
      lint: "group-ref",
      name: "rule references an undeclared group",
      species: "apple",
      mutate: onFirst((r) => ((r.appliesTo.varietyGroups = ["nonexistent"]), "nonexistent")),
    },
    {
      lint: "label-notice-text",
      name: "reason repeats the notice (en)",
      mutate: onFirst((r) => ((r.reason.en = SPRAYING_LABEL_NOTICE.en), SPRAYING_LABEL_NOTICE.en)),
    },
    {
      lint: "label-notice-text",
      name: "reason repeats the notice (lt)",
      mutate: onFirst(
        (r) => ((r.reason.lt = `${SPRAYING_LABEL_NOTICE.lt}`), SPRAYING_LABEL_NOTICE.lt),
      ),
    },
    ...(
      [
        ["Always follow the product label.", "follow the product label"],
        ["Read the label before use", "Read the label"],
        ["Use a registered product", "registered product"],
        ["Observe the pre-harvest interval", "pre-harvest interval"],
        ["Visada laikykitės produkto etiketės.", "laikykitės produkto etiketės"],
        ["Naudokite registruotą produktą", "registruotą produktą"],
        ["Paisykite laukimo laikotarpio", "laukimo laikotarp"],
      ] as const
    ).map(([text, fragment]): Case => ({
      lint: "label-notice-text",
      name: `paraphrased notice: ${text}`,
      species: "tomato",
      mutate: (f) => {
        const r = ruleOf(f, "spraying");
        r.reason.en = text;
        r.reason.lt = `${text} ąž`;
        return { ruleId: r.id, text: fragment };
      },
    })),
    {
      lint: "source-attribution",
      name: "reason cites RHS, source is another site, source never named",
      species: "potato",
      mutate: onFirst((r) => {
        r.source = { title: "Some blog", url: "https://example.com/post", retrieved: "2026-12-29" };
        r.reason.en = "RHS says plant in April.";
        return r.reason.en;
      }),
    },
    {
      lint: "source-attribution",
      name: "reason cites LAMMC while the source is RHS",
      species: "tomato",
      mutate: (f) => {
        const r = (f.rules as Obj[]).find((x) => /rhs/i.test(x.source.url))!;
        r.reason.lt = "LAMMC nurodo sodinti balandį.";
        return { ruleId: r.id, text: r.reason.lt };
      },
    },
    {
      lint: "source-attribution",
      name: "reason cites VLE while the source is RHS",
      species: "tomato",
      mutate: (f) => {
        const r = (f.rules as Obj[]).find((x) => /rhs/i.test(x.source.url))!;
        r.reason.en = "The VLE says sow in March.";
        return { ruleId: r.id, text: r.reason.en };
      },
    },
    {
      lint: "species-coverage",
      name: "fewer than 4 rules",
      mutate: (f) => {
        f.rules = (f.rules as Obj[]).slice(0, 3);
        return { text: "3 rules" };
      },
    },
    {
      lint: "species-coverage",
      name: "no harvest rule",
      mutate: (f) => {
        for (const r of f.rules as Obj[]) if (r.taskType === "harvest") r.taskType = "other";
        return { text: f.species };
      },
    },
    {
      lint: "variety-groups",
      name: "apple with fewer than 2 groups",
      species: "apple",
      mutate: (f) => {
        f.varietyGroups = f.varietyGroups.slice(0, 1);
        for (const r of f.rules as Obj[]) r.appliesTo.varietyGroups = ["*"];
        return { text: "1 groups" };
      },
    },
    {
      lint: "variety-groups",
      name: "pear without any group-specific rule",
      species: "pear",
      mutate: (f) => {
        for (const r of f.rules as Obj[]) r.appliesTo.varietyGroups = ["*"];
        return { text: "pear" };
      },
    },
    {
      lint: "catalog-name",
      name: "catalogName not in the catalog",
      species: "tomato",
      mutate: (f) => ((f.catalogName = "Neegzistuoja"), { text: "Neegzistuoja" }),
    },
    {
      lint: "catalog-name",
      name: "catalog entry exists but catalogName is unset",
      species: "tomato",
      mutate: (f) => ((f.catalogName = null), { text: "null" }),
    },
  ];

  it("has at least one case for every lint id", () => {
    const covered = new Set(cases.map((c) => c.lint));
    // `species-coverage` for a missing file is exercised separately below.
    expect([...LINT_IDS].filter((id) => !covered.has(id))).toEqual([]);
  });

  it("the unmodified fixtures are clean (so a failure below is caused by the mutation)", () => {
    for (const species of ["tomato", "apple", "pear", "potato"]) {
      const r = lintSpeciesFile(`${species}.json`, fixture(species), ctx);
      expect(r.violations.map(formatViolation)).toEqual([]);
    }
  });

  it.each(cases)("$lint rejects: $name", ({ lint, species, mutate }) => {
    const file = fixture(species ?? "tomato");
    const { ruleId, text } = mutate(file);
    const name = `${file.species}.json`;
    const hits = lintSpeciesFile(name, file, ctx).violations.filter((v) => v.lint === lint);
    expect(hits.length, `${lint} did not fire`).toBeGreaterThan(0);

    // Each failure names the file, the rule id (for rule-level lints) and the offending text.
    const msgs = hits.map(formatViolation);
    expect(msgs.every((m) => m.includes(name))).toBe(true);
    if (ruleId) expect(msgs.some((m) => m.includes(ruleId))).toBe(true);
    if (text)
      expect(
        msgs.some((m) => m.includes(JSON.stringify(text).slice(1, -1)) || m.includes(text)),
      ).toBe(true);
  });

  it("a missing species file fails the dataset lint", () => {
    const partial = files.filter((f) => f.file !== "carrot.json");
    const { violations } = lintDataset(partial, CARE_SPECIES, ctx);
    expect(violations.some((v) => v.lint === "species-coverage" && v.file === "carrot.json")).toBe(
      true,
    );
  });

  it("a non-object file is reported rather than throwing", () => {
    expect(lintSpeciesFile("bad.json", [], ctx).violations.length).toBeGreaterThan(0);
  });
});

describe("dataset lint: policy details", () => {
  it("allows generic class words inside spraying rules only", () => {
    const f = fixture("tomato");
    const spray = ruleOf(f, "spraying");
    spray.reason.en = "Timing of a preventive fungicide against blight.";
    spray.reason.lt = "Prevencinio fungicido laikas nuo maro.";
    const hits = lintSpeciesFile("tomato.json", f, ctx).violations.filter(
      (v) => v.lint === "class-word",
    );
    expect(hits).toEqual([]);
    expect(CLASS_WORD_PATTERN.test("fungicidas")).toBe(true);
    expect(CLASS_WORD_PATTERN.test("insekticidas")).toBe(true);
  });

  it("product names are rejected even inside spraying rules", () => {
    const f = fixture("tomato");
    const spray = ruleOf(f, "spraying");
    spray.reason.en = "Spray copper early.";
    const hits = lintSpeciesFile("tomato.json", f, ctx).violations.filter(
      (v) => v.lint === "product-name",
    );
    expect(hits.length).toBeGreaterThan(0);
  });

  it("allows maturity durations such as 65-90 days outside spraying rules, but not inside them", () => {
    const f = fixture("potato");
    const plain = (f.rules as Obj[]).find((r) => r.taskType !== "spraying")!;
    plain.reason.en = "Early varieties mature in about 65-90 days.";
    plain.reason.lt = "Ankstyvosios veislės subręsta per 65-90 dienų.";
    const dose = (x: Obj) =>
      lintSpeciesFile("potato.json", x, ctx).violations.filter((v) => v.lint === "dose-pattern");
    expect(dose(f)).toEqual([]);
    const spray = ruleOf(f, "spraying");
    spray.reason.en = "Repeat in 7-10 days.";
    expect(dose(f).length).toBeGreaterThan(0);
  });

  it("does not flag ordinary agronomy text (no false positives)", () => {
    const ok = [
      "Plant 10 cm deep, 7-8 laipsnių, 2 lapai",
      "Garden planting in the sodas; varies by cultivar; various forms",
      "Sodinti balandį, kai dirva įšilusi",
      "Sow in spring after the last frost, 3 weeks before planting out",
      "Prune the 3 strongest canes",
      "Plan version pv1-0a1b2c3d4e5f90: 3 tasks",
      "Ripens in the second decade of October",
    ];
    for (const text of ok) {
      // Spraying-only patterns are exercised in their own test below; they would (rightly) flag "3 weeks" in a spraying rule.
      for (const d of [...DOSE_PATTERNS.filter((x) => !x.sprayingOnly), ...PRODUCT_NAME_PATTERNS]) {
        expect(d.re.test(text), `${d.name} on "${text}"`).toBe(false);
      }
    }
  });

  it("negative controls: legitimate spraying and non-spraying text stays clean (#296)", () => {
    const spray = [
      [
        "After petal fall the guidelines list protection against scab.",
        "Krintant vainiklapiams gairėse nurodyta apsauga nuo rauplių.",
      ],
      [
        "Before buds swell, a preventive treatment targets mites; the engine adds the label notice.",
        "Prieš pumpurų brinkimą atliekamas apdorojimas; etiketės pastabą prideda sistema.",
      ],
      [
        "Treat only if monitoring shows need, as leaves unfold in late June.",
        "Apdorokite tik jei stebėsena rodo poreikį, lapams skleidžiantis.",
      ],
    ];
    for (const [en, lt] of spray) {
      const f = fixture("tomato");
      const r = ruleOf(f, "spraying");
      r.reason.en = en;
      r.reason.lt = lt;
      const v = lintSpeciesFile("tomato.json", f, ctx).violations.filter((x) =>
        ["dose-pattern", "product-name", "label-notice-text", "class-word"].includes(x.lint),
      );
      expect(v.map(formatViolation)).toEqual([]);
    }
    // Non-spraying: durations, harvest checks, pots and a fertilizer-label pointer are ordinary advice.
    const f = fixture("tomato");
    const plain = (f.rules as Obj[]).find((r) => r.taskType !== "spraying")!;
    plain.reason.en =
      "Seedlings need about 25-30 days; sow into pots and check every few days. Follow the fertilizer label.";
    plain.reason.lt =
      "Daigai auga apie 25-30 dienų; sėkite į puodelius ir tikrinkite kas kelias dienas. Laikykitės trąšų etiketės.";
    const v = lintSpeciesFile("tomato.json", f, ctx).violations;
    expect(v.map(formatViolation)).toEqual([]);
  });

  it("spelled-out repeating intervals are rejected outside spraying rules too, like their digit forms", () => {
    const f = fixture("tomato");
    const plain = (f.rules as Obj[]).find((r) => r.taskType !== "spraying")!;
    plain.reason.en = "Repeat every two weeks.";
    plain.reason.lt = "Kartoti kas dvi savaites.";
    const hits = lintSpeciesFile("tomato.json", f, ctx).violations.filter(
      (x) => x.lint === "dose-pattern",
    );
    expect(hits.length).toBe(2);
  });

  it("the dataset contains at least one spraying rule, so the spraying-only lints are exercised", () => {
    const spraying = files.flatMap((f) =>
      ((f.json as Obj).rules as Obj[]).filter((r) => r.taskType === "spraying"),
    );
    expect(spraying.length).toBeGreaterThan(0);
  });

  it("LINT_TODAY is not behind the newest retrieval date in the data (bump it when adding sources)", () => {
    const newest = files
      .flatMap((f) => ((f.json as Obj).rules as Obj[]).map((r) => r.source.retrieved as string))
      .sort()
      .at(-1)!;
    expect(
      LINT_TODAY >= newest,
      `LINT_TODAY (${LINT_TODAY}) is older than the newest source.retrieved (${newest}); bump LINT_TODAY in dataset-lint.ts`,
    ).toBe(true);
  });

  it("uses a fixed reference date, not the clock", () => {
    expect(LINT_TODAY).toBe("2026-12-29");
  });
});
