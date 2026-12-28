import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import lt from "../../messages/lt.json";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, path: string[] = []): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[...path, key].join(".")] : leaves(value, [...path, key]),
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/**
 * Keys whose lookup is built at runtime from data this scan cannot follow
 * (server-action error codes, object kinds, planner issue types, recurrence
 * rules, task buckets, invite statuses, nav items). They are kept as groups; a
 * new key under one of these prefixes is not flagged. Everything else must be
 * reachable from a `t("literal")` call or a template-string prefix.
 */
const DYNAMIC_PREFIXES = [
  "errors.", // ActionResult.error is always a key here
  "objectKinds.", // t(kind)
  "plants.family", // FAMILY_MESSAGE_KEY map
  "nav.", // item.labelKey
  "members.invite", // invite status / action error used as the key
  "tasks.today",
  "tasks.thisWeek",
  "tasks.later",
  "tasks.overdue", // t(bucket)
  "tasks.recurrence.", // describeRecurrence builds `${freq}Every[N]`
  "imageWizard.scaleErrors.", // tErr(error) from the scale validators
  "planDraw.", // t(issue.type), t(refusal)
];

/**
 * Static check that no message key is orphaned. Resolves `const t =
 * useTranslations("ns")` / `getTranslations` bindings (including the
 * `Promise.all` array form) to a namespace, collects literal calls and template
 * prefixes, then reports any lt.json key that nothing reaches. Lithuanian is
 * the source of truth for scope; parity with en.json is tested elsewhere.
 */
describe("unused message keys", () => {
  it("has no key that no source file can reach", () => {
    const used = new Set<string>();
    const prefixes = new Set<string>(DYNAMIC_PREFIXES);

    const record = (pre: string, text: string, v: string) => {
      const call = new RegExp(
        `(?<![\\w.])${v}(?:\\.(?:rich|raw|markup|has))?\\(\\s*(["'\`])([^"'\`]*)\\1`,
        "g",
      );
      for (const c of text.matchAll(call)) {
        if (c[1] === "`" && c[2].includes("${")) prefixes.add(pre + c[2].split("${")[0]);
        else used.add(pre + c[2]);
      }
    };

    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      const text = readFileSync(file, "utf8");
      const single =
        /\b(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([\w.]*)"|\{[^}]*namespace:\s*"([\w.]+)"[^}]*\})?\s*\)/g;
      for (const m of text.matchAll(single)) {
        const ns = m[2] ?? m[3] ?? "";
        record(ns ? `${ns}.` : "", text, m[1]);
      }
      const pair = /const\s*\[([^\]]+)\]\s*=\s*await\s+Promise\.all\(\[([\s\S]*?)\]\)/g;
      for (const m of text.matchAll(pair)) {
        const names = m[1].split(",").map((s) => s.trim());
        const nss = [
          ...m[2].matchAll(
            /getTranslations\(\s*(?:"([\w.]+)"|\{[^}]*namespace:\s*"([\w.]+)"[^}]*\})\s*\)/g,
          ),
        ].map((x) => x[1] ?? x[2]);
        names.forEach((v, i) => {
          if (nss[i]) record(`${nss[i]}.`, text, v);
        });
      }
      // The layout and manifest name their translators after the namespace.
      if (/(?:layout\.tsx|manifest\.ts)$/.test(file)) {
        for (const ns of ["common", "meta"]) record(`${ns}.`, text, ns);
      }
    }

    // The e-mail templates read their copy straight from the catalogs.
    const emailSource = readFileSync(join(process.cwd(), "src/lib/email-templates.ts"), "utf8");
    for (const m of emailSource.matchAll(/\bc\.(\w+)/g)) used.add(`email.${m[1]}`);

    const orphaned = leaves(lt as Tree).filter(
      (key) => !used.has(key) && ![...prefixes].some((p) => key.startsWith(p)),
    );
    expect(orphaned).toEqual([]);
  });
});
