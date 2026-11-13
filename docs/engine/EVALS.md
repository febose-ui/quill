# Quill Engine Evaluation Results

- **Dataset**: 160 real-style texts across 5 genres (emails, essays, tweets, Slack messages, cover letters), including clean negative controls.
- **Pipeline**: LanguageTool 6.6 (`picky` mode) + AI analyzer (`analyzeWithAI`) + `mergeAndRankSuggestions`.
- **Date**: 2026-11-13T18:31:28.318Z

## Overall Model Comparison

| Model | Precision | Recall | F1 | Clean Pass | Offset Valid | p50 Latency | p95 Latency | Mean Latency | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `claude-haiku-5-5` | 76.2% | 82.5% | 79.2% | 93.8% | 100.0% | 3041 ms | 5148 ms | 3079 ms | 0 |
| `claude-opus-5-5` | 69.9% | 97.9% | 81.5% | 92.3% | 100.0% | 2917 ms | 5790 ms | 3146 ms | 0 |
| `gemini-4-hydrogen-xhigh` | 71.5% | 95.9% | 81.9% | 93.8% | 100.0% | 3493 ms | 6812 ms | 3922 ms | 0 |

## Recall by Category

| Model | Correctness | Clarity | Engagement | Delivery |
|---|---:|---:|---:|---:|
| `claude-haiku-5-5` | 97.5% (39/40) | 80.6% (25/31) | 64.3% (9/14) | 58.3% (7/12) |
| `claude-opus-5-5` | 100.0% (40/40) | 100.0% (31/31) | 85.7% (12/14) | 100.0% (12/12) |
| `gemini-4-hydrogen-xhigh` | 100.0% (40/40) | 93.5% (29/31) | 85.7% (12/14) | 100.0% (12/12) |

## Breakdown by Genre

### `claude-haiku-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 70.0% | 87.5% | 77.8% | 3157 ms |
| essay | 32 | 81.8% | 85.7% | 83.7% | 3053 ms |
| tweet | 32 | 82.4% | 87.5% | 84.8% | 2256 ms |
| slack | 32 | 71.4% | 88.2% | 78.9% | 2971 ms |
| cover_letter | 32 | 80.0% | 63.2% | 70.6% | 3199 ms |

### `claude-opus-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 66.7% | 100.0% | 80.0% | 2758 ms |
| essay | 32 | 70.0% | 100.0% | 82.4% | 3136 ms |
| tweet | 32 | 78.9% | 93.8% | 85.7% | 2749 ms |
| slack | 32 | 68.0% | 100.0% | 81.0% | 2917 ms |
| cover_letter | 32 | 69.2% | 94.7% | 80.0% | 2838 ms |

### `gemini-4-hydrogen-xhigh`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 65.7% | 95.8% | 78.0% | 3871 ms |
| essay | 32 | 75.0% | 100.0% | 85.7% | 3913 ms |
| tweet | 32 | 83.3% | 93.8% | 88.2% | 3187 ms |
| slack | 32 | 69.6% | 94.1% | 80.0% | 3408 ms |
| cover_letter | 32 | 69.2% | 94.7% | 80.0% | 3301 ms |

## Where the Fast Path (`claude-haiku-5-5`) Is Weak (Honest Assessment)

1. **False Positives / Over-flagging on Clean Prose**: On clean negative-control texts, `claude-haiku-5-5` passed 93.8% without extra flags (overall precision 76.2%, FP=25). Fast models occasionally offer optional stylistic tweaks on already solid sentences.
2. **Category-Specific Gaps**: Recall by category on `claude-haiku-5-5` was Correctness 97.5%, Clarity 80.6%, Engagement 64.3%, Delivery 58.3%.
3. **Latency vs Quality Tradeoff**: Median latency was 3041 ms (p95 5148 ms), well inside the 4 s `/check` budget, whereas larger/thinking models trade higher latency for deeper semantic judgement.

### Sample Fast-Path Misses / Extra Flags

- **email-01**: missed=[in order to (clarity)] extra=[]
- **email-03**: missed=[just maybe (delivery)] extra=[]
- **email-04**: missed=[was signed by our legal team (clarity)] extra=[Please be advised that]
- **email-08**: missed=[] extra=[This is completely unacceptable.]
- **email-14**: missed=[] extra=[made some improvements to]
- **email-17**: missed=[] extra=[gonna, asap]
- **email-25**: missed=[] extra=[a very good first impression]
- **email-27**: missed=[] extra=[carryover]
