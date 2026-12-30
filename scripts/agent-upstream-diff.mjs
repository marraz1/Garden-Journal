// AW-42 (#84): what changed upstream since the vendored pin? Read-only: asks the public GitHub
// compare API (through `gh api` when available, else a plain fetch) and prints a summary.
// It never writes to agent/vendor or public/agent/runtime; updating the copy is the owner's job.
//
//   npm run agent:upstream-diff
//
// Needs the network. Offline it exits 2 with a message and changes nothing.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const UPSTREAM = "cognizant-ai-labs/agentic-web";
export const PIN = "c1083748806d7c1d84fea06e85142630c39f73cb";

// Paths we vendor (agent/vendor/agentic-web/UPSTREAM.md) plus the top-level README.
const AREAS = [
  { name: "conformance/", test: (f) => f.startsWith("conformance/") },
  {
    name: "README",
    test: (f) => /^README(\.[a-z]+)?\.md$/i.test(f) || /^conformance\/README\.md$/i.test(f),
  },
  {
    name: "skills/agentify-website/runtime/ (also public/agent/runtime)",
    test: (f) => f.startsWith("skills/agentify-website/runtime/"),
  },
  {
    name: "skills/agentify-website/ (other)",
    test: (f) =>
      f.startsWith("skills/agentify-website/") && !f.startsWith("skills/agentify-website/runtime/"),
  },
];

/** Reduce a GitHub compare response to what the owner needs to decide on an update. */
export function summarizeCompare(data) {
  const files = (data.files ?? []).map((f) => f.filename);
  const areas = AREAS.map((a) => ({ name: a.name, files: files.filter(a.test) }));
  return {
    status: data.status,
    aheadBy: data.ahead_by ?? 0,
    commits: (data.commits ?? []).map((c) => ({
      sha: c.sha.slice(0, 7),
      date: (c.commit?.committer?.date ?? "").slice(0, 10),
      title: (c.commit?.message ?? "").split("\n")[0],
    })),
    areas,
    vendoredTouched: areas.some((a) => a.files.length > 0),
    fileCount: files.length,
    truncated: files.length >= 300, // the compare API lists at most 300 files
  };
}

export function formatSummary(s) {
  const out = [
    `Upstream ${UPSTREAM} vs pin ${PIN.slice(0, 7)}: ${s.status}, ${s.aheadBy} commit(s) ahead.`,
  ];
  for (const c of s.commits.slice(-20)) out.push(`  ${c.sha} ${c.date} ${c.title}`);
  if (s.commits.length > 20) out.push(`  (showing the newest 20 of ${s.commits.length})`);
  out.push(`Files changed: ${s.fileCount}${s.truncated ? " (list truncated by GitHub)" : ""}.`);
  for (const a of s.areas)
    out.push(
      `  ${a.files.length ? "CHANGED" : "same   "} ${a.name}${a.files.length ? ": " + a.files.slice(0, 8).join(", ") : ""}`,
    );
  out.push(
    s.vendoredTouched
      ? "Vendored areas changed upstream: read the diff and ask the owner whether to update the copy."
      : s.aheadBy === 0
        ? "Upstream is at the pin: nothing to do."
        : "Upstream moved, but not in the vendored areas.",
  );
  return out.join("\n");
}

async function fetchCompare() {
  const route = `repos/${UPSTREAM}/compare/${PIN}...HEAD`;
  try {
    return JSON.parse(
      execFileSync("gh", ["api", route], {
        encoding: "utf8",
        timeout: 30000,
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 32 * 1024 * 1024,
      }),
    );
  } catch {
    const res = await fetch(`https://api.github.com/${route}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "garden-journal-upstream-diff",
      },
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(formatSummary(summarizeCompare(await fetchCompare())));
  } catch (e) {
    console.error(
      `agent:upstream-diff: could not reach GitHub (${e.message}). Offline this cannot say anything; nothing was changed.`,
    );
    process.exitCode = 2;
  }
}
