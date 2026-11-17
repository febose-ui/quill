## Held-out v2 accuracy (frozen set)

_Generated 2026-11-17T21:38:08.534Z · dataset v2 · 200 items. Scoring: a true positive is any suggestion whose span overlaps an expected error; clean items have no expected errors, so every flag on them is a false positive._

### Overall by config

| Config | Model | Items | TP | FP | FN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| rules | n/a | 200 | 20 | 1 | 97 | 95.2% | 17.1% | 29.0% |
| rules-lt | n/a | 200 | 67 | 12 | 50 | 84.8% | 57.3% | 68.4% |
| full | claude-haiku-5-5 | 200 | 103 | 12 | 14 | 89.6% | 88.0% | 88.8% |

### By V2 category (TP / FP / FN · precision · recall · F1)

| Config | Category | Items | TP | FP | FN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| rules | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules | grammar agreement | 11 | 2 | 0 | 9 | 100.0% | 18.2% | 30.8% |
| rules | tense | 10 | 0 | 0 | 10 | 100.0% | 0.0% | 0.0% |
| rules | punctuation | 10 | 1 | 0 | 9 | 100.0% | 10.0% | 18.2% |
| rules | apostrophes | 10 | 0 | 0 | 10 | 100.0% | 0.0% | 0.0% |
| rules | homophones | 12 | 0 | 0 | 12 | 100.0% | 0.0% | 0.0% |
| rules | articles | 10 | 0 | 1 | 10 | 0.0% | 0.0% | 0.0% |
| rules | word choice | 11 | 0 | 0 | 11 | 100.0% | 0.0% | 0.0% |
| rules | runon fragment | 9 | 1 | 0 | 8 | 100.0% | 11.1% | 20.0% |
| rules | capitalization | 10 | 1 | 0 | 9 | 100.0% | 10.0% | 18.2% |
| rules | clarity wordiness | 12 | 3 | 0 | 9 | 100.0% | 25.0% | 40.0% |
| rules-lt | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| rules-lt | grammar agreement | 11 | 7 | 0 | 4 | 100.0% | 63.6% | 77.8% |
| rules-lt | tense | 10 | 4 | 0 | 6 | 100.0% | 40.0% | 57.1% |
| rules-lt | punctuation | 10 | 3 | 3 | 7 | 50.0% | 30.0% | 37.5% |
| rules-lt | apostrophes | 10 | 7 | 0 | 3 | 100.0% | 70.0% | 82.4% |
| rules-lt | homophones | 12 | 9 | 0 | 3 | 100.0% | 75.0% | 85.7% |
| rules-lt | articles | 10 | 8 | 1 | 2 | 88.9% | 80.0% | 84.2% |
| rules-lt | word choice | 11 | 1 | 0 | 10 | 100.0% | 9.1% | 16.7% |
| rules-lt | runon fragment | 9 | 1 | 3 | 8 | 25.0% | 11.1% | 15.4% |
| rules-lt | capitalization | 10 | 7 | 0 | 3 | 100.0% | 70.0% | 82.4% |
| rules-lt | clarity wordiness | 12 | 8 | 0 | 4 | 100.0% | 66.7% | 80.0% |
| full | spelling | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | grammar agreement | 11 | 11 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | tense | 10 | 9 | 0 | 1 | 100.0% | 90.0% | 94.7% |
| full | punctuation | 10 | 8 | 3 | 2 | 72.7% | 80.0% | 76.2% |
| full | apostrophes | 10 | 10 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | homophones | 12 | 12 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | articles | 10 | 9 | 1 | 1 | 90.0% | 90.0% | 90.0% |
| full | word choice | 11 | 11 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| full | runon fragment | 9 | 5 | 3 | 4 | 62.5% | 55.6% | 58.8% |
| full | capitalization | 10 | 8 | 0 | 2 | 100.0% | 80.0% | 88.9% |
| full | clarity wordiness | 12 | 8 | 0 | 4 | 100.0% | 66.7% | 80.0% |

### Offset validity and clean controls

| Config | Suggestions | Offset valid | Clean items | Clean flagged | False-flag rate | Clean FPs |
|---|---:|---:|---:|---:|---:|---:|
| rules | 21 | 100.0% | 83 | 0 | 0.0% | 0 |
| rules-lt | 79 | 100.0% | 83 | 4 | 4.8% | 5 |
| full | 116 | 100.0% | 83 | 4 | 4.8% | 5 |

### Latency per item (ms, measured with performance.now())

| Config | p50 | p95 | mean | Item errors |
|---|---:|---:|---:|---:|
| rules | 0.1 | 0.2 | 0.2 | 0 |
| rules-lt | 8.6 | 32.5 | 54.9 | 0 |
| full | 2770.1 | 4511.7 | 2898.5 | 0 |

<!-- Held-out v2 section ends. Configs: rules = runStyleRules only; rules-lt = local rules + LocalLanguageTool; full = rules + LocalLanguageTool + local AI seam (claude-haiku-5-5), merged with mergeAndRankSuggestions. AI/LT are accessed through the local model seam only; no external model calls. -->
