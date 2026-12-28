/**
 * Pure decisions for the orphan-blob sweeper (`npm run blobs:sweep`) and the
 * per-user background upload quota. No I/O: the caller injects the blob list
 * and the set of references found in the database, so the rules are testable
 * without Vercel Blob or Postgres.
 */

/** Everything tunable in one place. */
export const BLOB_HOUSEKEEPING = {
  /** Sweeper: a blob younger than this is never touched (uploads in flight, wizards open). */
  minAgeHours: 24,
  /** Sweeper: hard cap on deletions per `--apply` run. */
  maxDeletesPerRun: 100,
  /** Sweeper: prefixes scanned. */
  prefixes: ["backgrounds/", "gardens/"],
  /** Quota: unreferenced files a user may hold under `backgrounds/<userId>/`. */
  maxUnreferencedBackgrounds: 20,
  /** Quota: all files (referenced or not) a user may hold under that prefix. */
  maxTotalBackgrounds: 100,
  /** Sweeper: `--min-age-hours` may not go below this without `--allow-young`. */
  minAgeFloorHours: 1,
  /** `--apply` refuses when more than this share of scanned blobs would be orphans... */
  maxOrphanRatio: 0.5,
  /** ...or when fewer than this share of scanned blobs are referenced (wrong DB for this store). */
  minReferencedRatio: 0.1,
} as const;

export const SWEEP_PREFIXES: readonly string[] = BLOB_HOUSEKEEPING.prefixes;

export interface SweepOptions {
  apply: boolean;
  minAgeHours: number;
  maxDelete: number;
  prefixes: string[];
  confirmHost: string | null;
  confirmStore: string | null;
  allowYoung: boolean;
  forceRatio: boolean;
}

/** Parses the script's flags; throws a plain Error with a usable message. */
export function parseSweepArgs(argv: readonly string[]): SweepOptions {
  const opts: SweepOptions = {
    apply: false,
    minAgeHours: BLOB_HOUSEKEEPING.minAgeHours,
    maxDelete: BLOB_HOUSEKEEPING.maxDeletesPerRun,
    prefixes: [],
    confirmHost: null,
    confirmStore: null,
    allowYoung: false,
    forceRatio: false,
  };
  const num = (flag: string, v: string | undefined) => {
    const n = Number(v);
    if (v === undefined || v.trim() === "" || !Number.isFinite(n) || n < 0) {
      throw new Error(`${flag} needs a number >= 0`);
    }
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") opts.apply = true;
    else if (a === "--allow-young") opts.allowYoung = true;
    else if (a === "--force-ratio") opts.forceRatio = true;
    else if (a === "--min-age-hours") opts.minAgeHours = num(a, argv[++i]);
    else if (a === "--max-delete") opts.maxDelete = Math.floor(num(a, argv[++i]));
    else if (a === "--confirm-host") {
      const v = argv[++i];
      if (!v) throw new Error("--confirm-host needs the database host");
      opts.confirmHost = v;
    } else if (a === "--confirm-store") {
      const v = argv[++i];
      if (!v) throw new Error("--confirm-store needs the Blob store host");
      opts.confirmStore = v;
    } else if (a === "--prefix") {
      const p = argv[++i];
      if (!p || !SWEEP_PREFIXES.includes(p)) {
        throw new Error(`--prefix must be one of: ${SWEEP_PREFIXES.join(", ")}`);
      }
      if (!opts.prefixes.includes(p)) opts.prefixes.push(p);
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (opts.minAgeHours < BLOB_HOUSEKEEPING.minAgeFloorHours && !opts.allowYoung) {
    throw new Error(
      `--min-age-hours below ${BLOB_HOUSEKEEPING.minAgeFloorHours} needs --allow-young (uploads in flight would be deleted)`,
    );
  }
  if (opts.prefixes.length === 0) opts.prefixes = [...SWEEP_PREFIXES];
  return opts;
}

/** Host (and port) only; never the user, password or database name. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/** The exact command the dry run prints; null when either host is unknown. */
export function applyCommand(dbHost: string | null, storeHost: string | null): string | null {
  if (!dbHost || !storeHost) return null;
  return `npm run blobs:sweep -- --apply --confirm-host ${dbHost} --confirm-store ${storeHost}`;
}

export type ApplyGuard = { ok: true } | { ok: false; reason: string };

/**
 * Last checks before anything is deleted. Layered on purpose: the operator must
 * type both the DB host and the Blob store host (so the pairing is read, not
 * assumed), and the plan must look like a store this database actually
 * describes.
 */
export function checkApplyGuards(input: {
  dbHost: string | null;
  confirmHost: string | null;
  storeHost: string | null;
  confirmStore: string | null;
  plan: Pick<SweepPlan, "scanned" | "referenced" | "toDelete" | "skippedByCap">;
  forceRatio: boolean;
}): ApplyGuard {
  const { dbHost, confirmHost, storeHost, confirmStore, plan, forceRatio } = input;
  if (!dbHost) return { ok: false, reason: "cannot determine the database host" };
  if (confirmHost !== dbHost) {
    return { ok: false, reason: `--apply needs --confirm-host ${dbHost} (matching the database)` };
  }
  if (!storeHost) return { ok: false, reason: "cannot determine the Blob store host" };
  if (confirmStore !== storeHost) {
    return {
      ok: false,
      reason: `--apply needs --confirm-store ${storeHost} (matching the Blob store being swept)`,
    };
  }
  if (plan.referenced === 0) {
    return { ok: false, reason: "the database references no blobs at all (wrong branch?)" };
  }
  if (!forceRatio && plan.scanned > 0) {
    const orphans = plan.toDelete.length + plan.skippedByCap;
    if (orphans / plan.scanned > BLOB_HOUSEKEEPING.maxOrphanRatio) {
      return {
        ok: false,
        reason: `${orphans}/${plan.scanned} blobs would be orphans (> ${BLOB_HOUSEKEEPING.maxOrphanRatio * 100}%); implausible, check DATABASE_URL vs the Blob store`,
      };
    }
    if (plan.referenced / plan.scanned < BLOB_HOUSEKEEPING.minReferencedRatio) {
      return {
        ok: false,
        reason: `only ${plan.referenced}/${plan.scanned} blobs are referenced (< ${BLOB_HOUSEKEEPING.minReferencedRatio * 100}%); check DATABASE_URL vs the Blob store`,
      };
    }
  }
  return { ok: true };
}

export interface BlobEntry {
  url: string;
  pathname: string;
  uploadedAt: Date;
}

export interface BlobReferences {
  urls: ReadonlySet<string>;
  pathnames: ReadonlySet<string>;
}

export function isReferenced(blob: Pick<BlobEntry, "url" | "pathname">, refs: BlobReferences) {
  return refs.urls.has(blob.url) || refs.pathnames.has(blob.pathname);
}

export interface SweepPlan {
  scanned: number;
  referenced: number;
  tooYoung: number;
  /** Eligible orphans, oldest first, capped. */
  toDelete: BlobEntry[];
  /** Eligible orphans left over because of the cap. */
  skippedByCap: number;
}

/**
 * Orphan = not referenced by any URL or pathname AND older than `minAgeHours`
 * (strictly). A blob with an unparseable timestamp is treated as young, so it
 * is kept.
 */
export function planSweep(input: {
  blobs: readonly BlobEntry[];
  refs: BlobReferences;
  now: Date;
  minAgeHours: number;
  maxDeletes: number;
}): SweepPlan {
  const { blobs, refs, now, minAgeHours, maxDeletes } = input;
  const cutoff = now.getTime() - minAgeHours * 3_600_000;
  let referenced = 0;
  let tooYoung = 0;
  const eligible: BlobEntry[] = [];

  for (const blob of blobs) {
    if (isReferenced(blob, refs)) {
      referenced++;
      continue;
    }
    const t = blob.uploadedAt.getTime();
    if (!Number.isFinite(t) || t >= cutoff) {
      tooYoung++;
      continue;
    }
    eligible.push(blob);
  }

  eligible.sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime());
  const cap = Math.max(0, Math.floor(maxDeletes));
  return {
    scanned: blobs.length,
    referenced,
    tooYoung,
    toDelete: eligible.slice(0, cap),
    skippedByCap: Math.max(0, eligible.length - cap),
  };
}

export type QuotaDecision = { ok: true } | { ok: false; reason: "tooManyUnreferenced" | "tooMany" };

/** Refuses a new background upload when the user's own prefix is already crowded. */
export function decideBackgroundQuota(
  userBlobs: readonly Pick<BlobEntry, "url" | "pathname">[],
  refs: BlobReferences,
  limits: { maxUnreferenced: number; maxTotal: number } = {
    maxUnreferenced: BLOB_HOUSEKEEPING.maxUnreferencedBackgrounds,
    maxTotal: BLOB_HOUSEKEEPING.maxTotalBackgrounds,
  },
): QuotaDecision {
  if (userBlobs.length >= limits.maxTotal) return { ok: false, reason: "tooMany" };
  const unreferenced = userBlobs.filter((b) => !isReferenced(b, refs)).length;
  if (unreferenced >= limits.maxUnreferenced) return { ok: false, reason: "tooManyUnreferenced" };
  return { ok: true };
}
