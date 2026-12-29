# Garden Care Agent (Open Agentic Web Challenge entry)

Public, static agentic site served from `public/agent/`. Spec:
`app_requirements/agentic-web-challenge-implementation.md` (kept outside git by the owner).

## Layout

| Path | What |
| --- | --- |
| `agent/src/` | Our browser source (bundled by esbuild). Currently a hello-world placeholder. |
| `agent/src/site-actions.js` | The seven `website_*` actions (schemas, descriptions, effects); thin wrappers over `App.page`. |
| `agent/tests/` | `node --test` suites (`npm run agent:test`). |
| `agent/garden_care.hocon`, `agent/agent-manifest.json`, `agent/links.json` | Hand-written network and manifest sources. `agent:build` copies the manifest and links to `public/agent/` and runs the skill's `build_network.mjs`, which writes `garden_care.network.json`, `agent-mcp.json`, `.well-known/` and `bridge/` (generated, committed, never edited by hand). |
| `agent/EVAL.md`, `src/lib/agent-eval/` | Evaluation record, offline scripted harness and skipped-by-default live harness (AW-27/28). |
| `agent/src/about-models.js` | Recommended and fallback model text for the About drawer. |
| `agent/src/bridge/` | Source of the shared read for other sites (AW-43): bundled to `public/agent/bridge/bridge-actions.js`, which the skill's build names in `bridge/agent-manifest.json`. Shares only `list_care_rules` (`callerOrigins: ["*"]`), on a fresh in-memory state. Add new species files to `care-data.js`. |
| `agent/OPEN-ASSETS.md` | Open dataset and engine: assets, licence record (open, owner), source check, submission text (AW-46). |
| `agent/BUILD_LOG.md` | Baseline and per-PR evidence for the submission period. Update it in every AW PR. |
| `agent/vendor/agentic-web/` | Third-party skill scripts, templates, conformance check (unchanged, pinned). |
| `public/agent/runtime/` | Third-party browser runtime (unchanged, pinned). Served as-is. |
| `public/agent/*.js, index.html` | Generated / placeholder output of `npm run agent:build`. |
| `scripts/build-agent.mjs` | esbuild bundler. |
| `scripts/agent-vendor-manifest.mjs` | Records / checks SHA-256 and upstream git blob ids of all vendored files. |

## Commands

```bash
npm run agent:build   # bundle agent/src -> public/agent
npm run agent:test    # node --test agent/tests (needs the vendored runtime)
npm run agent:check   # fail if committed output is stale or vendored files were modified
```

Requires **Node >= 22** (`engines` in `package.json`; CI and local use Node 24). The skill's
scripts need it too. Run them from the repo root, passing the vendored runtime, e.g.:

```bash
node agent/vendor/agentic-web/skills/agentify-website/scripts/build_network.mjs <net>.hocon \
  --manifest <manifest> --runtime public/agent/runtime
node agent/vendor/agentic-web/skills/agentify-website/scripts/serve_site.mjs public/agent --port 8080
node agent/vendor/agentic-web/skills/agentify-website/scripts/check_partner.mjs <partner url> --origin <origin>
```

See [CONFORMANCE.md](CONFORMANCE.md) for the Stage 1 check: commands, check-code table, key handling, Windows findings.

(The skill scripts and conformance check are unmodified; their flags are documented in
`agent/vendor/agentic-web/skills/agentify-website/SKILL.md`. Conformance README says Windows is untested.)

## Site actions notes

- `apply_care_plan` applies at most 200 tasks per call. After a partial apply (`selectedProposalIds`) the plan must be previewed again: the garden changed, so the old `planVersion` is stale.
- Results are capped at 60,000 characters; long lists are trimmed and report `*Omitted` counts.

## Vendored code rules

- Never edit `public/agent/runtime/` or `agent/vendor/`. `.gitattributes` disables EOL conversion for them;
  `src/lib/agent-vendor.test.ts` fails if any byte changes.
- To re-pin: clone upstream at the new commit, replace both trees, update both `UPSTREAM.md` files and
  `upstream.commit` in `agent/vendor/MANIFEST.json`, run `node scripts/agent-vendor-manifest.mjs`, review the diff.
- Prettier and ESLint ignore vendored and generated paths.
