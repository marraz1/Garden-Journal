import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// IMG-09 AC1: linking a V1 plan to an image needs no Google Maps key and loads no
// Google code. Walk the static import graph of the wizard (the server action
// is a network boundary, not client code, so the walk stops there) and fail on
// any Google module, the Maps config/loader, or the old locate/boundary wizard.
const SRC = resolve(process.cwd(), "src");
const ENTRIES = ["components/image-wizard/link-v1-image-wizard.tsx"];
const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const FORBIDDEN_PATH =
  /google|maps\/config|map-provider|map-bridge|plan-map-layer|use-google|components\/garden-wizard\/|lib\/garden-wizard\/(locate|plot-preview)/i;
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

describe("V1 image link wizard imports no Google code (AC1)", () => {
  const { files, packages, sources } = graph();

  it("walks a real graph that includes the editor and the viewport", () => {
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((f) => f.endsWith("boundary-editor.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("image-viewport.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("placement-overlay.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("link-v1-image-place-step.tsx"))).toBe(true);
  });

  it("reaches no Google, Maps-config or old-wizard module", () => {
    expect(files.filter((f) => FORBIDDEN_PATH.test(rel(f))).map(rel)).toEqual([]);
  });

  it("mentions no Maps API and depends on no Google package", () => {
    expect(files.filter((f) => FORBIDDEN_CONTENT.test(sources.get(f)!)).map(rel)).toEqual([]);
    expect(packages.filter((p) => /google|vis\.gl/i.test(p))).toEqual([]);
  });

  it("the page never reads the maps config", () => {
    const page = readFileSync(join(SRC, "app/[locale]/(app)/plan/link/image/page.tsx"), "utf8");
    expect(page).not.toMatch(/from "[^"]*(maps|components\/garden-wizard|components\/migrate)/i);
    expect(page).toContain("link-v1-image-wizard");
    expect(page).toContain('"manageGarden"');
  });

  it("fails when the wizard imports the old boundary step or the Maps loader", () => {
    const entry = ENTRIES[0];
    const src = readFileSync(join(SRC, entry), "utf8");
    const bad = graph({
      [`/${entry}`]: `${src}\nimport "@/components/garden-wizard/boundary-step";\nimport "@/lib/maps/config";\n`,
    });
    const hit = bad.files.filter((f) => FORBIDDEN_PATH.test(rel(f))).map(rel);
    expect(hit).toContain("/lib/maps/config.ts");
    expect(hit).toContain("/components/garden-wizard/boundary-step.tsx");
  });
});
