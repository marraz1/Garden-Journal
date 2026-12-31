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

  it("the public InvitePreview shape carries no coordinate field", () => {
    const source = read(path.join(SRC, "lib/queries/invites.ts"));
    const shape = source.slice(
      source.indexOf("export interface InvitePreview"),
      source.indexOf("/** Public lookup"),
    );
    expect(shape).toContain("gardenName");
    expect(shape).not.toMatch(FORBIDDEN);
  });

  it("the invite preview select lists explicit columns only", () => {
    const source = read(path.join(SRC, "lib/queries/invites.ts"));
    const start = source.indexOf(".select({", source.indexOf("getInvitePreview"));
    const list = source.slice(start + ".select({".length, source.indexOf("})", start));
    const entries = list
      .split("\n")
      .map((l) => l.trim().replace(/,$/, ""))
      .filter(Boolean);
    expect(entries.length).toBeGreaterThan(0);
    // `name: table.column` only: a whole table (`gardens,` / `garden: gardens` /
    // `...gardens`) would pull in the coordinate columns.
    for (const entry of entries) expect(entry).toMatch(/^\w+: \w+\.\w+$/);
  });

  // Public pages and the client components they render. Anything that can load
  // garden data (guards, active-garden, garden-image, db, other queries) is
  // deliberately absent: adding one must be a conscious edit of this list.
  const ALLOWED_IMPORTS = [
    /^@\/lib\/auth$/,
    /^@\/lib\/queries\/(invites|reset-token)$/,
    /^@\/lib\/invite-state$/,
    /^@\/lib\/passwords$/,
    /^@\/lib\/safe-callback$/,
    /^@\/actions\/(auth|invites)$/,
    /^@\/components\/(ui\/[\w-]+|auth\/[\w-]+|garden\/join-button|google-icon|agent-demo-link|theme-provider)$/,
    /^@\/i18n\/[\w-]+$/,
    /^\.\.\/globals\.css$/,
    /^\.\/[\w-]+$/,
    /^(next|next\/[\w/-]+|react|next-intl|next-intl\/server|lucide-react|sonner)$/,
  ];
  // The blob token route is the one public-path file that legitimately reads
  // membership, and it does so through the guards before issuing any token.
  const EXTRA_IMPORTS: Record<string, RegExp[]> = {
    // Static instructions and tool names for the in-app assistant; no garden data.
    "app/api/assistant/agent/[file]/route.ts": [/^@\/lib\/assistant\/network$/],
    "app/api/blob/upload/route.ts": [
      /^@vercel\/blob\/client$/,
      /^@\/lib\/blob-upload$/,
      /^@\/lib\/blob-sweep$/,
      /^@\/lib\/blob-housekeeping$/,
      /^@\/lib\/guards$/,
    ],
  };
  const publicSurface = [
    ...publicFiles,
    path.join(SRC, "components/garden/join-button.tsx"),
    ...files(path.join(SRC, "components/auth")),
  ];

  it.each(publicSurface.map((f) => [rel(f), f]))("%s imports only allowed modules", (_n, file) => {
    const source = read(file);
    const specs = [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(
      (m) => m[1],
    );
    for (const spec of specs) {
      expect(
        [...ALLOWED_IMPORTS, ...(EXTRA_IMPORTS[rel(file)] ?? [])].some((re) => re.test(spec)),
        `${rel(file)} imports ${spec}`,
      ).toBe(true);
    }
  });

  it("the join page components do not import map or plan code", () => {
    const join = read(path.join(SRC, "app/[locale]/join/[token]/page.tsx"));
    expect(join).not.toMatch(/components\/(plan|boundary|garden-wizard|migrate|object)/);
  });
});
