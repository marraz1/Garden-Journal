/**
 * Manual orphan sweeper: `npm run blobs:sweep [-- flags]`.
 *
 * DRY-RUN BY DEFAULT: prints what it would delete and deletes nothing. Only
 * `--apply` deletes, and only with `--confirm-host <db-host>` and
 * `--confirm-store <blob-store-host>` matching the printed hosts. Never deletes a blob that the database references or that
 * is younger than the threshold; at most `--max-delete` blobs per run.
 *
 *   --apply                 actually delete
 *   --confirm-host H        required with --apply; must equal the printed DB host
 *   --confirm-store S       required with --apply; must equal the printed blob store host
 *   --min-age-hours N       age threshold (default 24, floor 1)
 *   --allow-young           allow --min-age-hours below 1 (DANGEROUS)
 *   --max-delete N          hard cap per run (default 100)
 *   --prefix P              backgrounds/ or gardens/ (repeatable; default both)
 *   --force-ratio           skip the orphan/referenced plausibility check (DANGEROUS)
 *
 * Env (DATABASE_URL, BLOB_READ_WRITE_TOKEN) comes from .env.local via the npm
 * script. It acts on whatever store that token points at: check the printed
 * host and store first.
 */
import { del } from "@vercel/blob";
import {
  applyCommand,
  checkApplyGuards,
  hostOf,
  parseSweepArgs,
  planSweep,
  type BlobEntry,
} from "../src/lib/blob-sweep";

async function main() {
  const opts = parseSweepArgs(process.argv.slice(2));
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not set");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

  // Imported late so the pure parts above load without a database connection.
  const { listAllBlobs, loadBlobReferences } = await import("../src/lib/blob-housekeeping");

  const dbHost = hostOf(process.env.DATABASE_URL);
  console.log(`database host: ${dbHost ?? "(unparseable)"}`);
  console.log(opts.apply ? "MODE: APPLY (deleting)" : "MODE: dry-run (nothing is deleted)");
  const blobs: BlobEntry[] = [];
  for (const prefix of opts.prefixes) blobs.push(...(await listAllBlobs(prefix)));
  const refs = await loadBlobReferences();
  // Store identity comes from a blob URL host (`<storeId>.public.blob...`), never the token.
  const storeHost = blobs[0] ? hostOf(blobs[0].url) : null;
  console.log(`blob store: ${storeHost ?? "(no blobs found)"}`);

  const plan = planSweep({
    blobs,
    refs,
    now: new Date(),
    minAgeHours: opts.minAgeHours,
    maxDeletes: opts.maxDelete,
  });

  console.log(
    `scanned=${plan.scanned} referenced=${plan.referenced} tooYoung(<${opts.minAgeHours}h)=${plan.tooYoung} ` +
      `orphans=${plan.toDelete.length + plan.skippedByCap} toDelete=${plan.toDelete.length} skippedByCap=${plan.skippedByCap}`,
  );
  for (const b of plan.toDelete) console.log(`  ${b.pathname}  (${b.uploadedAt.toISOString()})`);

  if (!opts.apply || plan.toDelete.length === 0) {
    const cmd = applyCommand(dbHost, storeHost);
    if (!opts.apply && plan.toDelete.length > 0 && cmd) {
      console.log(`To delete these (after reading the list), run: ${cmd}`);
    }
    return;
  }
  const guard = checkApplyGuards({
    dbHost,
    confirmHost: opts.confirmHost,
    storeHost,
    confirmStore: opts.confirmStore,
    plan,
    forceRatio: opts.forceRatio,
  });
  if (!guard.ok) throw new Error(`Refusing to delete: ${guard.reason}`);

  let deleted = 0;
  const batch = 100;
  for (let i = 0; i < plan.toDelete.length; i += batch) {
    const chunk = plan.toDelete.slice(i, i + batch);
    try {
      await del(chunk.map((b) => b.url));
      deleted += chunk.length;
    } catch (error) {
      console.error(`Batch failed, stopping: ${error instanceof Error ? error.name : "error"}`);
      process.exitCode = 1;
      break;
    }
  }
  console.log(`Deleted ${deleted} of ${plan.toDelete.length}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
