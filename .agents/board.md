# Agent board

| Agent | Claimed at | Files |
|---|---|---|

*Claims released: the 2026-11-18 continuation completed; see the handoff log.*

## Handoff log

### 2026-11-18 — continuation complete (baseline, bug hunt, improvements)
- Changed: engine 938e4b8 (prompt tense-evidence guard + evals/tuning/tense-present.ts), a7ecbce (src/utils/protected-spans.ts wired into style rules, the shared LT policy plus a document-level filter, and analyzeWithAI), 35a009c (three precision-safe splice/fragment rules + evals/tuning/targeted-runon2.ts), 760e6b7 (additive /explain why+example and /check stats avgSentenceWords+gradeBand), 3843b55 (bounded contract teardown); merged into main as 67160e2; UI 7f8f2dd (explain rows in card+panel, stats tiles, Tab-to-next-flag, student-flow spec, callEngine timeout tests).
- Verified: frozen v2 baseline 89.4/86.3/87.8 (clean 4.8%) → final 90.9/85.5/88.1 (clean 2.4%); rules 95.5/17.9/30.2; rules-lt 87.2/58.1/69.7; zero upstream errors in all quoted runs; deterministic run-on recall 1/9 → 2/9; frozen data untouched with zero tuning/frozen exact overlap (asserted by new tests). Engine 31 files/225 tests; main pnpm check 77 files/894 tests; format, both builds, both headless smokes, legacy extension vitest 273 + Playwright mock 225/real 179 all PASS. LaunchAgent restarted, /health ok/rules/ai true.
- Open: full-pipeline /check p95 remains model-bound (4253 ms) and its run-on category stays AI-noisy (4-6/9); stepwise undo after Fix all (P2, verified exact); cold-start /health ai:false flicker (P2); "essay mode" absent (feature candidate). Owner only: rewrite fallback wording, Accessibility, logged-in sites, signing/notarization. No subagents, no pushes, no protected home configs touched.

### 2026-11-17 — engine continuation complete
- Changed: honest eval retry/error accounting; tuning-only splice rule and boundary examples; local tone; shared LT precision policy; health-body draining; LT stdout draining to fix a confirmed logging deadlock. Main's recorded STATUS history was additively preserved in the engine source.
- Verified: 25 files / 191 engine tests, build, frozen three-config eval (full P90.3/R87.2/F1 88.7, clean flags 3.6%, upstream failures 0), hard negatives 43/44 clean. Real HTTP 200/200, P/R/F1 90.6, p95 3322 ms, errors 0; post-run health ok/rules/ai true, PID 83195. Methodology/raw results: docs/engine/CONTINUATION.md and evals-history/continuation-*.json.
- Open: run-on recall remains 55.6%; main must merge engine and complete its UI gate. Owner only: rewrite fallback wording, Accessibility, logged-in sites, signing/notarization. No commits/pushes outside the requested engine/main workflow; no protected home configs touched.


### 2026-11-17 — main continuation verification
- Imported engine 5158845 with git merge engine (4c602d4), preserving both status histories. UI 5ad988c fixes extension-page edit routing; real student flows and browser-exit cleanup are regression checked.
- Verified: UI 77 files / 894 tests, both builds, both headless smokes, actual humanize + exact Undo; engine 191 tests, frozen three-config results, 43/44 clean hard negatives, HTTP 200/200 at p95 3322 ms with no errors and healthy LT/AI afterward. Final pnpm check and format:check PASS; all code, build and browser gates are complete. Claims were held through verification and are released with this completed handoff.
- Open: run-on recall remains 55.6%; apps UI uses offline core and legacy HTTP client retains /check/fast. Owner only: rewrite wording, Accessibility, logged-in sites, signing/notarization. Protected home configs untouched; no subagents or pushes.
