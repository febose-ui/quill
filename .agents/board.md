# Agent board

| Agent | Claimed at | Files |
|---|---|---|
| (none — claims released) | | |

## Handoff log

### 2026-11-18 21:00 — Grammarly-parity premium features complete (claims released)
- Committed first: 176aac2 (the verified 17:25 gdocs-export work, unchanged), then 93124a9 (extension premium features + fixes), then merged engine a2e2138 as b422ab4, engine docs b41da2c as 5ee4084. Engine branch commits: a2e2138, b41da2c.
- New engine: POST /originality (opt-in local plagiarism-check equivalent: 8-word shingle index in data/originality.db, shared-passage reporting with char spans + overlap %), POST /citation (deterministic APA 7/MLA 9/Chicago 17 for web/book/journal), /check categoryScores (4 dials 0-99, same weights as the overall score), rewrite mode summarize (10 modes), OriginalityStore lifecycle in the entry point, lazy default in the server.
- New extension: Performance dials + AI-writing check + Originality + Citations sections in the side panel (engine calls routed through the worker with 60s/5s timeouts), summarize chip, double-click synonyms (curated ~200-headword offline thesaurus with case/inflection-matched replacements through the real editing pipeline, keyboard-navigable), DocState carries aiWriting/categoryScores from field and gdocs modes.
- Bugs fixed: panel error card + "Ready when you are" rendered together (and blank body on error-with-text); sidepanel.spec Learn-more strict-mode selector; INSTALL.md Brave dist path + stale AI-slot claims (site.test phrase list updated to the current local-engine reality); mock engine mirrors the new contract.
- Verified: engine 34 files/262 tests (+37) PASS, tsc clean; frozen v2 HTTP validation (cold, validation only) P 91.4/R 90.6/F1 91.0, clean 2.41%, errors 0, p95 3882 ms — at/above baseline (90.9/85.5/88.1, clean 2.4%); live 8730: /health ok/rules/ai true (one transient ai:false probe flicker, recovered), /check returns categoryScores+aiWriting, /citation all three styles, /originality two-scan 68% match, summarize streamed live. Main pnpm check 77 files/894 tests (+15 unit), format:check, extension + mac webview builds, verify-headless.sh both smokes, Playwright mock 232 passed/11 skipped/0 failed (incl. 6 new e2e). LaunchAgent restarted on the new build.
- Open: originality knows only this Mac's scans by design; the site pages' "no network" copy is now narrower than the truth (engine + Docs export) — positioning copy is an owner decision; mac app still uses the offline core + NullProvider AI slot (owner-only signing/notarization unchanged); stepwise undo after Fix all and /health cold-start ai flicker remain P2.

### 2026-11-18 17:28 — Docs export via service worker (in progress, claim held)
- Changed: gdocs readExport falls back to a new background "gdocsExport" fetch (URL allow-listed to docs.google.com/.../export?format=txt) because live Docs 302s the export to googleusercontent.com and the content-script fetch fails ("Failed to fetch"); manifest adds host_permissions docs.google.com + *.googleusercontent.com; panel shows friendly text instead of raw tabs.sendMessage errors.
- Verified: tsc clean; extension vitest 19 files/273 tests; gdocs e2e 10/10 (mock engine); dist rebuilt.
- 17:30: export error now names both attempts (page: …; extension: …) to tell a stale build from a worker failure; gdocs e2e 10/10 again.
- 17:33: default language en-US → en-GB (settings.ts; inline.spec.ts expectations updated). Full Playwright mock: 225 passed, 11 skipped, 1 failed — sidepanel.spec.ts:195 strict-mode on '.sp-explain p' (3 paragraphs since why+example); fails identically with en-US, so pre-existing, not fixed.
- Open: not yet confirmed on live Docs in Brave (owner's screenshots still show the pre-fix error text, i.e. Brave has not loaded the new dist); panel shows error card AND "Ready when you are" together when the doc is unreadable (cosmetic).

### 2026-11-18 — Brave build (no source changes)
- Rebuilt packages/extension/dist from HEAD 551167f for loading in Brave via brave://extensions → Load unpacked; zipped copy made in session scratchpad only.
- Verified: extension vitest 19 files/273 tests PASS; engine /health ok/rules/ai true on 127.0.0.1:8730.
- Open: docs/INSTALL.md still points Brave users at the older apps/extension/dist, not packages/extension/dist.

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
