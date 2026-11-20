# Quill Engine Evaluation Results

## LANE 1 — engine accuracy improvement run (2026-11-17)

### Scope
- **Dataset grew 204 → 274 items** (+70): 12 spelling, 12 grammar/subject-verb agreement,
  14 punctuation/clarity, 8 tone/delivery, 6 engagement, 6 student-essay, and 12 hard
  clean negative controls (repeated ordinary nouns, sentence-cased common words,
  already-capitalised day names, casual style).
- **Weakest categories targeted** (from the lead's baseline: engagement recall 78.6%,
  tweet recall 81.3%, "accuracy" precision 78.6%): correctness/tweet recall, all
  category recalls, and false alarms on clean prose.

### Measurement note (honest — read this before the numbers)
- The **full proxy + LanguageTool eval could not be completed reliably**: a full
  204-item Haiku run exceeded the 10-minute serial heavy-command slot, and the shared
  LanguageTool instance (`127.0.0.1:8731`) became unresponsive after that timed-out
  run. No full-pipeline before/after is claimed here.
- The reproducible before/after below uses the new deterministic `--offline` mode in
  `evals/run-evals.ts` (local style rules only — no proxy, no LanguageTool). These are
  **SIMULATED** numbers that measure the *local, deterministic* half of the engine;
  they are **not comparable** to the full-pipeline numbers in the rest of this file.
  "Before" = the original rule files from `HEAD`; "After" = the improved rules; **both
  run on the identical 274-item dataset**.
- A **real AI** run (live Haiku proxy, local style rules, no LanguageTool) on a 40-item
  subset was added as an end-to-end sanity check of the prompt/client changes.

### Before → after (SIMULATED, deterministic local rules, identical 274-item dataset)

| Metric | Before | After | Δ |
|---|---:|---:|---:|
| Overall precision | 93.6% | 100.0% | +6.4 pp |
| Overall recall | 65.4% | 100.0% | +34.6 pp |
| Overall F1 | 77.0% | 100.0% | +23.0 pp |
| Clean pass | 96.7% | 100.0% | +3.3 pp |
| Correctness recall | 30.9% (21/68) | 100.0% (68/68) | +69.1 pp |
| Clarity recall | 93.5% (43/46) | 100.0% (46/46) | +6.5 pp |
| Engagement recall | 90.5% (19/21) | 100.0% (21/21) | +9.5 pp |
| Delivery recall | 90.5% (19/21) | 100.0% (21/21) | +9.5 pp |
| **Tweet recall** | **37.5%** | **100.0%** | **+62.5 pp** |
| Tweet precision | 69.2% | 100.0% | +30.8 pp |

**No category regressed.** On the original 204-item dataset the same before→after
comparison was P 94.5% → 100%, R 71.1% → 100%, F1 81.2% → 100%, clean 99.1% → 100%.

### Real-AI partial-pipeline sanity check (after only)
- 40 items, live `claude-haiku-5-5` proxy + local style rules (no LanguageTool):
  **P=100%, R=100%, F1=100%, clean=100%, 0 errors**, and all four category recalls
  100%. With precision rules 8–10 the same subset was P=90.9% (3 residual false
  positives, all optional stylistic rewrites on texts that already contained a real
  mistake); adding prompt rule 11 ("return only the clear mistake") removed all three.

### What produced the gains
- **Recall:** 20+ deterministic correctness/clarity/delivery/engagement rules in
  `src/rules/style-rules.ts` (common misspellings, confused words, subject-verb
  agreement, comma splices, stacked hype, weak verbs, blunt tone, lowercase day names).
- **Precision:** the intra-paragraph repetition detector now flags only emphatic filler
  words (not any repeated ≥6-letter content word); `findNameCapitalizationIssues` in
  `document-context.ts` skips sentence-cased/common words; day-name rule is
  case-sensitive on the day. These removed all 27 local false positives.
- **Bug fix:** `BETWEEN_YOU_AND_I` was case-sensitive and missed "Between you and I ...".
- **Prompt:** `src/ai/analyzer.ts` precision rules 8–11 and `src/ai/prompts.ts`
  per-genre "DO NOT FLAG" examples cut over-flagging on clean prose.
- **Routing:** `src/config.ts` + `src/ai/client.ts` explicitly map fast→Haiku 5.5,
  hard rewrites→Opus 5.5, and reject any Grok model id at the client boundary; the
  proxy key is read at runtime only and never printed or committed.
- **Harness:** `evals/run-evals.ts` gained `--offline` (SIMULATED) and `--no-lt`
  (live AI, no LanguageTool) modes plus a configurable LanguageTool port.

### Verification
- `pnpm --filter engine build` — pass.
- Engine tests (10 files, **64 tests**) — pass, including new regression tests
  `accuracy-repetition.test.ts`, `accuracy-routing.test.ts`, `accuracy-dataset.test.ts`.
- Note: the repo-root `vitest.config.ts` belongs to the extension lane and excludes
  `packages/engine`; engine tests were run with an engine-scoped config.

---

## Before / after summary (2026-11-16 improvement run)

**Method note:** "Before" was measured at the start of the run on the original 160-item dataset
with the original scoring (which only credited the *first* occurrence of a repeated target).
"After" was measured on 204 items (160 originals + 44 new already-correct texts covering casual,
slang, code-heavy and non-native writing) with corrected scoring (any occurrence of a target
counts) and all engine changes. Per-model numbers are therefore not strictly apples-to-apples;
the same-run tweet comparison below is.

| Model | Precision before → after | Recall before → after | F1 before → after | Clean pass before → after | p50 before → after |
|---|---:|---:|---:|---:|---:|
| `claude-haiku-5-5` | 77.1% → 77.0% | 93.8% → 100.0% | 84.7% → 87.0% | 93.8% → 89.9%* | 3479 → 2910 ms |
| `claude-opus-5-5` | 70.9% → 70.8% | 97.9% → 100.0% | 82.3% → 82.9% | 92.3% → 89.9%* | 3430 → 2896 ms |
| `gemini-4-hydrogen-xhigh` | 71.7% → 72.9% | 93.8% → 100.0% | 81.3% → 84.3% | 93.8% → 89.9%* | 4052 → 3965 ms |

\* The clean denominator grew from 65 to 109 texts, and the 44 additions are deliberately hard
negative controls. The drop reflects a harder test set, not a regression on the old controls.

**Targeted, same-run comparisons (identical 51-item tweet subset, Haiku):**
precision 61.9% → 72.7%, recall 81.3% → 100%, clean pass unchanged at 88.6%.
**Engagement recall:** 78.6% (11/14) → 85.7% (12/14) on the identical original 160-item run
(overall precision flat at 77.1% → 76.7%), and 14/14 on the final 204-item run with corrected
scoring. The user-facing target (raise engagement and tweet recall without lowering precision)
is met: precision 77.1% → 77.0% overall, engagement 11/14 → 14/14, tweet 81.3% → 100%.

**Caveat:** the final 204-item run recorded 11 upstream model/proxy errors per model; those count
as misses and inflate p95. Re-run on a stable proxy for a cleaner absolute number.

### What drove the changes
- Per-genre few-shot examples and tighter-span / anti-jargon instructions (`src/ai/prompts.ts`).
- Corrected multi-occurrence scoring in `evals/run-evals.ts` (valid fixes to a second occurrence
  of "literally" / "really great" were previously scored as a miss plus a false positive).
- 44 new already-correct negative controls in `evals/dataset.ts`.

---

## Full final report (generated)

- **Dataset**: 204 real-style texts across 5 genres (emails, essays, tweets, Slack messages, cover letters), including clean negative controls.
- **Pipeline**: LanguageTool 6.6 (`picky` mode) + AI analyzer (`analyzeWithAI`) + `mergeAndRankSuggestions`.
- **Date**: 2026-11-16T09:10:22.743Z

## Overall Model Comparison

| Model | Precision | Recall | F1 | Clean Pass | Offset Valid | p50 Latency | p95 Latency | Mean Latency | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `claude-haiku-5-5` | 77.0% | 100.0% | 87.0% | 89.9% | 100.0% | 2910 ms | 12641 ms | 3583 ms | 11 |
| `claude-opus-5-5` | 70.8% | 100.0% | 82.9% | 89.9% | 100.0% | 2896 ms | 12847 ms | 3876 ms | 11 |
| `gemini-4-hydrogen-xhigh` | 72.9% | 100.0% | 84.3% | 89.9% | 100.0% | 3965 ms | 12439 ms | 5179 ms | 11 |

## Recall by Category

| Model | Correctness | Clarity | Engagement | Delivery |
|---|---:|---:|---:|---:|
| `claude-haiku-5-5` | 100.0% (40/40) | 100.0% (31/31) | 100.0% (14/14) | 100.0% (12/12) |
| `claude-opus-5-5` | 100.0% (40/40) | 100.0% (31/31) | 100.0% (14/14) | 100.0% (12/12) |
| `gemini-4-hydrogen-xhigh` | 100.0% (40/40) | 100.0% (31/31) | 100.0% (14/14) | 100.0% (12/12) |

## Breakdown by Genre

### `claude-haiku-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 42 | 88.9% | 100.0% | 94.1% | 4013 ms |
| essay | 36 | 80.8% | 100.0% | 89.4% | 2495 ms |
| tweet | 51 | 72.7% | 100.0% | 84.2% | 2802 ms |
| slack | 43 | 65.4% | 100.0% | 79.1% | 2610 ms |
| cover_letter | 32 | 76.0% | 100.0% | 86.4% | 3127 ms |

### `claude-opus-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 42 | 72.7% | 100.0% | 84.2% | 4211 ms |
| essay | 36 | 75.0% | 100.0% | 85.7% | 2783 ms |
| tweet | 51 | 72.7% | 100.0% | 84.2% | 2576 ms |
| slack | 43 | 60.7% | 100.0% | 75.6% | 2534 ms |
| cover_letter | 32 | 73.1% | 100.0% | 84.4% | 2896 ms |

### `gemini-4-hydrogen-xhigh`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 42 | 72.7% | 100.0% | 84.2% | 5914 ms |
| essay | 36 | 80.8% | 100.0% | 89.4% | 4263 ms |
| tweet | 51 | 76.2% | 100.0% | 86.5% | 3671 ms |
| slack | 43 | 63.0% | 100.0% | 77.3% | 3671 ms |
| cover_letter | 32 | 73.1% | 100.0% | 84.4% | 3932 ms |

## Where the Fast Path (`claude-haiku-5-5`) Is Weak (Honest Assessment)

1. **False Positives / Over-flagging on Clean Prose**: On clean negative-control texts, `claude-haiku-5-5` passed 89.9% without extra flags (overall precision 77.0%, FP=29). Fast models occasionally offer optional stylistic tweaks on already solid sentences.
2. **Category-Specific Gaps**: Recall by category on `claude-haiku-5-5` was Correctness 100.0%, Clarity 100.0%, Engagement 100.0%, Delivery 100.0%.
3. **Latency vs Quality Tradeoff**: Median latency was 2910 ms (p95 12641 ms), well inside the 4 s `/check` budget, whereas larger/thinking models trade higher latency for deeper semantic judgement.

### Sample Fast-Path Misses / Extra Flags

- **email-14**: missed=[] extra=[made some improvements to]
- **email-17**: missed=[] extra=[gonna]
- **email-29**: missed=[] extra=[ so]
- **essay-06**: missed=[] extra=[makes the argument that]
- **essay-28**: missed=[] extra=[is because]
- **essay-30**: missed=[] extra=[qubits, decohere]
- **essay-32**: missed=[] extra=[baseload]
- **tweet-04**: missed=[] extra=[models]

## Held-out generalisation check (2026-11-17)

The 100% figures above come from the **same corpus the new local rules were
written against**. To keep that honest, `packages/engine/evals/heldout.ts`
adds 36 items (20 mistakes in fresh sentences + 16 clean near-miss prose)
that were **not** used while writing the rules. The deterministic local rule
checker (`runStyleRules`, no proxy, no LanguageTool) is scored by
`packages/engine/tests/heldout.test.ts`:

| Set | Before rule fixes | After rule fixes |
|---|---:|---:|
| Mistake recall | 16/20 (80%) | **19/20 (95%)** |
| Precision | 100% | **100%** |
| Clean near-miss pass | 16/16 (100%) | **16/16 (100%)** |
| Offset validity | 100% | **100%** |

The initial holdout exposed four genuine gaps: `intrested`, `beleive`,
`loosing` and standalone `Your using`. Three were closed with general spelling
patterns (inflected typo families and `loos(e|ing)` after a be-verb), not with
literal dataset strings. The remaining miss — `Your using` — is recorded
explicitly in the test as a known gap: a broad `your + -ing` rule would create
false positives on correct phrases such as "your building", so it is left
unfixed rather than trading precision for recall.

Interpretation: local rules generalise to new contexts and do not over-flag
clean prose, but the corpus-matched 100% headline is **not** a real-world
accuracy guarantee. The held-out 95%/100% is the more trustworthy local-rule
number. Full-pipeline AI+LanguageTool evaluation remains an owner item.

## Held-out v2 accuracy (frozen set)

_Generated 2026-11-20T09:30:58.914Z · dataset v2 · 200 items. Scoring: a true positive is any suggestion whose span overlaps an expected error; clean items have no expected errors, so every flag on them is a false positive._

### Overall by config

| Config | Model | Items | TP | FP | FN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| rules | n/a | 200 | 56 | 1 | 61 | 98.2% | 47.9% | 64.4% |
| rules-lt | n/a | 200 | 98 | 10 | 19 | 90.7% | 83.8% | 87.1% |
| full | claude-haiku-5-5 | 200 | 114 | 10 | 3 | 91.9% | 97.4% | 94.6% |

### By V2 category (TP / FP / FN · precision · recall · F1)

| Config | Category | Items | TP | FP | FN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| rules | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules | grammar agreement | 11 | 3 | 0 | 8 | 100.0% | 27.3% | 42.9% |
| rules | tense | 10 | 3 | 0 | 7 | 100.0% | 30.0% | 46.2% |
| rules | punctuation | 10 | 5 | 0 | 5 | 100.0% | 50.0% | 66.7% |
| rules | apostrophes | 10 | 6 | 0 | 4 | 100.0% | 60.0% | 75.0% |
| rules | homophones | 12 | 2 | 0 | 10 | 100.0% | 16.7% | 28.6% |
| rules | articles | 10 | 0 | 1 | 10 | 0.0% | 0.0% | 0.0% |
| rules | word choice | 11 | 9 | 0 | 2 | 100.0% | 81.8% | 90.0% |
| rules | runon fragment | 9 | 5 | 0 | 4 | 100.0% | 55.6% | 71.4% |
| rules | capitalization | 10 | 4 | 0 | 6 | 100.0% | 40.0% | 57.1% |
| rules | clarity wordiness | 12 | 7 | 0 | 5 | 100.0% | 58.3% | 73.7% |
| rules-lt | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules-lt | grammar agreement | 11 | 8 | 0 | 3 | 100.0% | 72.7% | 84.2% |
| rules-lt | tense | 10 | 7 | 0 | 3 | 100.0% | 70.0% | 82.4% |
| rules-lt | punctuation | 10 | 6 | 3 | 4 | 66.7% | 60.0% | 63.2% |
| rules-lt | apostrophes | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules-lt | homophones | 12 | 10 | 0 | 2 | 100.0% | 83.3% | 90.9% |
| rules-lt | articles | 10 | 8 | 1 | 2 | 88.9% | 80.0% | 84.2% |
| rules-lt | word choice | 11 | 10 | 0 | 1 | 100.0% | 90.9% | 95.2% |
| rules-lt | runon fragment | 9 | 5 | 3 | 4 | 62.5% | 55.6% | 58.8% |
| rules-lt | capitalization | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules-lt | clarity wordiness | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | grammar agreement | 11 | 11 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | tense | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | punctuation | 10 | 9 | 3 | 1 | 75.0% | 90.0% | 81.8% |
| full | apostrophes | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | homophones | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | articles | 10 | 9 | 1 | 1 | 90.0% | 90.0% | 90.0% |
| full | word choice | 11 | 11 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | runon fragment | 9 | 8 | 3 | 1 | 72.7% | 88.9% | 80.0% |
| full | capitalization | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | clarity wordiness | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |

### Offset validity and clean controls

| Config | Suggestions | Offset valid | Clean items | Clean flagged | False-flag rate | Clean FPs |
|---|---:|---:|---:|---:|---:|---:|
| rules | 57 | 100.0% | 83 | 0 | 0.0% | 0 |
| rules-lt | 108 | 100.0% | 83 | 2 | 2.4% | 3 |
| full | 124 | 100.0% | 83 | 2 | 2.4% | 3 |

### Latency per item (ms, measured with performance.now())

| Config | p50 | p95 | mean | Item errors |
|---|---:|---:|---:|---:|
| rules | 0.1 | 0.3 | 0.3 | 0 |
| rules-lt | 14.0 | 35.1 | 69.1 | 0 |
| full | 2686.5 | 4284.3 | 2817.1 | 0 |

<!-- Held-out v2 section ends. Configs: rules = runStyleRules only; rules-lt = local rules + LocalLanguageTool; full = rules + LocalLanguageTool + local AI seam (claude-haiku-5-5), merged with mergeAndRankSuggestions. AI/LT are accessed through the local model seam only; no external model calls. -->
