import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Spec section 8.4: coordinates are personal data. They may only reach garden
// members, so nothing reachable without membership may touch them.
const SRC = path.resolve(import.meta.dirname, "..");
const FORBIDDEN = /origin(Lat|Lng)|origin_(lat|lng)|\bboundary\b|geometry|coordinates/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const read = (p: string) => readFileSync(p, "utf8");
const rel = (p: string) => path.relative(SRC, p).replaceAll("\\", "/");

describe("public surface carries no coordinates", () => {
  // Everything under src/app outside the signed-in (app) group, plus API routes.
  const publicFiles = files(path.join(SRC, "app")).filter((f) => !rel(f).includes("/(app)/"));

  it("finds the public routes it is supposed to guard", () => {
    const names = publicFiles.map(rel);
    expect(names).toContain("app/[locale]/join/[token]/page.tsx");
  });

  it.each(publicFiles.map((f) => [rel(f), f]))("%s", (_name, file) => {
    expect(read(file)).not.toMatch(FORBIDDEN);
  });

  it("the invite preview query selects no coordinate column", () => {
    const source = read(path.join(SRC, "lib/queries/invites.ts"));
    const preview = source.slice(
      source.indexOf("getInvitePreview"),
      source.indexOf("export async function listInvites"),
    );
    expect(preview).not.toMatch(FORBIDDEN);
    expect(preview).toContain("gardenName: gardens.name");
  });

  it("the join page components do not import map or plan code", () => {
    const join = read(path.join(SRC, "app/[locale]/join/[token]/page.tsx"));
    expect(join).not.toMatch(/components\/(plan|boundary|garden-wizard|migrate|object)/);
  });
});
