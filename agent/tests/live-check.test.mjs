// AW-42 (#84): the pure parts of the final-week tooling. Offline: no network, no checker run, no key.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exitCodeFor,
  formatRecord,
  keyVariablesSet,
  parseArgs,
  parseReport,
  vilniusStamp,
  DEFAULT_URL,
} from "../../scripts/agent-live-check.mjs";
import { formatSummary, summarizeCompare } from "../../scripts/agent-upstream-diff.mjs";

const PASS_TEXT = [
  "PASS    S1 site.url: The URL leads to a manifest",
  "          Found it.",
  "INFO    P2 page.model: A real model accepts the request",
  "          The check skipped the real model request (--scripted-only).",
  "INFO    P4 page.asks: The page asks first",
  "          returned an error, and nothing was sent.",
  "",
  "Result: PASS. The files and the page meet the Stage 1 criteria.",
].join("\n");
const FAIL_TEXT =
  "PASS    S1 site.url: x\n          ok\nFAIL    N2 network.cors: CORS\n          no header\n\nResult: FAIL. Something.";

test("parseReport reads result, checks and non-PASS lines with their detail", () => {
  const r = parseReport(PASS_TEXT);
  assert.equal(r.result, "PASS");
  assert.equal(r.checks.length, 3);
  assert.deepEqual(
    r.nonPass.map((c) => c.code),
    ["P2", "P4"],
  );
  assert.match(r.nonPass[1].detail, /nothing was sent/);
  assert.equal(r.fails.length, 0);
});

test("parseReport and exitCodeFor treat FAIL, missing result and child errors as failure", () => {
  const f = parseReport(FAIL_TEXT);
  assert.deepEqual(
    f.fails.map((c) => c.code),
    ["N2"],
  );
  assert.equal(exitCodeFor(f, 1), 1);
  assert.equal(exitCodeFor(parseReport("crashed"), 0), 1);
  assert.equal(exitCodeFor(parseReport(PASS_TEXT), 1), 1);
  assert.equal(exitCodeFor(parseReport(PASS_TEXT), 0), 0);
});

test("keyVariablesSet flags every set CONFORMANCE_* variable and never returns values", () => {
  assert.deepEqual(keyVariablesSet({ PATH: "x", CONFORMANCE_OTARI_API_KEY: "secret-value" }), [
    "CONFORMANCE_OTARI_API_KEY",
  ]);
  assert.deepEqual(keyVariablesSet({ CONFORMANCE_OPENAI_API_KEY: "", PATH: "x" }), []);
  assert.deepEqual(keyVariablesSet({}), []);
});

test("parseArgs: default URL, --record, https only, unknown options rejected", () => {
  assert.deepEqual(parseArgs([]), { url: DEFAULT_URL, record: false, help: false, error: null });
  assert.equal(parseArgs(["--record"]).record, true);
  assert.equal(parseArgs(["https://example.test/agent/"]).url, "https://example.test/agent/");
  assert.ok(parseArgs(["http://example.test/agent/"]).error);
  assert.ok(parseArgs(["--local-site"]).error);
  assert.equal(parseArgs(["--scripted-only"]).error, null);
});

test("vilniusStamp uses Europe/Vilnius, not UTC", () => {
  assert.deepEqual(vilniusStamp(new Date("2027-01-05T22:30:00Z")), {
    date: "2027-01-06",
    time: "00:30",
  });
});

test("formatRecord writes a dated entry with deploy state and non-PASS checks", () => {
  const entry = formatRecord({
    now: new Date("2027-01-05T10:00:00Z"),
    url: DEFAULT_URL,
    report: parseReport(PASS_TEXT),
    exitCode: 0,
    deploy: {
      deployed: "955bb7e5543276d76aed0ee4ed0468e80d6dddf1",
      main: "955bb7e5543276d76aed0ee4ed0468e80d6dddf1",
      state: "success",
    },
    checker: "agentic-web c108374",
  });
  assert.match(entry, /^## 2027-01-05 12:00  PASS \(exit 0\)/);
  assert.match(entry, /955bb7e .*up to date/);
  assert.match(entry, /- INFO P2 page\.model/);
  const stale = formatRecord({
    now: new Date(),
    url: DEFAULT_URL,
    report: parseReport(FAIL_TEXT),
    exitCode: 1,
    deploy: { deployed: "a".repeat(40), main: "b".repeat(40) },
  });
  assert.match(stale, /STALE/);
  assert.match(stale, /FAIL N2/);
  assert.match(
    formatRecord({
      now: new Date(),
      url: DEFAULT_URL,
      report: parseReport(PASS_TEXT),
      exitCode: 0,
      deploy: null,
    }),
    /not checked/,
  );
});

test("summarizeCompare flags changes under the vendored areas only", () => {
  const data = {
    status: "ahead",
    ahead_by: 2,
    commits: [
      {
        sha: "a".repeat(40),
        commit: { message: "Fix check\n\nbody", committer: { date: "2027-01-02T00:00:00Z" } },
      },
      {
        sha: "b".repeat(40),
        commit: { message: "Docs", committer: { date: "2027-01-03T00:00:00Z" } },
      },
    ],
    files: [
      { filename: "conformance/page_check.mjs" },
      { filename: "README.md" },
      { filename: "examples/x.js" },
    ],
  };
  const s = summarizeCompare(data);
  assert.equal(s.vendoredTouched, true);
  assert.deepEqual(s.areas.find((a) => a.name === "conformance/").files, [
    "conformance/page_check.mjs",
  ]);
  assert.deepEqual(s.areas.find((a) => a.name === "README").files, ["README.md"]);
  assert.match(formatSummary(s), /2 commit\(s\) ahead[\s\S]*aaaaaaa 2027-01-02 Fix check/);
  const same = summarizeCompare({ status: "identical", ahead_by: 0, commits: [], files: [] });
  assert.equal(same.vendoredTouched, false);
  assert.match(formatSummary(same), /nothing to do/);
  assert.equal(
    summarizeCompare({
      status: "ahead",
      ahead_by: 1,
      commits: [],
      files: [{ filename: "examples/y" }],
    }).vendoredTouched,
    false,
  );
});
