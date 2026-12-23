import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// IMG-11: Google Maps is gone. Google SIGN-IN (Auth.js) stays, so this looks
// only for the Maps package, its API hosts and its env keys.
const ROOT = process.cwd();
const SELF = resolve(ROOT, "src/lib/no-google-maps.test.ts");
const MAPS = /@vis\.gl|react-google-maps|@googlemaps|maps\.googleapis|google\.maps|GOOGLE_MAPS/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx|css)$/.test(name) ? [path] : [];
  });
}

describe("no Google Maps code is left (IMG-11)", () => {
  it("no source file mentions the Maps package, API or env keys", () => {
    const hits = sources(join(ROOT, "src"))
      .filter((f) => resolve(f) !== SELF)
      .filter((f) => MAPS.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("package.json depends on no Maps package", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(names.filter((n) => /google|vis\.gl/i.test(n))).toEqual([]);
  });

  it(".env.example has no Maps key (the sign-in keys are fine)", () => {
    expect(readFileSync(join(ROOT, ".env.example"), "utf8")).not.toMatch(/GOOGLE_MAPS/);
  });
});
