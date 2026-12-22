import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// IMG-07 AC5: the plan shell, the object layer and the object picker serve both
// map and image gardens, so they may reach Google Maps only through a dynamic
// `import()` (PlanMapLayer's lazy MapScene), which is never fetched for an image
// garden. This walks STATIC imports only and fails if Google is reachable that way.
const SRC = resolve(process.cwd(), "src");
const ENTRIES = [
  "components/plan/plan-shell.tsx",
  "components/plan/plan-objects.tsx",
  "components/objects/object-picker.tsx",
];
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s(?:[^;"']*?\sfrom\s)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const FORBIDDEN_PATH = /map-scene|map-provider|map-bridge|google-map-background/i;
/** What would load the Maps JS API if it were evaluated. */
const LOADER = /from\s+["']@(googlemaps|vis\.gl)|maps\.googleapis|importLibrary\(/;
const rel = (f: string) => f.slice(SRC.length).replaceAll("\\", "/");

function resolveModule(spec: string, from: string): string | null {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(c) && /\.(ts|tsx)$/.test(c)) return c;
  }
  return null;
}

function graph(overrides: Record<string, string> = {}) {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const dynamic = new Set<string>();
  const sources = new Map<string, string>();
  const queue = ENTRIES.map((e) => join(SRC, e));
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = overrides[rel(file)] ?? readFileSync(file, "utf8");
    sources.set(file, text);
    for (const m of text.matchAll(DYNAMIC_IMPORT)) dynamic.add(m[1]);
    for (const m of text.matchAll(STATIC_IMPORT)) {
      const next = resolveModule(m[1], file);
      if (next) queue.push(next);
      else if (!m[1].startsWith(".") && !m[1].startsWith("@/")) packages.add(m[1]);
    }
  }
  return { files: [...seen], packages: [...packages], dynamic: [...dynamic], sources };
}

describe("plan shell, object layer and picker import no Google code statically", () => {
  const { files, packages, dynamic, sources } = graph();

  it("walks a real graph that includes the lazy map layer and the image viewport", () => {
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((f) => f.endsWith("plan-map-layer.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("image-viewport.tsx"))).toBe(true);
  });

  it("reaches Maps only through the lazy MapScene import", () => {
    expect(files.filter((f) => FORBIDDEN_PATH.test(rel(f))).map(rel)).toEqual([]);
    expect(files.filter((f) => LOADER.test(sources.get(f)!)).map(rel)).toEqual([]);
    expect(packages.filter((p) => /@googlemaps|vis\.gl|googleapis/i.test(p))).toEqual([]);
    expect(dynamic.filter((d) => /map-scene/.test(d))).toEqual(["./map-scene"]);
  });

  it("fails if the shell imports the Maps scene statically", () => {
    const f = "components/plan/plan-shell.tsx";
    const src = readFileSync(join(SRC, f), "utf8");
    const bad = graph({ [`/${f}`]: `${src}\nimport "./map-scene";\n` });
    expect(bad.files.filter((x) => FORBIDDEN_PATH.test(rel(x))).map(rel)).toContain(
      "/components/plan/map-scene.tsx",
    );
  });
});
