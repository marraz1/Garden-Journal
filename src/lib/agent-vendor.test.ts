import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

type Entry = { sha256: string; gitBlob: string };

function hashTree(rel: string): Record<string, Entry> {
  const base = path.join(root, rel);
  const out: Record<string, Entry> = {};
  for (const file of walk(base).sort()) {
    if (path.basename(file) === "UPSTREAM.md") continue; // our provenance note, not upstream bytes
    const key = path.relative(base, file).split(path.sep).join("/");
    const bytes = readFileSync(file);
    out[key] = {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      // Git blob id, computed from the bytes: equals the upstream blob id only if the file is unchanged (LF, no edits).
      gitBlob: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
    };
  }
  return out;
}

const manifest = JSON.parse(read("agent/vendor/MANIFEST.json").toString("utf8")) as {
  upstream: { repo: string; commit: string };
  runtime: Record<string, Entry>;
  vendor: Record<string, Entry>;
};

describe("vendored agent runtime provenance", () => {
  const notes = ["public/agent/runtime/UPSTREAM.md", "agent/vendor/agentic-web/UPSTREAM.md"].map(
    (f) => [f, read(f).toString("utf8")] as const,
  );

  it.each(notes)("%s records repo, 40-char SHA and licence", (_f, text) => {
    expect(text).toContain(manifest.upstream.repo);
    expect(manifest.upstream.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(text).toContain(manifest.upstream.commit);
    expect(text).toMatch(/Apache License 2\.0/);
  });

  it("ships the upstream licence text with the runtime", () => {
    expect(read("public/agent/runtime/LICENSE.txt").toString("utf8")).toContain("Apache License");
  });
});

describe("vendored files are unchanged", () => {
  it("public/agent/runtime matches the recorded hashes", () => {
    expect(hashTree("public/agent/runtime")).toEqual(manifest.runtime);
  });

  it("agent/vendor/agentic-web matches the recorded hashes", () => {
    expect(hashTree("agent/vendor/agentic-web")).toEqual(manifest.vendor);
  });

  it("the served runtime equals the runtime copy the skill scripts import", () => {
    const prefix = "skills/agentify-website/runtime/";
    const copy = Object.fromEntries(
      Object.entries(manifest.vendor)
        .filter(([f]) => f.startsWith(prefix))
        .map(([f, e]) => [f.slice(prefix.length), e]),
    );
    expect(copy).toEqual(manifest.runtime);
  });
});
