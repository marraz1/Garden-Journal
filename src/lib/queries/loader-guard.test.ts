import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Defence in depth for access control. Every exported loader in src/lib/queries
// must either call requireGardenAccess itself or be listed in ALLOWED_UNGUARDED
// with the reason it is safe. A new loader that does neither fails CI, so the
// "callers authorise first" invariant cannot silently erode.
//
// This is a static source scan (no database): it checks that the guard is
// present in the loader body, not that the guard works (guards.ts owns that).

const QUERIES_DIR = __dirname;

/** Loaders that do not guard themselves, and why that is acceptable. */
export const ALLOWED_UNGUARDED: Record<string, string> = {
  "bed-detail.ts#getBedDetail":
    "Called only from beds/[bedId]/page.tsx after getBed + requireGardenAccess on the bed's garden.",
  "beds.ts#getBed":
    "Returns only the bed's gardenId/identity so the caller can authorise; the page guards before loading detail.",
  "dashboard.ts#getDashboardData":
    "Called only from (app)/page.tsx after requireGardenAccess(gardenId, 'view').",
  "invites.ts#getInvitePreview":
    "Pre-membership by design: the invite token is the credential and only a garden name/inviter preview is returned.",
  "invites.ts#listInvites":
    "Called only from settings/page.tsx after requireGardenAccess, and only for owners.",
  "members.ts#listMembers":
    "Called only from settings/page.tsx after requireGardenAccess(active.id, 'view').",
  "object-edit.ts#getObjectEditData":
    "Called only from objects/[objectId]/edit/page.tsx after getObjectGardenId + requireGardenAccess('editContent').",
  "object-page.ts#getObjectGardenId":
    "Authorisation helper: returns only the garden id so the caller can run requireGardenAccess.",
  "object-page.ts#getBedObjectLink":
    "Authorisation helper: returns the garden id for the caller to guard; called after requireGardenAccess in the bed page.",
  "object-page.ts#getObjectPage":
    "Called only from objects/[objectId]/page.tsx after getObjectGardenId + requireGardenAccess('view').",
  "progress.ts#listProgress":
    "Called only from progress/page.tsx after requireGardenAccess(gardenId, 'view').",
  "reset-token.ts#isResetTokenUsable":
    "Not garden data: checks a password-reset token (the credential itself) and returns a boolean.",
  "tasks.ts#listTasks":
    "Called only from tasks/page.tsx after requireGardenAccess(gardenId, 'view').",
  "v1-beds.ts#listV1GridBeds":
    "Called only from plan/link/image/page.tsx after requireGardenAccess(active.id, 'manageGarden').",
};

const EXPORT_RE = /^export\s+(?:async\s+function\s+(\w+)|function\s+(\w+)|const\s+(\w+))/gm;

interface Loader {
  key: string;
  guarded: boolean;
}

export function scanLoaders(file: string, source: string): Loader[] {
  const starts = [...source.matchAll(EXPORT_RE)].map((m) => ({
    name: m[1] ?? m[2] ?? m[3],
    index: m.index ?? 0,
  }));
  return starts.map((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : source.length;
    return {
      key: `${file}#${s.name}`,
      guarded: /\brequireGardenAccess\s*\(/.test(source.slice(s.index, end)),
    };
  });
}

function loadAll(): Loader[] {
  return readdirSync(QUERIES_DIR)
    .filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f))
    .flatMap((f) => scanLoaders(f, readFileSync(path.join(QUERIES_DIR, f), "utf8")));
}

describe("query loaders are guarded or explicitly allow-listed", () => {
  const loaders = loadAll();

  it("finds the loaders (scan is not vacuous)", () => {
    expect(loaders.length).toBeGreaterThan(10);
    expect(loaders.some((l) => l.guarded)).toBe(true);
  });

  it("every loader calls requireGardenAccess or is allow-listed", () => {
    const offenders = loaders
      .filter((l) => !l.guarded && !(l.key in ALLOWED_UNGUARDED))
      .map((l) => l.key);
    expect(
      offenders,
      "add requireGardenAccess to these loaders or allow-list them with a reason",
    ).toEqual([]);
  });

  it("allow-list has no stale or now-guarded entries, and every reason is non-empty", () => {
    const byKey = new Map(loaders.map((l) => [l.key, l]));
    const stale = Object.keys(ALLOWED_UNGUARDED).filter(
      (k) => !byKey.has(k) || byKey.get(k)!.guarded,
    );
    expect(stale).toEqual([]);
    for (const reason of Object.values(ALLOWED_UNGUARDED))
      expect(reason.trim().length).toBeGreaterThan(20);
  });

  it("detects an unguarded loader in a synthetic file (scanner self-check)", () => {
    const src = [
      "export async function ok(id: string) { await requireGardenAccess(id, 'view'); }",
      "export async function bad(id: string) { return id; }",
      "export const cached = cache(async (id: string) => { await requireGardenAccess(id); });",
    ].join("\n");
    expect(scanLoaders("x.ts", src)).toEqual([
      { key: "x.ts#ok", guarded: true },
      { key: "x.ts#bad", guarded: false },
      { key: "x.ts#cached", guarded: true },
    ]);
  });
});
