# Quill source of truth

- UI, extension and Mac app: `/Users/ops/quill`, branch `main`.
- Engine (`packages/engine/**`, engine evals and engine documentation): `/Users/ops/quill-engine`, branch `engine`. Edit engine files only there; import into UI only with `git merge engine`.
- `dist/`, installed bundles and generated outputs are not source. Never edit mirrors.
- Work alone. Claim files in `.agents/board.md` before editing, keep claims until stopped, and append verification and open work to the handoff log.
- Current user instructions override historical SPEC no-engine restrictions. Fast model is Claude Haiku 5.5; never Grok. Never print secrets or access protected home configuration.
- Run heavy jobs serially with `NODE_OPTIONS=--max-old-space-size=3072`; wait below 20% free RAM. Check disk space.
- Engine checks: `pnpm --filter engine build`, `pnpm --filter engine test`; frozen v2 eval is validation only, tune on `evals/tuning`.
- UI gate: `pnpm check`, `pnpm format:check`, extension and Mac webview builds, `./verify-headless.sh`.
- Commit only when requested. This continuation explicitly requests engine commits and merging into main.
