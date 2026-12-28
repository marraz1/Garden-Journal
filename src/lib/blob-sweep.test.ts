import { describe, expect, it } from "vitest";
import {
  BLOB_HOUSEKEEPING,
  applyCommand,
  checkApplyGuards,
  decideBackgroundQuota,
  hostOf,
  parseSweepArgs,
  planSweep,
  type BlobEntry,
} from "./blob-sweep";

const now = new Date("2026-06-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const blob = (name: string, h: number): BlobEntry => ({
  url: `https://x.public.blob.vercel-storage.com/${name}`,
  pathname: name,
  uploadedAt: hoursAgo(h),
});
const refs = (urls: string[] = [], pathnames: string[] = []) => ({
  urls: new Set(urls),
  pathnames: new Set(pathnames),
});
const base = { now, minAgeHours: 24, maxDeletes: 100 };

describe("planSweep", () => {
  it("never selects a referenced blob, by pathname or by url", () => {
    const a = blob("backgrounds/u/a.jpg", 100);
    const b = blob("backgrounds/u/b.jpg", 100);
    const c = blob("backgrounds/u/c.jpg", 100);
    const plan = planSweep({
      ...base,
      blobs: [a, b, c],
      refs: refs([b.url], [a.pathname]),
    });
    expect(plan.toDelete.map((x) => x.pathname)).toEqual([c.pathname]);
    expect(plan.referenced).toBe(2);
  });

  it("keeps blobs younger than or exactly at the threshold", () => {
    const plan = planSweep({
      ...base,
      blobs: [blob("backgrounds/u/new.jpg", 1), blob("backgrounds/u/edge.jpg", 24)],
      refs: refs(),
    });
    expect(plan.toDelete).toHaveLength(0);
    expect(plan.tooYoung).toBe(2);
  });

  it("keeps a blob with an invalid timestamp", () => {
    const bad = { ...blob("backgrounds/u/x.jpg", 100), uploadedAt: new Date("nope") };
    expect(planSweep({ ...base, blobs: [bad], refs: refs() }).toDelete).toHaveLength(0);
  });

  it("deletes old orphans oldest first and honours the cap", () => {
    const plan = planSweep({
      ...base,
      maxDeletes: 2,
      blobs: [
        blob("gardens/g/1.jpg", 30),
        blob("gardens/g/2.jpg", 90),
        blob("gardens/g/3.jpg", 60),
      ],
      refs: refs(),
    });
    expect(plan.toDelete.map((x) => x.pathname)).toEqual(["gardens/g/2.jpg", "gardens/g/3.jpg"]);
    expect(plan.skippedByCap).toBe(1);
  });

  it("a cap of zero deletes nothing", () => {
    const plan = planSweep({ ...base, maxDeletes: 0, blobs: [blob("a/1.jpg", 99)], refs: refs() });
    expect(plan.toDelete).toHaveLength(0);
    expect(plan.skippedByCap).toBe(1);
  });
});

describe("decideBackgroundQuota", () => {
  const limits = { maxUnreferenced: 3, maxTotal: 5 };
  const files = (n: number) =>
    Array.from({ length: n }, (_, i) => blob(`backgrounds/u/${i}.jpg`, 1));

  it("allows a user under both limits", () => {
    expect(decideBackgroundQuota(files(2), refs(), limits)).toEqual({ ok: true });
  });

  it("refuses at the unreferenced limit but ignores referenced files", () => {
    const fs = files(4);
    expect(decideBackgroundQuota(fs.slice(0, 3), refs(), limits)).toEqual({
      ok: false,
      reason: "tooManyUnreferenced",
    });
    const used = refs([], [fs[0].pathname, fs[1].pathname]);
    expect(decideBackgroundQuota(fs, used, limits)).toEqual({ ok: true });
  });

  it("refuses at the overall cap even when all are referenced", () => {
    const fs = files(5);
    const used = refs(
      [],
      fs.map((f) => f.pathname),
    );
    expect(decideBackgroundQuota(fs, used, limits)).toEqual({ ok: false, reason: "tooMany" });
  });
});

describe("BLOB_HOUSEKEEPING defaults", () => {
  it("pins the documented values", () => {
    expect(BLOB_HOUSEKEEPING.minAgeHours).toBe(24);
    expect(BLOB_HOUSEKEEPING.maxDeletesPerRun).toBe(100);
    expect(BLOB_HOUSEKEEPING.maxUnreferencedBackgrounds).toBe(20);
    expect(BLOB_HOUSEKEEPING.maxTotalBackgrounds).toBe(100);
    expect(BLOB_HOUSEKEEPING.minAgeFloorHours).toBe(1);
    expect(BLOB_HOUSEKEEPING.maxOrphanRatio).toBe(0.5);
    expect(BLOB_HOUSEKEEPING.minReferencedRatio).toBe(0.1);
  });
  it("the script defaults to a dry run with those values", () => {
    expect(parseSweepArgs([])).toEqual({
      apply: false,
      minAgeHours: 24,
      maxDelete: 100,
      prefixes: ["backgrounds/", "gardens/"],
      confirmHost: null,
      confirmStore: null,
      allowYoung: false,
      forceRatio: false,
    });
  });
});

describe("parseSweepArgs", () => {
  it("floors --min-age-hours at 1 unless --allow-young", () => {
    expect(() => parseSweepArgs(["--min-age-hours", "0"])).toThrow("--allow-young");
    expect(() => parseSweepArgs(["--min-age-hours", "0.5"])).toThrow("--allow-young");
    expect(parseSweepArgs(["--min-age-hours", "1"]).minAgeHours).toBe(1);
    expect(parseSweepArgs(["--min-age-hours", "0", "--allow-young"]).minAgeHours).toBe(0);
  });
  it("restricts --prefix to the allowed set", () => {
    expect(parseSweepArgs(["--prefix", "gardens/"]).prefixes).toEqual(["gardens/"]);
    expect(() => parseSweepArgs(["--prefix", "avatars/"])).toThrow("--prefix");
    expect(() => parseSweepArgs(["--prefix", ""])).toThrow("--prefix");
    expect(() => parseSweepArgs(["--prefix", "backgrounds/../"])).toThrow("--prefix");
  });
  it("rejects bad numbers and unknown flags", () => {
    expect(() => parseSweepArgs(["--max-delete", "x"])).toThrow();
    expect(() => parseSweepArgs(["--max-delete"])).toThrow();
    expect(() => parseSweepArgs(["--nope"])).toThrow("Unknown");
  });
  it("reads --apply, --confirm-host, --confirm-store and --force-ratio", () => {
    expect(
      parseSweepArgs([
        "--apply",
        "--confirm-host",
        "db.example",
        "--confirm-store",
        "store.example",
        "--force-ratio",
      ]),
    ).toMatchObject({
      apply: true,
      confirmHost: "db.example",
      confirmStore: "store.example",
      forceRatio: true,
    });
  });
  it("rejects --confirm-store without a value", () => {
    expect(() => parseSweepArgs(["--confirm-store"])).toThrow("--confirm-store");
  });
});

describe("hostOf", () => {
  it("returns the host only, never credentials or database name", () => {
    const h = hostOf("postgresql://user:secret@ep-a.neon.tech/mydb?sslmode=require");
    expect(h).toBe("ep-a.neon.tech");
    expect(h).not.toContain("secret");
    expect(hostOf("not a url")).toBeNull();
  });
});

describe("checkApplyGuards", () => {
  const plan = (scanned: number, referenced: number, orphans: number) => ({
    scanned,
    referenced,
    toDelete: Array.from({ length: orphans }, (_, i) => blob(`a/${i}.jpg`, 99)),
    skippedByCap: 0,
  });
  const ok = {
    dbHost: "h",
    confirmHost: "h",
    storeHost: "s",
    confirmStore: "s",
    forceRatio: false,
  };

  it("passes a plausible plan with the matching host", () => {
    expect(checkApplyGuards({ ...ok, plan: plan(100, 80, 10) })).toEqual({ ok: true });
  });
  it("requires --confirm-host to match the database host", () => {
    expect(checkApplyGuards({ ...ok, confirmHost: null, plan: plan(100, 80, 10) }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, confirmHost: "other", plan: plan(100, 80, 10) }).ok).toBe(
      false,
    );
    expect(checkApplyGuards({ ...ok, dbHost: null, plan: plan(100, 80, 10) }).ok).toBe(false);
  });
  it("refuses when the database host cannot be determined, even if confirmHost is also null", () => {
    // null === null must not count as a match.
    const r = checkApplyGuards({ ...ok, dbHost: null, confirmHost: null, plan: plan(100, 80, 10) });
    expect(r).toEqual({ ok: false, reason: "cannot determine the database host" });
  });
  it("requires --confirm-store to match the Blob store host", () => {
    const p = plan(100, 80, 10);
    expect(checkApplyGuards({ ...ok, confirmStore: null, plan: p }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, confirmStore: "other", plan: p }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, confirmStore: "S", plan: p }).ok).toBe(false);
  });
  it("refuses when the Blob store host cannot be determined, even if confirmStore is also null", () => {
    const r = checkApplyGuards({
      ...ok,
      storeHost: null,
      confirmStore: null,
      plan: plan(100, 80, 10),
    });
    expect(r).toEqual({ ok: false, reason: "cannot determine the Blob store host" });
  });
  it("--force-ratio does not waive the store confirmation", () => {
    expect(
      checkApplyGuards({ ...ok, forceRatio: true, confirmStore: null, plan: plan(100, 80, 10) }).ok,
    ).toBe(false);
  });
  it("refuses when nothing is referenced", () => {
    expect(checkApplyGuards({ ...ok, plan: plan(10, 0, 5) }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, forceRatio: true, plan: plan(10, 0, 5) }).ok).toBe(false);
  });
  it("refuses when more than half would be orphans, allows exactly half", () => {
    expect(checkApplyGuards({ ...ok, plan: plan(100, 40, 51) }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, plan: plan(100, 40, 50) }).ok).toBe(true);
  });
  it("counts orphans skipped by the cap", () => {
    const p = { ...plan(100, 40, 10), skippedByCap: 45 };
    expect(checkApplyGuards({ ...ok, plan: p }).ok).toBe(false);
  });
  it("refuses a too-small referenced share, allows exactly the minimum", () => {
    expect(checkApplyGuards({ ...ok, plan: plan(100, 9, 5) }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, plan: plan(100, 10, 5) }).ok).toBe(true);
  });
  it("--force-ratio skips only the ratio checks", () => {
    const bad = plan(100, 9, 80);
    expect(checkApplyGuards({ ...ok, plan: bad }).ok).toBe(false);
    expect(checkApplyGuards({ ...ok, forceRatio: true, plan: bad }).ok).toBe(true);
    expect(checkApplyGuards({ ...ok, forceRatio: true, confirmHost: "x", plan: bad }).ok).toBe(
      false,
    );
  });
});

describe("applyCommand", () => {
  it("prints the exact command with both hosts", () => {
    expect(applyCommand("db.example", "store.example")).toBe(
      "npm run blobs:sweep -- --apply --confirm-host db.example --confirm-store store.example",
    );
  });
  it("is null when either host is unknown", () => {
    expect(applyCommand(null, "s")).toBeNull();
    expect(applyCommand("d", null)).toBeNull();
  });
});
