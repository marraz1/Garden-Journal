// Migration safety check (#275).
// Production deploys run `db:migrate` before `next build` (vercel.json), so a
// migration that removes or rewrites data can strand the still-live code if the
// build then fails. This flags destructive statements in drizzle/*.sql unless the
// file carries an explicit, reasoned opt-out marker:
//
//   -- migration-safety: allow-destructive <why this is safe / already expanded>
//
// Offline; reads files only. Exit 1 on any finding.
//
//   node scripts/check-migrations.mjs [dir]
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const MARKER = "migration-safety: allow-destructive";

/** Each rule is matched against SQL with comments and string literals removed. */
const RULES = [
  { id: "DROP COLUMN", re: /\bDROP\s+COLUMN\b/i },
  { id: "DROP TABLE", re: /\bDROP\s+TABLE\b/i },
  { id: "DROP SCHEMA", re: /\bDROP\s+SCHEMA\b/i },
  { id: "DROP TYPE", re: /\bDROP\s+TYPE\b/i },
  { id: "TRUNCATE", re: /\bTRUNCATE\b/i },
  { id: "RENAME", re: /\bRENAME\s+(?:COLUMN|TO|CONSTRAINT)\b/i },
  { id: "ALTER COLUMN TYPE", re: /\bALTER\s+COLUMN\b[^;]*?\b(?:SET\s+DATA\s+)?TYPE\b/i },
];

/** Removes `-- ...`, block comments and '...' literals so they cannot cause false hits. */
function stripNoise(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, " ");
}

/**
 * @param {string} sql
 * @returns {{ findings: string[], allowed: boolean, markerError: string | null }}
 *   findings: rule ids hit. allowed: a valid marker (with a reason) is present.
 *   markerError: the marker is present but has no reason.
 */
export function analyzeMigration(sql) {
  const clean = stripNoise(sql);
  const findings = RULES.filter((r) => r.re.test(clean)).map((r) => r.id);
  // Per statement: a DELETE with no WHERE wipes the table.
  if (clean.split(";").some((s) => /\bDELETE\s+FROM\b/i.test(s) && !/\bWHERE\b/i.test(s))) {
    findings.push("DELETE without WHERE");
  }
  let allowed = false;
  let markerError = null;
  const m = sql.match(/^[ \t]*--[ \t]*migration-safety:[ \t]*allow-destructive\b[ \t]*(.*)$/im);
  if (m) {
    if (m[1].replace(/^[:\-–—\s]+/, "").trim().length >= 10) allowed = true;
    else markerError = "marker needs a reason of at least 10 characters";
  }
  return { findings, allowed, markerError };
}

/** @returns {string[]} human-readable problems; empty when everything passes. */
export function checkDirectory(dir) {
  const problems = [];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const { findings, allowed, markerError } = analyzeMigration(
      readFileSync(path.join(dir, file), "utf8"),
    );
    if (markerError) problems.push(`${file}: ${markerError}`);
    if (findings.length > 0 && !allowed) {
      problems.push(
        `${file}: destructive statement(${findings.join(", ")}) without a "-- ${MARKER} <reason>" comment`,
      );
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] ?? path.join(root, "drizzle"));
  const problems = checkDirectory(dir);
  if (problems.length > 0) {
    console.error("Migration safety check failed (see README, 'Migration safety'):");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log("Migration safety check passed.");
}
