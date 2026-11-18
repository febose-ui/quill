# Agent board

| Agent | Claimed at | Files |
|---|---|---|
| T3/GLM continuation (2026-11-18) | 2026-11-18 morning | packages/engine/**, docs/engine/** (STATUS-engine.md mirrored to main via merge) |

## Handoff log

### 2026-11-17 — engine continuation complete
- Changed: honest eval retry/error accounting; tuning-only splice rule and boundary examples; local tone; shared LT precision policy; health-body draining; LT stdout draining to fix a confirmed logging deadlock. Main's recorded STATUS history was additively preserved in the engine source.
- Verified: 25 files / 191 engine tests, build, frozen three-config eval (full P90.3/R87.2/F1 88.7, clean flags 3.6%, upstream failures 0), hard negatives 43/44 clean. Real HTTP 200/200, P/R/F1 90.6, p95 3322 ms, errors 0; post-run health ok/rules/ai true, PID 83195. Methodology/raw results: docs/engine/CONTINUATION.md and evals-history/continuation-*.json.
- Open: run-on recall remains 55.6%; main must merge engine and complete its UI gate. Owner only: rewrite fallback wording, Accessibility, logged-in sites, signing/notarization. No commits/pushes outside the requested engine/main workflow; no protected home configs touched.
