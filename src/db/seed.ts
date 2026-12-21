/**
 * Seeds the plant catalog from ./catalog-data.
 *
 * Idempotent: rows are upserted on the unique name_lt, so run
 * `npm run db:seed` as often as you like. Run `npm run db:migrate` first so
 * the category column exists.
 */
// Env comes from `node --env-file-if-exists=.env.local` in the db:seed script.
// Loading it here would be too late: ESM evaluates imports before statements,
// so ./index would build its connection pool against an empty DATABASE_URL.
import { CATALOG } from "./catalog-data";
import { db } from "./index";
import { plantCatalog } from "./schema";

async function seed() {
  console.log(`Seeding ${CATALOG.length} plant catalog entries…`);

  for (const entry of CATALOG) {
    await db
      .insert(plantCatalog)
      .values(entry)
      .onConflictDoUpdate({ target: plantCatalog.nameLt, set: entry });
  }

  console.log("Done.");
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
