# Quill Engine Evaluation Results

- **Dataset**: 160 real-style texts across 5 genres (emails, essays, tweets, Slack messages, cover letters), including clean negative controls.
- **Pipeline**: LanguageTool 6.6 (`picky` mode) + AI analyzer (`analyzeWithAI`) + `mergeAndRankSuggestions`.
- **Date**: 2026-11-13T20:06:00.199Z

## Overall Model Comparison

| Model | Precision | Recall | F1 | Clean Pass | Offset Valid | p50 Latency | p95 Latency | Mean Latency | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `claude-haiku-5-5` | 78.6% | 94.8% | 86.0% | 92.3% | 100.0% | 2876 ms | 5091 ms | 3105 ms | 0 |
| `claude-opus-5-5` | 70.9% | 97.9% | 82.3% | 92.3% | 100.0% | 1962 ms | 4365 ms | 2401 ms | 0 |
| `gemini-4-hydrogen-xhigh` | 73.1% | 97.9% | 83.7% | 93.8% | 100.0% | 3774 ms | 6463 ms | 4086 ms | 0 |

## Recall by Category

| Model | Correctness | Clarity | Engagement | Delivery |
|---|---:|---:|---:|---:|
| `claude-haiku-5-5` | 97.5% (39/40) | 96.8% (30/31) | 78.6% (11/14) | 100.0% (12/12) |
| `claude-opus-5-5` | 100.0% (40/40) | 100.0% (31/31) | 85.7% (12/14) | 100.0% (12/12) |
| `gemini-4-hydrogen-xhigh` | 100.0% (40/40) | 100.0% (31/31) | 85.7% (12/14) | 100.0% (12/12) |

## Breakdown by Genre

### `claude-haiku-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 80.0% | 100.0% | 88.9% | 3273 ms |
| essay | 32 | 84.0% | 100.0% | 91.3% | 2886 ms |
| tweet | 32 | 68.4% | 81.3% | 74.3% | 2444 ms |
| slack | 32 | 77.3% | 100.0% | 87.2% | 3069 ms |
| cover_letter | 32 | 81.0% | 89.5% | 85.0% | 2876 ms |

### `claude-opus-5-5`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 70.6% | 100.0% | 82.8% | 2334 ms |
| essay | 32 | 72.4% | 100.0% | 84.0% | 2361 ms |
| tweet | 32 | 71.4% | 93.8% | 81.1% | 1864 ms |
| slack | 32 | 73.9% | 100.0% | 85.0% | 1868 ms |
| cover_letter | 32 | 66.7% | 94.7% | 78.3% | 1871 ms |

### `gemini-4-hydrogen-xhigh`

| Genre | Count | Precision | Recall | F1 | p50 Latency |
|---|---:|---:|---:|---:|---:|
| email | 32 | 70.6% | 100.0% | 82.8% | 3749 ms |
| essay | 32 | 75.0% | 100.0% | 85.7% | 3640 ms |
| tweet | 32 | 75.0% | 93.8% | 83.3% | 4057 ms |
| slack | 32 | 77.3% | 100.0% | 87.2% | 3650 ms |
| cover_letter | 32 | 69.2% | 94.7% | 80.0% | 3756 ms |

## Where the Fast Path (`claude-haiku-5-5`) Is Weak (Honest Assessment)

1. **False Positives / Over-flagging on Clean Prose**: On clean negative-control texts, `claude-haiku-5-5` passed 92.3% without extra flags (overall precision 78.6%, FP=25). Fast models occasionally offer optional stylistic tweaks on already solid sentences.
2. **Category-Specific Gaps**: Recall by category on `claude-haiku-5-5` was Correctness 97.5%, Clarity 96.8%, Engagement 78.6%, Delivery 100.0%.
3. **Latency vs Quality Tradeoff**: Median latency was 2876 ms (p95 5091 ms), well inside the 4 s `/check` budget, whereas larger/thinking models trade higher latency for deeper semantic judgement.

### Sample Fast-Path Misses / Extra Flags

- **email-04**: missed=[] extra=[Please be advised that]
- **email-08**: missed=[] extra=[This is completely unacceptable.]
- **email-17**: missed=[] extra=[gonna]
- **email-25**: missed=[] extra=[a very good first impression]
- **email-29**: missed=[] extra=[ so]
- **email-31**: missed=[] extra=[look at]
- **essay-09**: missed=[] extra=[very important digital access]
- **essay-30**: missed=[] extra=[qubits, decohere]
