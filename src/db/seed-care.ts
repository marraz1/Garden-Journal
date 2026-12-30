/**
 * Loads data/care-rules/ + data/varieties.json into the care_* tables (AW-53).
 *
 * Idempotent (upserts on stable ids, prunes removed rows) and all-or-nothing:
 * the data is validated with the shared Zod schemas first, then written in one
 * transaction. Run `npm run db:migrate` first. Not part of the build or
 * `npm run db:seed`; run it by hand against the branch you want populated.
 */
// Env comes from `node --env-file-if-exists=.env.local` in the db:seed:care script.
import { loadCareRules } from "@/lib/care/db-loader";
import { db } from "./index";

async function main() {
  const counts = await loadCareRules(db);
  console.log("Care rules loaded:", JSON.stringify(counts));
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
