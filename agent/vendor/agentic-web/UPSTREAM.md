# Upstream provenance

Byte-identical copy of parts of a third-party repository, with upstream relative paths preserved
so the scripts and conformance check run unmodified (they import `../runtime/*` and
`../skills/agentify-website/runtime/*`). Do not edit.

- Repository: https://github.com/cognizant-ai-labs/agentic-web
- Commit SHA: c1083748806d7c1d84fea06e85142630c39f73cb (committed 2026-12-28)
- Licence: Apache License 2.0 (`LICENSE` here, copied from the repo root)
- Copied on: 2026-12-29
- Included: `skills/agentify-website/` (SKILL.md, scripts/, templates/, references/, and runtime/ because
  `check_partner.mjs` imports `../runtime`) and `conformance/`.
- Not included: `tests/`, `examples/`, `docs/`.
- The served runtime lives separately in `public/agent/runtime/` (same bytes as `skills/agentify-website/runtime/` here).
- Integrity: SHA-256 and upstream git blob id per file in `agent/vendor/MANIFEST.json`; files keep upstream LF line endings.
