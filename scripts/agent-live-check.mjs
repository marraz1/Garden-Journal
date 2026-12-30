// AW-42 (#84): one command for the final-week re-check of the live /agent/ site.
//
//   npm run agent:live-check                    dry run, changes nothing
//   npm run agent:live-check -- --record        also appends a dated entry to agent/LIVE-CHECKS.md
//   npm run agent:live-check -- <url> [--record]
//
// Runs the vendored check_site.mjs with --scripted-only, ALWAYS: no real key, no model call. If any
// CONFORMANCE_* variable is set the script refuses to start (it never passes one to the checker).
// Exit codes: 0 PASS, 1 the checker reported FAIL or could not finish, 2 refused or bad usage,
// 3 PASS-or-not, but production is not on the latest main (the result would describe old code).
import { spawnSync, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_URL = "https://garden-journal-delta.vercel.app/agent/";
export const REPO = "marraz1/Garden-Journal";
export const CHECKER = path.join(root, "agent/vendor/agentic-web/conformance/check_site.mjs");
export const LOG_FILE = path.join(root, "agent/LIVE-CHECKS.md");
// check_site.mjs leaves its Chrome screenshots/profile here (PAGE_FOLDER in the vendored file).
export const PROFILE_DIR = path.join(os.tmpdir(), "stage1-page-check");

const STATUS_LINE = /^(PASS|FAIL|WARN|INFO|ERROR|REVIEW|SKIP)\s+([A-Z]\d+) (\S+):/;

/** Names of CONFORMANCE_* variables that are set (non-empty). Their values are never read out. */
export function keyVariablesSet(env) {
  return Object.keys(env)
    .filter(
      (name) => name.startsWith("CONFORMANCE_") && env[name] !== undefined && env[name] !== "",
    )
    .sort();
}

/** Parse the checker's text report: overall result plus every check line with its first detail line. */
export function parseReport(text) {
  const lines = String(text).split(/\r?\n/);
  const checks = [];
  let result = null;
  for (let i = 0; i < lines.length; i++) {
    const m = STATUS_LINE.exec(lines[i]);
    if (m) {
      const detail = (lines[i + 1] ?? "").trim();
      checks.push({
        status: m[1],
        code: m[2],
        id: m[3],
        detail: /^(PASS|FAIL|WARN|INFO|ERROR|REVIEW|SKIP)\s/.test(detail) ? "" : detail,
      });
    }
    const r = /^Result:\s*([A-Z]+)/.exec(lines[i]);
    if (r) result = r[1];
  }
  return {
    result,
    checks,
    nonPass: checks.filter((c) => c.status !== "PASS"),
    fails: checks.filter((c) => c.status === "FAIL" || c.status === "ERROR"),
  };
}

/** Exit code from the parsed report and the checker's own exit status. */
export function exitCodeFor(report, childStatus) {
  if (report.result !== "PASS" || childStatus !== 0 || report.fails.length > 0) return 1;
  return 0;
}

/** Pinned-timezone date and time (Europe/Vilnius, as the app does) for the log. */
export function vilniusStamp(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Vilnius",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

export const LOG_HEADER = `# Live conformance checks

Appended by \`npm run agent:live-check -- --record\` (AW-42, #84). One entry per run against the production
\`/agent/\` URL, \`--scripted-only\` (no key, no model call). Times are Europe/Vilnius.

`;

/** One Markdown entry. \`deploy\` is {state, deployed, main} or null when it could not be checked. */
export function formatRecord({ now, url, report, exitCode, deploy, checker }) {
  const { date, time } = vilniusStamp(now);
  const short = (s) => (s ? s.slice(0, 7) : "unknown");
  const lines = [`## ${date} ${time}  ${report.result ?? "NO RESULT"} (exit ${exitCode})`, ""];
  lines.push(`- URL: ${url}`);
  if (!deploy) lines.push("- Deployed commit: not checked");
  else
    lines.push(
      `- Deployed commit: ${short(deploy.deployed)} (main ${short(deploy.main)}, ${
        deploy.deployed === deploy.main ? "up to date" : "STALE"
      }; deployment ${deploy.state ?? "unknown"})`,
    );
  if (checker) lines.push(`- Checker: ${checker}`);
  lines.push(
    `- Checks: ${report.checks.length} (${report.checks.filter((c) => c.status === "PASS").length} PASS)`,
  );
  if (report.nonPass.length === 0) lines.push("- Non-PASS: none");
  else {
    lines.push("- Non-PASS:");
    for (const c of report.nonPass)
      lines.push(`  - ${c.status} ${c.code} ${c.id}${c.detail ? `: ${c.detail}` : ""}`);
  }
  lines.push("");
  return lines.join("\n");
}

function gh(args) {
  return execFileSync("gh", ["api", ...args], {
    encoding: "utf8",
    timeout: 30000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Compare the latest Production deployment commit with main. Needs only the local `gh` login. */
export function checkDeployedCommit() {
  try {
    const dep = JSON.parse(gh([`repos/${REPO}/deployments?environment=Production&per_page=1`]))[0];
    if (!dep) return { skipped: "GitHub lists no Production deployment" };
    const state = JSON.parse(gh([`repos/${REPO}/deployments/${dep.id}/statuses?per_page=1`]))[0]
      ?.state;
    const main = gh([`repos/${REPO}/commits/main`, "--jq", ".sha"]);
    return { deployed: dep.sha, main, state };
  } catch (e) {
    return { skipped: `could not ask GitHub (${String(e.message).split("\n")[0]})` };
  }
}

export function parseArgs(argv) {
  const out = { url: DEFAULT_URL, record: false, help: false, error: null };
  for (const a of argv) {
    if (a === "--record") out.record = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--scripted-only")
      continue; // always on
    else if (a.startsWith("-")) out.error = `unknown option ${a}`;
    else if (out.url !== DEFAULT_URL) out.error = "only one URL may be given";
    else out.url = a;
  }
  if (!out.error && !/^https:\/\//.test(out.url))
    out.error = "the URL must start with https:// (this checks the live site)";
  return out;
}

async function main(argv, env) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log("usage: npm run agent:live-check -- [url] [--record]\nDefault URL: " + DEFAULT_URL);
    return 0;
  }
  if (opts.error) {
    console.error(`agent:live-check: ${opts.error}`);
    return 2;
  }
  const keys = keyVariablesSet(env);
  if (keys.length > 0) {
    console.error(
      `agent:live-check refuses to run: ${keys.join(", ")} is set. This script is scripted-only and never uses a key. ` +
        "Unset it in this shell (PowerShell: Remove-Item Env:NAME) and run again.",
    );
    return 2;
  }

  const deploy = checkDeployedCommit();
  let deployInfo = null;
  if (deploy.skipped) console.log(`Deployed commit: not checked, ${deploy.skipped}.`);
  else {
    deployInfo = deploy;
    const same = deploy.deployed === deploy.main;
    console.log(
      `Deployed commit: ${deploy.deployed.slice(0, 7)}, main: ${deploy.main.slice(0, 7)} -> ${same ? "up to date" : "STALE"} ` +
        `(deployment ${deploy.state ?? "unknown"}).`,
    );
    if (deploy.state && deploy.state !== "success")
      console.log("  The latest deployment has not finished; wait for it and run again.");
  }

  const before = new Set(existsSync(PROFILE_DIR) ? readdirSync(PROFILE_DIR) : []);
  console.log(
    `Running the vendored checker on ${opts.url} (--scripted-only, no key, no model call)...`,
  );
  const child = spawnSync(process.execPath, [CHECKER, opts.url, "--scripted-only"], {
    encoding: "utf8",
    env,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 8 * 60 * 1000,
  });
  const text = `${child.stdout ?? ""}\n${child.stderr ?? ""}`;
  const report = parseReport(text);

  // Remove only what this run created: files not present before, then the folder if it is empty.
  if (existsSync(PROFILE_DIR)) {
    for (const name of readdirSync(PROFILE_DIR)) {
      if (!before.has(name)) rmSync(path.join(PROFILE_DIR, name), { recursive: true, force: true });
    }
    try {
      rmdirSync(PROFILE_DIR);
    } catch {
      console.log(`Left older files in ${PROFILE_DIR} (not from this run).`);
    }
  }

  console.log(
    `\nResult: ${report.result ?? "none (the checker printed no result line)"}; ${report.checks.length} checks, exit ${child.status}.`,
  );
  for (const c of report.nonPass)
    console.log(`  ${c.status} ${c.code} ${c.id}${c.detail ? ` - ${c.detail.slice(0, 160)}` : ""}`);
  if (report.result !== "PASS" && report.fails.length === 0)
    console.log("\nChecker output tail:\n" + text.trim().split("\n").slice(-15).join("\n"));
  const p4 = report.checks.find((c) => c.code === "P4");
  if (vilniusStamp(new Date()).date >= "2027-01-01" && p4 && p4.status !== "PASS")
    console.log("  WARNING: P4 should PASS from 2027-01-01 (AW-24). Triage it.");

  let code = exitCodeFor(report, child.status);
  if (code === 0 && deployInfo && deployInfo.deployed !== deployInfo.main) {
    console.log(
      "\nPASS, but production is not on the latest main, so this result is not about the code you expect.",
    );
    code = 3;
  }

  if (opts.record) {
    const entry = formatRecord({
      now: new Date(),
      url: opts.url,
      report,
      exitCode: code,
      deploy: deployInfo,
      checker: "agentic-web c108374",
    });
    if (!existsSync(LOG_FILE)) writeFileSync(LOG_FILE, LOG_HEADER);
    appendFileSync(LOG_FILE, entry + "\n");
    console.log(`Recorded in agent/LIVE-CHECKS.md.`);
  } else console.log("Dry run: nothing written (add --record to log this run).");
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
