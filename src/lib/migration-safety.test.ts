import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeMigration, checkDirectory } from "../../scripts/check-migrations.mjs";

describe("analyzeMigration", () => {
  it("passes additive SQL", () => {
    const sql = `CREATE TABLE "x" ("id" uuid);--> statement-breakpoint
ALTER TABLE "x" ADD COLUMN "n" text;--> statement-breakpoint
ALTER TABLE "x" ALTER COLUMN "n" DROP NOT NULL;`;
    expect(analyzeMigration(sql).findings).toEqual([]);
  });

  it.each([
    ['ALTER TABLE "x" DROP COLUMN "n";', "DROP COLUMN"],
    ['drop table "x";', "DROP TABLE"],
    ['DROP\n  TABLE IF EXISTS "x";', "DROP TABLE"],
    ["DROP TYPE foo;", "DROP TYPE"],
    ['TRUNCATE "x";', "TRUNCATE"],
    ['ALTER TABLE "x" RENAME COLUMN "a" TO "b";', "RENAME"],
    ['ALTER TABLE "x" RENAME TO "y";', "RENAME"],
    ['ALTER TABLE "x" ALTER COLUMN "a" SET DATA TYPE integer;', "ALTER COLUMN TYPE"],
    ['DELETE FROM "x";', "DELETE without WHERE"],
  ])("flags %s", (sql, id) => {
    expect(analyzeMigration(sql).findings).toContain(id);
  });

  it("allows DELETE with WHERE", () => {
    expect(analyzeMigration(`DELETE FROM "x" WHERE "a" = 1;`).findings).toEqual([]);
  });

  it("ignores comments and string literals", () => {
    const sql = `-- DROP TABLE old\n/* DROP COLUMN a */\nINSERT INTO "t" VALUES ('drop table x');`;
    expect(analyzeMigration(sql).findings).toEqual([]);
  });

  it("honours the opt-out marker only with a reason", () => {
    const base = `ALTER TABLE "x" DROP COLUMN "n";`;
    const ok = analyzeMigration(
      `-- migration-safety: allow-destructive column unused since release 2026-11\n${base}`,
    );
    expect(ok.allowed).toBe(true);
    const noReason = analyzeMigration(`-- migration-safety: allow-destructive\n${base}`);
    expect(noReason.allowed).toBe(false);
    expect(noReason.markerError).toMatch(/reason/);
    expect(analyzeMigration(base).allowed).toBe(false);
  });
});

describe("checkDirectory", () => {
  it("reports unmarked destructive files and accepts marked ones", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mig-"));
    try {
      writeFileSync(path.join(dir, "0001_ok.sql"), `ALTER TABLE "x" ADD COLUMN "a" text;`);
      writeFileSync(path.join(dir, "0002_bad.sql"), `ALTER TABLE "x" DROP COLUMN "a";`);
      writeFileSync(
        path.join(dir, "0003_marked.sql"),
        `-- migration-safety: allow-destructive column dropped after code stopped reading it\nDROP TABLE "y";`,
      );
      const problems = checkDirectory(dir);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("0002_bad.sql");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes every migration currently in drizzle/", () => {
    expect(checkDirectory(path.resolve(import.meta.dirname, "../../drizzle"))).toEqual([]);
  });
});
