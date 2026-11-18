# Agent board

| Agent | Claimed at | Files |
|---|---|---|

*Claims released: the 2026-11-18 continuation completed; see the handoff log.*

## Handoff log

### 2026-11-18 — continuation complete (tense fix, quote guard, run-on rules, explain/stats)
- Changed: 938e4b8 prompt tense-evidence guard + evals/tuning/tense-present.ts; a7ecbce src/utils/protected-spans.ts wired into style rules, the shared LT policy plus a document-level filter, and analyzeWithAI; 35a009c three narrow splice/fragment rules + evals/tuning/targeted-runon2.ts; 760e6b7 additive ExplainResponse why/example + CheckStats avgSentenceWords/gradeBand; 3843b55 bounded contract-suite teardown.
- Verified: frozen v2 full 89.4→90.9 P / clean 4.8→2.4% across the day's runs (R within ±1 pt noise); rules/rules-lt improved on every axis; deterministic run-on 1/9 → 2/9; engine 31 files / 225 tests; LaunchAgent healthy. Frozen data untouched; zero tuning/frozen exact overlap (asserted by new tests).
- Open: /check p95 model-bound (4253 ms); full-pipeline run-on stays AI-noisy (4-6/9). Status/eval history recorded on main (STATUS-engine.md, FINAL_REPORT.md §13).

### 2026-11-17 — engine continuation complete
- Changed: honest eval retry/error accounting; tuning-only splice rule and boundary examples; local tone; shared LT precision policy; health-body draining; LT stdout draining to fix a confirmed logging deadlock. Main's recorded STATUS history was additively preserved in the engine source.
- Verified: 25 files / 191 engine tests, build, frozen three-config eval (full P90.3/R87.2/F1 88.7, clean flags 3.6%, upstream failures 0), hard negatives 43/44 clean. Real HTTP 200/200, P/R/F1 90.6, p95 3322 ms, errors 0; post-run health ok/rules/ai true, PID 83195. Methodology/raw results: docs/engine/CONTINUATION.md and evals-history/continuation-*.json.
- Open: run-on recall remains 55.6%; main must merge engine and complete its UI gate. Owner only: rewrite fallback wording, Accessibility, logged-in sites, signing/notarization. No commits/pushes outside the requested engine/main workflow; no protected home configs touched.
