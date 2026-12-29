# Build log: Garden Care Agent (Open Agentic Web Challenge)

Evidence for "significantly updated during the submission period" (period starts 2026-11-11).
History is never rewritten or squashed.

## Conventions

- Each story lands as its own branch merged by pull request into `main` (no long-lived feature branch).
- PR title: `AW-NN <title>` (NN = story number from the epic, issue #42).
- Update this file in every AW PR: add a row to the table below (date, what was added, PR link).
- PR link style: `[#123](https://github.com/marraz1/Garden-Journal/pull/123)`; use `TBD` until the PR number exists, then fill it in.

## Baseline (AW-02)

- Recorded: 2026-12-29
- `origin/main` at the start of the agentic work: `27e82362eb4e3502be95942a5e399d4ee364d0af`
  (merge of PR #256), so `git log 27e8236..main` lists exactly the agentic work.

Existing before 2026-11-11 (the Next.js app behind sign-in): garden planning (visual plan editor), plant
catalog, tasks (incl. recurring), journal with photos, and sharing with roles.

Added during the submission period (this work): the public agentic site under `/agent/`, the care-rules
dataset and plan engine, site actions, the two-agent network, BYOK runtime integration, conformance
tooling, hosting changes, and the submission assets.

## Log

| Date | Story | What was added | PR |
| --- | --- | --- | --- |
| 2026-12-29 | AW-02 | Baseline and this log | TBD |
| 2026-12-29 | AW-03 | Vendored agentic-web runtime/skill scripts at `c108374` (Apache-2.0), esbuild bundler, `agent:build`/`agent:check`, hash-manifest test | TBD |
| 2026-12-29 | AW-25, AW-26 | Two-agent HOCON network (`garden_assistant`, `care_planner`), manifest and links, generated `.network.json`, discovery files and `bridge/`; `agent:build` now runs the skill's `build_network.mjs` | TBD |
| 2026-12-29 | AW-27, AW-28 | Offline scripted evaluation (26 prompts, graders, reference actions, negative controls), skipped-by-default live harness, `agent/EVAL.md`, About drawer model guidance. Live rubric and provider check not run (need the owner's key) | TBD |
