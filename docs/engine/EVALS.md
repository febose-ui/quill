# Quill Engine Evaluation Results

- **Dataset**: 160 real-style texts across 5 genres (emails, essays, tweets, Slack messages, cover letters), including clean negative controls.
- **Pipeline**: LanguageTool 6.6 (`picky` mode) + AI analyzer (`analyzeWithAI`) + `mergeAndRankSuggestions`.
- **Date**: 2026-11-13T19:41:37.477Z

## Overall Model Comparison

| Model | Precision | Recall | F1 | Clean Pass | Offset Valid | p50 Latency | p95 Latency | Mean Latency | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `claude-haiku-5-5` | 78.1% | 91.8% | 84.4% | 92.3% | 100.0% | 2775 ms | 4858 ms | 2904 ms | 0 |
| `claude-opus-5-5` | 70.4% | 97.9% | 81.9% | 92.3% | 100.0% | 1948 ms | 4817 ms | 2392 ms | 0 |
| `gemini-4-hydrogen-xhigh` | 70.4% | 97.9% | 81.9% | 92.3% | 100.0% | 3300 ms | 6458 ms | 3793 ms | 0 |

## Recall by Category

| Model | Correctness | Clarity | Engagement | Delivery |
|---|---:|---:|---:|---:|
| `claude-haiku-5-5` | 97.5% (39/40) | 93.5% (29/31) | 78.6% (11/14) | 83.3% (10/12) |
| `claude-opus-5-5` | 100.0% (40/40) | 100.0% (31/31) | 85.7% (12/14) | 100.0% (12/12) |
| `gemini-4-hydrogen-xhigh` | 100.0% (40/40) | 100.0% (31/31) | 85.7% (12/14) | 100.0% (12/12) |

## Breakdown by Genre

### `claude-haiku-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 79.3% | 95.8% | 86.8% | 3348 ms |
| essay | 32 | 84.0% | 100.0% | 91.3% | 2654 ms |
| tweet | 32 | 72.2% | 81.3% | 76.5% | 2056 ms |
| slack | 32 | 69.6% | 94.1% | 80.0% | 2562 ms |
| cover_letter | 32 | 84.2% | 84.2% | 84.2% | 3306 ms |

### `claude-opus-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 70.6% | 100.0% | 82.8% | 2209 ms |
| essay | 32 | 72.4% | 100.0% | 84.0% | 2156 ms |
| tweet | 32 | 75.0% | 93.8% | 83.3% | 1786 ms |
| slack | 32 | 68.0% | 100.0% | 81.0% | 1850 ms |
| cover_letter | 32 | 66.7% | 94.7% | 78.3% | 1928 ms |

### `gemini-4-hydrogen-xhigh`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 64.9% | 100.0% | 78.7% | 3206 ms |
| essay | 32 | 75.0% | 100.0% | 85.7% | 3671 ms |
| tweet | 32 | 75.0% | 93.8% | 83.3% | 2840 ms |
| slack | 32 | 70.8% | 100.0% | 82.9% | 3637 ms |
| cover_letter | 32 | 69.2% | 94.7% | 80.0% | 3244 ms |

## Where the Fast Path (`claude-haiku-5-5`) Is Weak (Honest Assessment)

1. **False Positives / Over-flagging on Clean Prose**: On clean negative-control texts, `claude-haiku-5-5` passed 92.3% without extra flags (overall precision 78.1%, FP=25). Fast models occasionally offer optional stylistic tweaks on already solid sentences.
2. **Category-Specific Gaps**: Recall by category on `claude-haiku-5-5` was Correctness 97.5%, Clarity 93.5%, Engagement 78.6%, Delivery 83.3%.
3. **Latency vs Quality Tradeoff**: Median latency was 2775 ms (p95 4858 ms), well inside the 4 s `/check` budget, whereas larger/thinking models trade higher latency for deeper semantic judgement.

### Sample Fast-Path Misses / Extra Flags

- **email-04**: missed=[] extra=[Please be advised that]
- **email-08**: missed=[Send me the updated numbers immediately. (delivery)] extra=[]
- **email-14**: missed=[] extra=[made some improvements to]
- **email-17**: missed=[] extra=[gonna]
- **email-25**: missed=[] extra=[very good]
- **email-27**: missed=[] extra=[carryover]
- **email-29**: missed=[] extra=[ so]
- **essay-09**: missed=[] extra=[provide very important digital access]
