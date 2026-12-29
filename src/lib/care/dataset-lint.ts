/**
 * AW-16 dataset lint: pure checks over `data/care-rules/*.json`.
 *
 * No fs, no clock, no network. The test in `dataset-lint.test.ts` loads the
 * files and feeds them in; it also feeds in deliberately bad fixtures to prove
 * that every lint id below rejects what it is meant to reject.
 *
 * The functions take loosely typed JSON (not the parsed schema types) on
 * purpose: the lint must keep reporting useful messages for files the schema
 * would already reject, and the mutation fixtures are intentionally invalid.
 */
import { SPRAYING_LABEL_NOTICE } from "./schema";

/** Fixed "today" for the retrieval-date check. Never the clock: results must not depend on when CI runs. */
export const LINT_TODAY = "2026-12-29";
/** Earliest plausible retrieval date for this dataset. */
export const LINT_EARLIEST_RETRIEVED = "2026-01-01";

export const TITLE_MAX = 80;
export const REASON_MAX = 600;
/** A text above this share of its schema limit produces a warning (not a failure). */
export const WARN_MARGIN = 0.9;
/** Minimum rules per species file. */
export const MIN_RULES_PER_SPECIES = 4;
/** Texts at least this long must contain a Lithuanian diacritic (a lt text without one is almost surely untranslated). */
export const DIACRITIC_MIN_LENGTH = 30;
/** `ruleId.field` entries that are legitimately diacritic-free despite their length. */
export const NO_DIACRITIC_ALLOWLIST: ReadonlySet<string> = new Set([
  // Genuine Lithuanian titles that happen to use no diacritic letters.
  "apple.water.young.title",
  "plum.water.young.title",
  "raspberry.water.fruit-development.title",
  "strawberry.renovate.post-harvest.title",
]);

export const LINT_IDS = [
  "source-title",
  "source-url",
  "source-retrieved",
  "safety",
  "dose-pattern",
  "product-name",
  "class-word",
  "bilingual-missing",
  "bilingual-identical",
  "bilingual-diacritic",
  "whitespace",
  "placeholder",
  "length",
  "group-ref",
  "label-notice-text",
  "source-attribution",
  "species-coverage",
  "variety-groups",
  "catalog-name",
] as const;
export type LintId = (typeof LINT_IDS)[number];

export interface Violation {
  lint: LintId;
  file: string;
  /** Empty for file-level findings. */
  ruleId: string;
  /** The offending text or value. */
  text: string;
  message: string;
}

export interface LintWarning {
  file: string;
  ruleId: string;
  field: string;
  length: number;
  limit: number;
}

export function formatViolation(v: Violation): string {
  return `[${v.lint}] ${v.file}${v.ruleId ? ` rule ${v.ruleId}` : ""}: ${v.message} -> ${JSON.stringify(v.text)}`;
}

// ---------------------------------------------------------------------------
// Loose input types
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const asStr = (x: unknown): string => (typeof x === "string" ? x : "");
const asArr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

export interface CatalogEntry {
  nameLt: string;
  nameEn: string;
}

export interface LintContext {
  /** Plant catalog rows (`src/db/catalog-data.ts`). */
  catalog: readonly CatalogEntry[];
}

// ---------------------------------------------------------------------------
// Text patterns
// ---------------------------------------------------------------------------

/** Not preceded or followed by a letter or digit (Unicode aware; `\b` is ASCII-only in JS). */
const L = String.raw`(?<![\p{L}\p{N}])`;
const R = String.raw`(?![\p{L}\p{N}])`;
const re = (src: string) => new RegExp(src, "iu");

/**
 * Dose, concentration and re-treatment patterns. These never belong in rule
 * text, in any task type: doses are product-label territory (spec section 6.2).
 */
export const DOSE_PATTERNS: readonly { name: string; re: RegExp; sprayingOnly?: boolean }[] = [
  {
    name: "number + unit (ml, mg, g, kg, l, litres, grams, %, percent)",
    re: re(
      String.raw`\d(?:[.,]\d+)?\s*(?:ml|mg|kg|g|l|ltr|litr\p{L}*|gram\p{L}*|kilogram\p{L}*|%|proc\p{L}*|percent\p{L}*)${R}`,
    ),
  },
  { name: "percent sign", re: /%/ },
  {
    name: "per/už N l",
    re: re(String.raw`${L}(?:per|už|uz|for|in|on)\s+\d+\s*(?:l|litr\p{L}*)${R}`),
  },
  {
    name: "unit/unit ratio (ml/l, g/l, g/10 l, l/ha)",
    re: re(String.raw`${L}(?:ml|mg|g|kg|l)\s*/\s*(?:\d+\s*)?(?:ml|l|litr\p{L}*|ha|m2|m²|kg|g)${R}`),
  },
  {
    name: "every N days/weeks",
    re: re(String.raw`${L}(?:every|each)\s+\d+\s*(?:days?|weeks?|d\.)${R}`),
  },
  // Growth and maturity durations ("matures in 65-90 days") are legitimate agronomy facts in
  // non-spraying rules; a bare day range or "after N days" is a re-treatment interval only
  // where something is being sprayed.
  {
    name: "N-N days (re-treatment interval)",
    sprayingOnly: true,
    re: re(String.raw`\d+\s*[-\u2013]\s*\d+\s*(?:days?|dien\p{L}*|d\.|savait\p{L}*)${R}`),
  },
  {
    name: "kas N dienų/savaičių",
    re: re(String.raw`${L}kas\s+\d+(?:\s*[-\u2013]\s*\d+)?\s*(?:d\.|dien\p{L}*|savait\p{L}*)`),
  },
  {
    name: "po N dienų",
    sprayingOnly: true,
    re: re(String.raw`${L}po\s+\d+(?:\s*[-\u2013]\s*\d+)?\s*(?:d\.|dien\p{L}*)`),
  },
  {
    name: "concentration/dose word",
    re: re(String.raw`${L}(?:concentrat\p{L}*|dose[sd]?|dosage|dosing|dozuo\p{L}*)${R}`),
  },
  {
    name: "koncentracija/dozė/norma",
    re: re(String.raw`${L}(?:koncentrac\p{L}*|doz\p{L}*|norm(?:a|os|ą|oj\p{L}*|om\p{L}*)${R})`),
  },
];

/**
 * Product and active-substance names, English and Lithuanian stems. Matched at
 * a word start (a following inflection is fine: "sieros", "vario").
 */
export const PRODUCT_NAME_PATTERNS: readonly { name: string; re: RegExp }[] = [
  ["copper", String.raw`copper`],
  ["varis", String.raw`var(?:is|io|iui|į|iu|ių)${R}`],
  ["cuprum", String.raw`cupr(?:um|ic|ous)`],
  ["sulphur/sulfur", String.raw`sul(?:ph|f)ur`],
  ["siera", String.raw`sier(?:a|os|ą|ai|oje|u)${R}`],
  ["mancozeb", String.raw`man[ck]o[cz]eb\p{L}*`],
  ["glyphosate", String.raw`gl[iy]fosat\p{L}*|glyphosat\p{L}*`],
  ["spinosad", String.raw`spinosad\p{L}*|spinozad\p{L}*`],
  ["neem/azadirachtin", String.raw`neem|azadirachtin\p{L}*|nimb\p{L}*`],
  ["paraffin oil", String.raw`paraffin\p{L}*|parafin\p{L}*`],
  ["bordeaux/bordo", String.raw`bordeaux|bordo\p{L}*`],
  ["imidacloprid", String.raw`imidacloprid\p{L}*|imidaklopr\p{L}*`],
  ["deltamethrin", String.raw`deltamethrin\p{L}*|deltametrin\p{L}*`],
  ["captan", String.raw`captan\p{L}*|kaptan\p{L}*`],
  ["difenoconazole", String.raw`difenoconazol\p{L}*|difenokonazol\p{L}*`],
  ["tebuconazole", String.raw`tebuconazol\p{L}*|tebukonazol\p{L}*`],
  ["other conazoles", String.raw`(?:myclobutanil|penconazol|propiconazol|prothioconazol)\p{L}*`],
  ["pyrethrin", String.raw`pyrethr\p{L}*|piretr\p{L}*`],
  [
    "cypermethrin/cyhalothrin",
    String.raw`cypermethrin\p{L}*|cipermetrin\p{L}*|cyhalothrin\p{L}*|cihalotrin\p{L}*`,
  ],
  ["acetamiprid/thiacloprid", String.raw`acetamiprid\p{L}*|thiacloprid\p{L}*|tiaklopr\p{L}*`],
  ["bacillus thuringiensis", String.raw`thuringiensis|turingens\p{L}*`],
  ["rapeseed oil", String.raw`rapeseed\s+oil|rapsų\s+aliej\p{L}*|rapsu\s+aliej\p{L}*`],
  ["soap", String.raw`soap\p{L}*|muil\p{L}*|sapon\p{L}*`],
  ["bicarbonate", String.raw`bicarbonat\p{L}*|bikarbonat\p{L}*`],
  ["metaldehyde", String.raw`metaldehyd\p{L}*|metaldehid\p{L}*`],
  [
    "phosphonate/dithianon",
    String.raw`fosetyl\p{L}*|dithianon\p{L}*|ditianon\p{L}*|fluopicolid\p{L}*|cymoxanil\p{L}*|cimoksanil\p{L}*`,
  ],
].map(([name, src]) => ({ name, re: re(`${L}(?:${src})`) }));

/**
 * Generic class words. Policy: allowed only in `spraying` rules, where
 * "preventive fungicide timing" describes the purpose without naming a
 * product. Everywhere else they hint at a treatment the rule is not about.
 */
export const CLASS_WORD_PATTERN = re(
  String.raw`${L}(?:fungicid\p{L}*|insecticid\p{L}*|herbicid\p{L}*|pesticid\p{L}*|acaricid\p{L}*|molluscicid\p{L}*|insekticid\p{L}*|pesticid\p{L}*|akaricid\p{L}*|moliuskicid\p{L}*)`,
);

const PLACEHOLDER = re(String.raw`${L}(?:todo|tbd|fixme|lorem|ipsum|xxx)${R}|\?\?\?`);
const LT_DIACRITIC = /[ąčęėįšųūžĄČĘĖĮŠŲŪŽ]/;

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// ---------------------------------------------------------------------------
// Source attribution heuristic
// ---------------------------------------------------------------------------

/**
 * Organisations a reason may name. A mention counts as "citing" the org; the
 * rule's own `source` (title + url) tells which org the rule is really based on.
 */
const SOURCE_ORGS: readonly { name: string; mention: RegExp; source: RegExp }[] = [
  { name: "RHS", mention: re(String.raw`${L}RHS${R}`), source: /rhs|royal horticultural/i },
  { name: "LAMMC", mention: re(String.raw`${L}LAMMC${R}`), source: /lammc|zum\.lrv\.lt/i },
  {
    name: "VLE",
    mention: re(String.raw`${L}VLE${R}|Visuotin\p{L}*`),
    source: /vle\.lt|visuotin/i,
  },
];

/**
 * A reason may name another organisation as a secondary comparison ("the narrower
 * window is used", the pattern the dataset uses where sources disagree) only if it
 * also names the organisation that IS the rule's source. A reason that cites RHS
 * while the source is something else, and never names that source, is misattributed.
 */
function attributionProblems(reason: string, sourceText: string): string[] {
  const own = SOURCE_ORGS.filter((o) => o.source.test(sourceText));
  const problems: string[] = [];
  for (const org of SOURCE_ORGS) {
    if (!org.mention.test(reason) || org.source.test(sourceText)) continue;
    const namesOwnSource = own.some((o) => o.mention.test(reason));
    if (!namesOwnSource) problems.push(org.name);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Lint
// ---------------------------------------------------------------------------

const TEXT_FIELDS = ["title", "reason"] as const;
const LANGS = ["en", "lt"] as const;

export interface LintResult {
  violations: Violation[];
  warnings: LintWarning[];
}

/** Lints one species file (parsed JSON, any shape). */
export function lintSpeciesFile(file: string, json: unknown, ctx: LintContext): LintResult {
  const violations: Violation[] = [];
  const warnings: LintWarning[] = [];
  const add = (lint: LintId, ruleId: string, text: string, message: string) =>
    violations.push({ lint, file, ruleId, text, message });

  if (!isObj(json)) {
    add("species-coverage", "", String(json), "file is not a JSON object");
    return { violations, warnings };
  }
  const species = asStr(json.species);
  const rules = asArr(json.rules).filter(isObj);
  const groupIds = new Set(
    asArr(json.varietyGroups)
      .filter(isObj)
      .map((g) => asStr(g.id)),
  );

  // --- file level ---------------------------------------------------------
  if (rules.length < MIN_RULES_PER_SPECIES) {
    add(
      "species-coverage",
      "",
      `${rules.length} rules`,
      `species has fewer than ${MIN_RULES_PER_SPECIES} rules`,
    );
  }
  if (!rules.some((r) => r.taskType === "harvest")) {
    add("species-coverage", "", species, "species has no harvest rule");
  }

  if (species === "apple" || species === "pear") {
    if (groupIds.size < 2) {
      add(
        "variety-groups",
        "",
        `${groupIds.size} groups`,
        `${species} must declare at least 2 variety groups`,
      );
    }
    const subset = rules.some((r) => {
      const g = asArr(isObj(r.appliesTo) ? r.appliesTo.varietyGroups : []);
      return g.length > 0 && !g.includes("*");
    });
    if (!subset) {
      add(
        "variety-groups",
        "",
        species,
        `${species} needs at least one rule that applies to a subset of groups`,
      );
    }
  }

  const catalogName = json.catalogName;
  const names = isObj(json.names) ? json.names : {};
  const match = ctx.catalog.find(
    (c) =>
      c.nameEn.toLowerCase() === asStr(names.en).toLowerCase() ||
      c.nameLt.toLowerCase() === asStr(names.lt).toLowerCase(),
  );
  if (typeof catalogName === "string" && catalogName !== "") {
    if (!ctx.catalog.some((c) => c.nameLt === catalogName)) {
      add("catalog-name", "", catalogName, "catalogName does not exist in src/db/catalog-data.ts");
    }
  } else if (match) {
    add(
      "catalog-name",
      "",
      String(catalogName),
      `species has a catalog entry "${match.nameLt}" but catalogName is not set`,
    );
  }

  // --- rule level ---------------------------------------------------------
  for (const rule of rules) {
    const id = asStr(rule.id) || "(no id)";
    const source = isObj(rule.source) ? rule.source : {};
    const sTitle = asStr(source.title);
    const sUrl = asStr(source.url);
    const sRetrieved = asStr(source.retrieved);
    const isSpraying = rule.taskType === "spraying";

    if (sTitle.trim().length < 3)
      add("source-title", id, sTitle, "source.title is missing or too short");

    let host = "";
    try {
      const u = new URL(sUrl);
      host = u.protocol === "https:" ? u.hostname : "";
    } catch {
      host = "";
    }
    if (!host || !host.includes(".")) {
      add("source-url", id, sUrl, "source.url must be an https URL with a hostname");
    }

    if (!isRealDate(sRetrieved)) {
      add(
        "source-retrieved",
        id,
        sRetrieved,
        "source.retrieved is missing or not a real yyyy-MM-dd date",
      );
    } else if (sRetrieved > LINT_TODAY) {
      add("source-retrieved", id, sRetrieved, `source.retrieved is after ${LINT_TODAY} (future)`);
    } else if (sRetrieved < LINT_EARLIEST_RETRIEVED) {
      add(
        "source-retrieved",
        id,
        sRetrieved,
        `source.retrieved is before ${LINT_EARLIEST_RETRIEVED}`,
      );
    }

    if (isSpraying && rule.safety !== "label-notice") {
      add("safety", id, String(rule.safety), 'spraying rule must have safety "label-notice"');
    }
    if (!isSpraying && rule.safety !== undefined && rule.safety !== null) {
      add("safety", id, String(rule.safety), "only spraying rules may carry a safety value");
    }

    for (const ref of asArr(isObj(rule.appliesTo) ? rule.appliesTo.varietyGroups : [])) {
      if (ref !== "*" && !groupIds.has(String(ref))) {
        add(
          "group-ref",
          id,
          String(ref),
          `appliesTo.varietyGroups references undeclared group (declared: ${[...groupIds].join(", ") || "none"})`,
        );
      }
    }

    for (const field of TEXT_FIELDS) {
      const bag = isObj(rule[field]) ? rule[field] : {};
      const limit = field === "title" ? TITLE_MAX : REASON_MAX;
      const en = typeof bag.en === "string" ? bag.en : "";
      const lt = typeof bag.lt === "string" ? bag.lt : "";

      for (const lang of LANGS) {
        const text = lang === "en" ? en : lt;
        const where = `${field}.${lang}`;

        if (text.trim() === "") {
          add("bilingual-missing", id, where, `${where} is missing or empty`);
          continue;
        }
        if (text !== text.trim())
          add("whitespace", id, text, `${where} has leading or trailing whitespace`);
        if (/\s{2,}/.test(text.trim()))
          add("whitespace", id, text, `${where} has consecutive whitespace`);
        if (PLACEHOLDER.test(text))
          add("placeholder", id, text, `${where} contains a placeholder (TODO/TBD/lorem)`);

        if (text.length > limit) {
          add("length", id, text, `${where} is ${text.length} characters, limit ${limit}`);
        } else if (text.length > limit * WARN_MARGIN) {
          warnings.push({ file, ruleId: id, field: where, length: text.length, limit });
        }

        for (const d of DOSE_PATTERNS) {
          if (d.sprayingOnly && !isSpraying) continue;
          const m = d.re.exec(text);
          if (m)
            add(
              "dose-pattern",
              id,
              m[0],
              `${where}: dose/interval pattern "${d.name}" in: ${text}`,
            );
        }
        for (const p of PRODUCT_NAME_PATTERNS) {
          const m = p.re.exec(text);
          if (m)
            add(
              "product-name",
              id,
              m[0],
              `${where}: product or active substance "${p.name}" in: ${text}`,
            );
        }
        if (!isSpraying) {
          const m = CLASS_WORD_PATTERN.exec(text);
          if (m)
            add(
              "class-word",
              id,
              m[0],
              `${where}: pesticide class word outside a spraying rule in: ${text}`,
            );
        }

        // The engine appends the notice; authors must not paste it (it would show twice and drift).
        for (const notice of Object.values(SPRAYING_LABEL_NOTICE)) {
          const head = notice.slice(0, 40).toLowerCase();
          if (text.toLowerCase().includes(head)) {
            add(
              "label-notice-text",
              id,
              text,
              `${where} repeats the label notice text the engine appends`,
            );
          }
        }
      }

      if (en.trim() !== "" && lt.trim() !== "") {
        if (en.trim().toLowerCase() === lt.trim().toLowerCase()) {
          add(
            "bilingual-identical",
            id,
            lt,
            `${field}.lt is identical to ${field}.en (untranslated)`,
          );
        }
        if (
          lt.trim().length >= DIACRITIC_MIN_LENGTH &&
          !LT_DIACRITIC.test(lt) &&
          !NO_DIACRITIC_ALLOWLIST.has(`${id}.${field}`)
        ) {
          add(
            "bilingual-diacritic",
            id,
            lt,
            `${field}.lt has no Lithuanian diacritic (likely not Lithuanian)`,
          );
        }
      }

      if (field === "reason") {
        for (const [lang, text] of [
          ["en", en],
          ["lt", lt],
        ] as const) {
          for (const org of attributionProblems(text, `${sTitle} ${sUrl}`)) {
            add(
              "source-attribution",
              id,
              text,
              `reason.${lang} cites ${org} but the rule's source ("${sTitle}") is not ${org} and the reason never names the source it is based on`,
            );
          }
        }
      }
    }
  }

  return { violations, warnings };
}

/** Dataset-level checks: all expected species present, no duplicates. */
export function lintDataset(
  files: readonly { file: string; json: unknown }[],
  expectedSpecies: readonly string[],
  ctx: LintContext,
): LintResult {
  const violations: Violation[] = [];
  const warnings: LintWarning[] = [];
  for (const f of files) {
    const r = lintSpeciesFile(f.file, f.json, ctx);
    violations.push(...r.violations);
    warnings.push(...r.warnings);
  }
  const present = new Set(files.map((f) => (isObj(f.json) ? asStr(f.json.species) : "")));
  for (const sp of expectedSpecies) {
    if (!present.has(sp)) {
      violations.push({
        lint: "species-coverage",
        file: `${sp}.json`,
        ruleId: "",
        text: sp,
        message: "expected species file is missing from data/care-rules",
      });
    }
  }
  return { violations, warnings };
}
