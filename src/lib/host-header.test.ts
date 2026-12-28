import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Host-header poisoning guard: nothing under src/ may read the request Host or
// X-Forwarded-Host headers. Absolute links come from resolveAppUrl() only.
const SRC = path.resolve(import.meta.dirname, "..");

// Files that may mention these headers, with the reason. Keep this empty
// unless a use is provably not building a URL.
const ALLOWLIST: Record<string, string> = {};

const FORWARDED = /["'`]x-forwarded-host["'`]/i;
const HOST_ON_HEADER_LINE = /header/i;
const HOST_NAME = /["'`]host["'`]/i;

function readsHostHeader(source: string): boolean {
  return (
    FORWARDED.test(source) ||
    source.split("\n").some((line) => HOST_ON_HEADER_LINE.test(line) && HOST_NAME.test(line))
  );
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("no URL is built from the host headers", () => {
  const offenders = files(SRC)
    .map((f) => path.relative(SRC, f).replaceAll("\\", "/"))
    .filter((rel) => !(rel in ALLOWLIST))
    .filter((rel) => readsHostHeader(readFileSync(path.join(SRC, rel), "utf8")));

  it("finds no reader of host / x-forwarded-host", () => {
    expect(offenders).toEqual([]);
  });

  it("the detector recognises the patterns it guards against", () => {
    expect(readsHostHeader(`headerList.get("x-forwarded-host")`)).toBe(true);
    expect(readsHostHeader(`const h = headers.get('host')`)).toBe(true);
    expect(readsHostHeader(`req.headers["host"]`)).toBe(true);
    expect(readsHostHeader(`const url = resolveAppUrl()`)).toBe(false);
  });
});
