import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";

type Tree = { [key: string]: string | Tree };

function has(tree: Tree, path: string): boolean {
  let node: string | Tree = tree;
  for (const part of path.split(".")) {
    if (typeof node === "string" || !(part in node)) return false;
    node = node[part];
  }
  return true;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/**
 * Static check: every `t("literal.key")` call resolves in the catalog for the
 * namespace its `t` was bound to. Only files that bind `t` once, to a literal
 * namespace, are checked; dynamic keys and multi-namespace files are skipped
 * rather than guessed at. Catalog parity (lt <-> en) is covered elsewhere.
 */
describe("message key usage", () => {
  it("resolves every literal t() key in its namespace", () => {
    const missing: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      const text = readFileSync(file, "utf8");
      const bindings = [
        ...text.matchAll(
          /\bconst\s+t\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*"([\w.]+)"\s*\)/g,
        ),
      ];
      if (bindings.length !== 1) continue;
      const ns = bindings[0][1];
      for (const call of text.matchAll(/(?<![\w.])t\(\s*"([\w.]+)"/g)) {
        const full = `${ns}.${call[1]}`;
        if (!has(en as Tree, full)) missing.push(`${file.split("src")[1]}: ${full}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("resolves the namespace-named translators in the layout and manifest", () => {
    const missing: string[] = [];
    for (const file of ["src/app/[locale]/layout.tsx", "src/app/manifest.ts"]) {
      const text = readFileSync(join(process.cwd(), file), "utf8");
      for (const call of text.matchAll(/(?<![\w.])(common|meta)\(\s*"([\w.]+)"/g)) {
        if (!has(en as Tree, `${call[1]}.${call[2]}`))
          missing.push(`${file}: ${call[1]}.${call[2]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps the shared dialog and sheet close labels out of hard-coded English", () => {
    for (const file of ["dialog", "sheet"]) {
      const text = readFileSync(join(process.cwd(), `src/components/ui/${file}.tsx`), "utf8");
      expect(text).not.toMatch(/sr-only">\s*Close\s*</);
      expect(text).toContain('useTranslations("common")');
      expect(text).toContain('t("close")');
    }
  });
});
