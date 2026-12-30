# Stage 1 conformance: how to run it and what it wants

Facts verified in AW-04 (#46) against the upstream reference example `examples/marrow_point_pizza_agentified`
at the pinned commit `c1083748806d7c1d84fea06e85142630c39f73cb`, Windows 10, Node v24.17.0, Chrome 159.0.8154.113.
Spec: `app_requirements/agentic-web-challenge-implementation.md` section 9 (kept outside git by the owner).
The conformance README is `agent/vendor/agentic-web/conformance/README.md`; this file only records what we learned.

## Commands

All commands run from the repository root. Node >= 22 is needed (local Node is v24).

```bash
npm run agent:build                       # bundle agent/src -> public/agent (our files)
npm run agent:check                       # stale output / vendored-file tamper check

# build the network files (skill script); --check changes nothing, drop it to write
node agent/vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs <site>/<net>.hocon \
  --manifest <site>/agent-manifest.json --runtime public/agent/runtime --check

# serve a site folder (printed URL is the one to check; ::1 / 127.0.0.1 / localhost all work)
node agent/vendor/agentic-web/skills/agentify-website/scripts/serve_site.mjs <site folder> --port 8080

# Stage 1 check, no model key: files + page, real model request skipped (INFO on P2), still PASS
node agent/vendor/agentic-web/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site

# same, with the owner's low-limit key (bash / Git Bash / WSL)
CONFORMANCE_OTARI_API_KEY=<key> node agent/vendor/agentic-web/conformance/check_site.mjs <url>
# PowerShell
$env:CONFORMANCE_OTARI_API_KEY = "<key>"; node agent/vendor/agentic-web/conformance/check_site.mjs <url>
# session variable only, never in a file; clear it afterwards: Remove-Item Env:CONFORMANCE_OTARI_API_KEY
```

Useful flags: `--local-site` (required for http loopback), `--files-only`, `--scripted-only` (skip the real request
even when a key is set), `--show-browser`, `--chrome <path>` (or env `CHROME`), `--json`, `--origin <origin>`.
Exit code: 0 PASS, 1 FAIL, 2 bad argument or the page check itself broke.

The check script is meant to be run as `node conformance/check_site.mjs` from the upstream root. In our tree it lives at
`agent/vendor/agentic-web/conformance/check_site.mjs`; it works unmodified from there (relative imports resolve inside the
vendored tree). It needs no npm packages.

### Key rules

- Only variables named `CONFORMANCE_<PROVIDER>_API_KEY` are read; the router in our manifest is Otari, so
  `CONFORMANCE_OTARI_API_KEY` (EU region: `CONFORMANCE_OTARI_EU_API_KEY`). Ordinary `OPENAI_API_KEY` etc. are ignored.
- The key is used for one short test request before the page check and one real request from the page (at most 4 per
  site). It goes only to the provider's model address, never into the page, and Chrome is started with a minimal
  environment. Use a key with a low spending limit. Never put it in a file, issue or chat.
- A key that is set but refused or out of credit makes the result FAIL within seconds (not a site fault); unset it to skip.
- Without a key the line `Key: CONFORMANCE_OTARI_API_KEY is not set ...` appears and the final line says the real
  request was skipped.

## Authoritative runner

Decision: Windows native works, so a local Windows run is fine for development; for the final result use a CI runner or
WSL/Linux (Chrome sandbox on, clean temp handling), because upstream calls Windows untested and judges run elsewhere.

- Native Windows (Git Bash and PowerShell both tested): full file and page check passed. Git Bash is not required.
  Git Bash needs a Windows Node on PATH; note that `/tmp` style paths are for MSYS tools only, pass `C:/...` to node.
- Linux/WSL/CI: Chrome's sandbox must work. Ubuntu 23.10+ blocks it for Chrome-for-Testing zips; use Google Chrome `.deb`
  or an AppArmor profile (see the conformance README, "Chrome"). Snap Chromium is not supported.
  This path was not run in AW-04; it stays unverified until the CI job exists.
- Chrome: found automatically at `C:\Program Files (x86)\Google\Chrome\Application\chrome.exe` (also searches
  `%ProgramFiles%` and `%LOCALAPPDATA%`). Needs >= 120; this machine has 159. The report prints the version.

## Result of the reference run (no key)

Pizza example served at `http://[::1]:8083/` with `--local-site`, about 40 s. `Result: PASS ... skipped the real model
request (no key was set)`. Every check PASS except:

| Code | Status | Why |
| --- | --- | --- |
| S2 `site.https` | WARN | http on a loopback host, fine for testing; the published site must be https. |
| P2 `page.model` | INFO | Real model request skipped (no `CONFORMANCE_OTARI_API_KEY`). Only a key turns this into a real PASS. |

INFO notes on passing checks: M4 (no `publisher_funded`/`mock`, so visitors bring their own key), N5 (one agent: Stage 1
accepts it, spec section 6 asks for two; our network must have two per spec D5), N8 (site actions listed by name are
accepted), P3 (`website_place_order` listed but not offered to the page: bridge-only action).
A second run in PowerShell with `--scripted-only` also gave PASS, exit code 0.

## Check codes and what we must do

Taken from spec section 9; the rows are the acceptance hints for epic E7.

| Code | Id | What we must do |
| --- | --- | --- |
| S1 | `site.url` | `https://<domain>/agent/` leads to `agent-manifest.json` (needs the `/agent` rewrite and proxy exclusion). |
| S2 | `site.https` | HTTPS only; WARN only on loopback. |
| M1-M3 | `manifest.read/cors/networks` | Valid JSON; `Access-Control-Allow-Origin: *`; every network has non-empty `name`, `front_man`, `hocon`; unique names. |
| M4 | `manifest.router` | `llm_router.base_url` https (Otari) and `byok_router`. Do not set `publisher_funded`. |
| M5 | `manifest.peer_policy` | `allowed_peers` present (may be empty) and `peer_policy.mode` set. |
| L1 | `links.read` | `links.json` valid JSON with CORS (a problem is only WARN). |
| N1-N4 | `network.read/cors/parse/data_only` | Resolved JSON network file with CORS; no `${...}` and no local paths (`C:\`, `/Users/`, `file://`). |
| N5-N8 | `agents/front_agent/model/references` | At least 2 uniquely named agents (1 is INFO); `front_man` is an agent; instructions present; every tool resolves, `website_*` names exist in `actions.agentTools`. |
| N9 | `network.peers` | Partner URLs https, end in the network name, no trailing slash (WARN only; local `http://127.0.0.1` partners are build-time hints to replace). |
| N10 | `network.grounded` | Site actions in `actions.agentTools` and in agents' `tools`. |
| N11 | `network.private_context` | No `sly_data` allow rule `true` or `"*"`. |
| N12 | `network.coded_tools` | Only WARN; we use none. |
| F1 | `files.secrets` | No API key in any published file. |
| R1 | `runtime.reference` | Informational only. |
| P1 | `page.runs` | Chat runs in the browser, page sends model requests with our agent instructions; check must find key field and message box. |
| P2 | `page.model` | One real request succeeds. Needs the owner's low-limit key in `CONFORMANCE_OTARI_API_KEY`. Can only be a true PASS with a key. |
| P3 | `page.grounded` | An agent calls a page-offered action (reads count). |
| P4 | `page.asks` | `apply_care_plan` marked `effect: "irreversible"` and asks first; No runs nothing. |
| P5 | `page.partner` | If a partner is configured, ask before contacting it; no contact after No (WARN only). |
| P6 | `page.key` | The check's fake key only reaches the router; no key literal in scripts or HTML. |

## Learnings (how the check drives the page)

- Key flow: the check opens the page, finds the key field (reference layout `#ns-key`, save `#ns-apply`, message
  `#ns-input`, send `#ns-send`) and types a **stand-in** key, "as a visitor would". The real key never enters the page.
  The reference runtime hides the key field inside "AI model settings" (a closed `<details>`); the check opens it itself.
- Turns: A asks for any tool (script calls `website_get_*` read), B "finish the task" (script calls the write
  actions, here `add_to_cart`, `set_cart_quantities`, `place_demo_order` with made-up values), C "ask your partner"
  (script calls the partner tool). The model is the check's script, so no cost and no real model quality is tested.
  A turn ends when the answer marker (`Stage1-xxxx-done`) shows or after 20 s idle / 120 s.
- Dialogs: the page's own confirmation dialog for the irreversible action ("Place this demo order?") is answered **No**
  by pressing Escape; the partner consent card is answered by pressing the "Decline" button. Both are asserted
  (P4, P5): after No nothing may be sent or run. Our `apply_care_plan` dialog must close on Escape and cancel.
- The check calls every action offered to agents, **including irreversible ones**, with made-up arguments. Actions
  that write (localStorage in our case) run until the dialog; keep `apply_care_plan` behind the confirmation.
- Chat selectors: marks `data-agent-check="key|key-save|input|send|start"` win; else the reference ids above; else a
  scored search (label/placeholder words like ask, message, chat; textarea; inside a container named chat/assistant).
  Never clicked: sign in, buy, order now, delete, remove, etc. If we build custom UI, add the marks and keep the
  controls out of closed shadow roots. The check has 15 s per visit to find them.
- The check starts a fresh headless Chrome per try with a temp profile, up to 3 tries per site plus a separate visit
  for the real request. Whole run was about 40 s locally.
- The example is fully self-contained (no npm, no build). Our `public/agent/` page must keep that property.

## Must be redone against the live URL

1. `node .../check_site.mjs https://<domain>/agent/` (no `--local-site`): S2 must PASS, not WARN; M2/N2/L1 CORS headers
   come from `next.config.ts` and Vercel, not from the local server, so only the live run proves them.
2. With the owner's key: P2 real request (expect `Key: ... works` and `the real request` lines, Otari answered 200).
3. Production Deployment Protection must be off for the URL; the proxy must not rewrite `/agent`.
4. Partner URLs and `allowed_peers` must be the final https values.
5. Re-run after every deploy in the last week; target zero FAIL and zero WARN.

## Live URL results (2026-12-30, AW-08 #50 and AW-09 #51)

Public URL decision: the default Vercel domain, `https://garden-journal-delta.vercel.app` (project `garden-journal`,
team `mr-hobby`; no custom domain). Production deploys from `main`; the deployment checked was commit `66ef736`
(PR #315), equal to `origin/main` at the time, so the live site was not outdated.

### URL forms
- Site folder (the URL to give the checker): `https://garden-journal-delta.vercel.app/agent/` (trailing slash; `/agent`
  answers a 308 redirect to `/agent/`). The checker finds `agent-manifest.json` next to it.
- Manifest: `https://garden-journal-delta.vercel.app/agent/agent-manifest.json`.
- Network URL form: `https://garden-journal-delta.vercel.app/agent/garden_care.network.json` (the manifest's `hocon`
  value `./garden_care.network.json`, resolved against the site folder). A network URL, a page URL or the folder all work
  as the checker argument; we use the folder.
- Command (no key, no model call; Chrome >= 120 needed for the page check; no `--local-site`, which is for loopback only):
  `node agent/vendor/agentic-web/conformance/check_site.mjs https://garden-journal-delta.vercel.app/agent/ --scripted-only`
  No `CONFORMANCE_*` variable was set, so P2 is skipped by design.

### Unauthenticated fetch (this machine, not signed in to Vercel)
| Path | Status | Content-Type | CORS | Cache-Control |
| --- | --- | --- | --- | --- |
| `/agent` | 308 to `/agent/` | text/plain | none | public, max-age=0, must-revalidate |
| `/agent/` | 200 | text/html; charset=utf-8 | `*` | public, max-age=0, must-revalidate |
| `/agent/agent-manifest.json` | 200 | application/json; charset=utf-8 | `*` | same |
| `/agent/garden_care.network.json`, `agent-mcp.json`, `links.json` | 200 | application/json | `*` | same |
| `/agent/.well-known/gardencare-agent.json`, `gardencare.json` | 200 | application/json | `*` | same |
| `/agent/bridge/agent-manifest.json`, `bridge-actions.js` | 200 | application/json, application/javascript | `*` | same |
| `/agent/runtime/remote.js` | 200 | application/javascript | `*` | same |
| `/.well-known/agent-manifest.json`, `/.well-known/agent-card.json`, `/agent/.well-known/` | 404 | text/html | none | no-store |

No login wall, no redirect to a Vercel SSO page on production. The 404 paths are not named by our manifest (the site-folder
form is what the checker uses); they are noted only so nobody expects root-level well-known files.
Caching is `max-age=0, must-revalidate`, so a new deploy is visible at once.

### Deployment Protection, observed from outside
- Production (`garden-journal-delta.vercel.app`): not protected (200 everywhere above).
- Previews (example: `garden-journal-q8sraa423-mr-hobby.vercel.app`, PR #315's preview): protected. Every path,
  including `/agent/agent-manifest.json`, answers 302 to `https://vercel.com/sso-api?...` (Vercel Authentication). So a
  preview URL must never be given to the checker or to judges; only the production domain is public.
- Nothing was changed in Vercel; this is the observed state only. The exact dashboard setting names were not read
  (read-only, from outside).

### Conformance on the live URL (`--scripted-only`), exit code 0
Result: PASS. All 23 file checks PASS (S1, S2, M1-M5, L1, N1-N12, F1, R1); S2 PASS over https and M2/N2/L1 CORS PASS,
so the headers from `next.config.ts` and Vercel are proven on the live site. Page check (Chrome 159.0.8154.113): P1, P3,
P5, P6 PASS.

Non-PASS results:
| Code | Result | Reason | Follow-up |
| --- | --- | --- | --- |
| P2 `page.model` | INFO | `--scripted-only`: no real model request, by design (no key anywhere) | Owner runs it once with the low-limit key before submission (AW-26/key story); not done here |
| P4 `page.asks` | INFO | `website_apply_care_plan` returned an error (empty plan, nothing due in the window until about 1 January 2027; see the AW-24 section below) | Re-run on or after 2027-01-01 and expect PASS |
| M4, N8 (INFO lines under PASS) | PASS with note | Visitor key required before the default router; site actions are named by their action name | None |

Chrome profile folder: none left in the OS temp directory after the run.

### Still to do (future steps, not done)
- [ ] 2027-01-10: repeat the AW-08 check from an unauthenticated network (curl list above plus a preview-protection note) and record the result.
- [ ] 2027-01-10 and after every deploy in the last week: re-run the command above; target zero FAIL, P4 PASS.
- [ ] Before submission: owner's real-key run for P2 (never in a file).
- [ ] Confirm the production Deployment Protection setting is unchanged right before submission.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `Page check: not run. Chrome or Chromium was not found.` | Install Chrome >= 120 or pass `--chrome <path>` / set `CHROME`. |
| `Chrome's profile folder ...\stage1-chrome-XXXX could not be deleted; delete it by hand.` | Seen on Windows (Chrome helpers keep files for seconds; the check retries 10 x 300 ms). The check still passes. Delete `%TEMP%\stage1-chrome-*` by hand after the run (we did, once Chrome had exited). |
| Node warning `MODULE_TYPELESS_PACKAGE_JSON` for `runtime/remote.js` | Harmless: our `package.json` has no `"type"` field so Node reparses an ES module (small cost). Do not add `"type": "module"` just for this; it would change how the repo's other `.js` files load. |
| http site FAILs S2 | Use `--local-site` for a loopback host, or serve over https. |
| `Result: FAIL ... key was refused` | The `CONFORMANCE_*` key is wrong/out of credit; fix or unset it. |
| `Port 8080 is in use` | Pass another `--port`; stop only the server you started. |
| Page check fails on Linux with a sandbox error | See the Chrome section of the conformance README (AppArmor / `.deb` Chrome). |
| `build_network.mjs`: `No runtime in ...` | Pass `--runtime public/agent/runtime`. |

## P4 `page.asks` needs a non-empty plan (AW-24)

The check passes the `planVersion` from an earlier preview to `website_apply_care_plan`. When the preview is empty (nothing due in the plan window) the page refuses with "nothing to add" and opens no dialog, so the check reports INFO ("saw nothing either way"), not FAIL. With the default window that is the case from about November to December; from 1 January 2027 plans are non-empty and P4 is PASS. To test it earlier, serve a throwaway copy of `public/agent/` whose `page.js` has the date pinned (change the `new Date` default of the Vilnius-today helper to a spring date), run the check with `--local-site --scripted-only` against it, and delete the copy. Never commit the pinned copy.

## Final-week runbook (AW-42, #84)

Tooling is ready; the dated actions below are done on those dates, so AW-42 stays open until the last box is ticked.

Commands (free: no key, no model call; both need the network and a `gh` login):
- `npm run agent:live-check` is a dry run: checks that the latest Production deployment on GitHub is the tip of `main`,
  runs the vendored checker on `https://garden-journal-delta.vercel.app/agent/` with `--scripted-only` (always), prints
  the result and each non-PASS check. Exit 0 PASS, 1 FAIL, 2 refused (any `CONFORMANCE_*` variable is set, so a key can
  never be used by accident), 3 PASS but production is not on the latest `main`. Add `-- --record` to append a dated
  entry to `agent/LIVE-CHECKS.md`; a URL argument overrides the default. If `gh` cannot answer, the deploy check is
  skipped with a notice and the check still runs.
- `npm run agent:upstream-diff` lists upstream commits since the pinned commit `c108374`, and whether `conformance/`, a
  README or the runtime changed. It only reads; it never touches `agent/vendor` or `public/agent/runtime`. Updating the
  vendored copy is the owner's decision.

Checklist:
- [ ] 2027-01-05: run `npm run agent:upstream-diff`; re-read the upstream README and `conformance/` (and the spec file in
      `app_requirements/`); if they changed, handle the differences (owner updates the vendored copy and the manifest).
- [ ] 2027-01-05 to 2027-01-10, after every production deploy: wait until the deployment is `success`, then run
      `npm run agent:live-check -- --record`. Target: zero FAIL, P4 PASS (expected from 2027-01-01), P2 INFO only.
- [ ] Any new FAIL: triage the same day (fix, or open an issue with the check code), then re-run after the fix deploys.
- [ ] 2027-01-09: repeat the upstream-diff and the re-read.
- [ ] 2027-01-10: the unauthenticated check from AW-08 (curl list in "Live URL results", plus a note that previews stay
      protected and production is not), recorded here.
- [ ] On or after 2027-01-01: confirm P4 is PASS in a recorded run (see the AW-24 section).
- [ ] Before submission: owner's real-key P2 run (by hand, key in the session only) and the Deployment Protection check.

Not covered by the script: the real-key P2 run, the unauthenticated network check, and judging whether a diff upstream
matters.
