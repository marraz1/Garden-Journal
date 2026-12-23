import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Image gardens never load Google Maps: walk the static import graph of the
// image Settings section (the server actions are a network boundary, so the
// walk stops there) and fail on any Google module, the Maps config/loader, the
// map-based boundary sheet or the old locate/boundary wizard.
const SRC = resolve(process.cwd(), "src");
const ENTRIES = ["components/settings/image-plot-section.tsx"];
const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const FORBIDDEN_PATH =
  /google|maps\/config|map-provider|map-bridge|plan-map-layer|use-google|components\/garden-wizard\/|components\/settings\/(boundary-edit-sheet|plot-section)|lib\/garden-wizard\/(locate|plot-preview)/i;
const FORBIDDEN_CONTENT = /@googlemaps|@vis\.gl|maps\.googleapis|google\.maps|importLibrary/;
const rel = (f: string) => f.slice(SRC.length).replaceAll("\\", "/");

function resolveModule(spec: string, from: string): string | null {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(c) && /\.(ts|tsx)$/.test(c)) return c;
  }
  return null;
}

function graph(overrides: Record<string, string> = {}) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const sources = new Map<string, string>();
  const queue = ENTRIES.map((e) => join(SRC, e));
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = overrides[rel(file)] ?? readFileSync(file, "utf8");
    sources.set(file, text);
    // Type-only imports are erased at build time and ship no code.
    const runtime = text.replace(/import type[^;]*?;/g, "");
    for (const m of runtime.matchAll(IMPORT)) {
      if (m[1].startsWith("@/actions/")) continue; // server boundary
      const next = resolveModule(m[1], file);
      if (next) queue.push(next);
      else if (!m[1].startsWith(".") && !m[1].startsWith("@/")) packages.add(m[1]);
    }
  }
  return { files: [...seen], packages: [...packages], sources };
}

describe("image Settings section imports no Google code", () => {
  const { files, packages, sources } = graph();

  it("walks a real graph that includes both sheets, the editor and the viewport", () => {
    expect(files.some((f) => f.endsWith("image-outline-sheet.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("image-background-sheet.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("boundary-editor.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("image-viewport.tsx"))).toBe(true);
  });

  it("reaches no Google, Maps-config, map sheet or old-wizard module", () => {
    expect(files.filter((f) => FORBIDDEN_PATH.test(rel(f))).map(rel)).toEqual([]);
  });

  it("mentions no Maps API and depends on no Google package", () => {
    expect(files.filter((f) => FORBIDDEN_CONTENT.test(sources.get(f)!)).map(rel)).toEqual([]);
    expect(packages.filter((p) => /google|vis\.gl/i.test(p))).toEqual([]);
  });

  it("the page routes image gardens to this section and map gardens keep PlotSection", () => {
    const page = readFileSync(join(SRC, "app/[locale]/(app)/settings/page.tsx"), "utf8");
    // Routed on the picture before the outline, so an unreadable boundary cannot demote it.
    expect(page).toMatch(/kind === "image"[\s\S]*<ImagePlotSection/);
    expect(page.indexOf("<ImagePlotSection")).toBeLessThan(page.indexOf("<PlotSection"));
    expect(page).toContain("<PlotSection");
  });

  it("fails when the section imports the map boundary sheet or the Maps loader", () => {
    const entry = ENTRIES[0];
    const src = readFileSync(join(SRC, entry), "utf8");
    const bad = graph({
      [`/${entry}`]: `${src}\nimport "@/components/settings/boundary-edit-sheet";\nimport "@/lib/maps/config";\n`,
    });
    const hit = bad.files.filter((f) => FORBIDDEN_PATH.test(rel(f))).map(rel);
    expect(hit).toContain("/lib/maps/config.ts");
    expect(hit).toContain("/components/settings/boundary-edit-sheet.tsx");
  });
});
