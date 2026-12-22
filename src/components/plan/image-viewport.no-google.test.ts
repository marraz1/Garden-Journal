import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// AC6: an image plan must never load Google Maps code. Walk the static import
// graph of the viewport and fail if it reaches a Google module, the Maps
// loader, or the Google camera adapter.
const SRC = resolve(process.cwd(), "src");
const ENTRIES = [
  "components/plan/image-viewport.tsx",
  "components/plan/image-background.tsx",
  "lib/plan/image-camera.ts",
  "lib/plan/image-gestures.ts",
];
const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const FORBIDDEN_PATH = /google|maps\/config|map-provider|map-bridge|plan-map-layer|use-google/i;
/** Repo-relative path with forward slashes, so the patterns match on Windows too. */
const rel = (f: string) => f.slice(SRC.length).replaceAll("\\", "/");
const FORBIDDEN_CONTENT = /@googlemaps|@vis\.gl|maps\.googleapis|google\.maps|importLibrary/;

function resolveModule(spec: string, from: string): string | null {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null; // a package: checked by name below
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

/** `overrides` replaces a file's source, to prove the guard fails when a Google import appears. */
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
    for (const m of text.matchAll(IMPORT)) {
      const next = resolveModule(m[1], file);
      if (next) queue.push(next);
      else if (!m[1].startsWith(".") && !m[1].startsWith("@/")) packages.add(m[1]);
    }
  }
  return { files: [...seen], packages: [...packages], sources };
}

const badPaths = (files: string[]) => files.filter((f) => FORBIDDEN_PATH.test(rel(f)));

describe("image plan imports no Google code (AC6)", () => {
  const { files, packages, sources } = graph();

  it("walks a real graph", () => {
    expect(files.length).toBeGreaterThan(8);
    expect(files.some((f) => f.endsWith("plan-map-controls.tsx"))).toBe(true);
  });

  it("reaches no Google module by path", () => {
    expect(badPaths(files)).toEqual([]);
  });

  it("no reachable file mentions the Maps API", () => {
    const bad = files.filter((f) => FORBIDDEN_CONTENT.test(sources.get(f)!));
    expect(bad.map(rel)).toEqual([]);
  });

  it("depends on no Google package", () => {
    expect(packages.filter((p) => /google|vis\.gl/i.test(p))).toEqual([]);
  });

  it("fails when the viewport imports the Maps loader (works with Windows separators)", () => {
    const viewport = "components/plan/image-viewport.tsx";
    const src = readFileSync(join(SRC, viewport), "utf8");
    const bad = graph({ [`/${viewport}`]: `${src}\nimport "@/lib/maps/config";\n` });
    expect(rel(join(SRC, "lib/maps/config.ts"))).toBe("/lib/maps/config.ts");
    expect(badPaths(bad.files).map(rel)).toContain("/lib/maps/config.ts");
  });

  it("fails when a reachable file imports a Google package or module name", () => {
    const viewport = "components/plan/image-viewport.tsx";
    const src = readFileSync(join(SRC, viewport), "utf8");
    const bad = graph({
      [`/${viewport}`]: `${src}\nimport "@/components/plan/google-map-background";\n`,
    });
    expect(badPaths(bad.files).length).toBeGreaterThan(0);
  });
});
