# `@quill/core/ai-detection`

A **local, explainable, surface-feature signal** about how "AI-written" a
passage reads. It is deliberately **not** a classifier and never a claim about
authorship.

- 100% local, synchronous and deterministic.
- No model, no SDK, no network, no telemetry, no storage.
- Pure functions: the input string is only ever read.
- Every number is clamped; `NaN` / `Infinity` can never escape.

## API

```ts
import { detectAiWriting } from '@quill/core/ai-detection';

const result = detectAiWriting(text);
// {
//   label: 'low' | 'medium' | 'high',
//   likelihood: number,       // 0..1, always finite
//   evidence: AiWritingEvidence[],
//   summary: string,          // one plain sentence
//   disclaimer: string        // "Heuristic only — not proof of AI authorship."
// }
```

Types (`AiWritingResult`, `AiWritingEvidence`, `AiWritingLabel`) come from
`@quill/core` and are re-exported through the shared contract in
`packages/core/src/types.ts`.

### Labels

| Likelihood | Label    |
| ---------- | -------- |
| `< 0.35`   | `low`    |
| `< 0.65`   | `medium` |
| `>= 0.65`  | `high`   |

Empty text, whitespace-only text and anything under **20 words** return the
finite zero case: label `low`, likelihood `0`, empty evidence.

## How the number is computed

The likelihood starts at a conservative baseline of `0.30`. Each signal that
actually fires contributes one `AiWritingEvidence` with a signed `weight` in
`[-1, 1]`. The likelihood is `clamp01(baseline + sum(weights))`. There is no
hidden state and no learned parameter — every point comes from one of the
transparent signals below.

### Positive signals (nudge the likelihood up)

| Evidence `id`                    | What it observes                                                                                                                                                        | Max weight |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `uniform-sentence-length`        | Very even sentence lengths (coefficient of variation `< 0.25`) — low burstiness.                                                                                        | `+0.12`    |
| `low-lexical-diversity`          | Few distinct words relative to total words (type-token ratio `< 0.45`).                                                                                                 | `+0.10`    |
| `repeated-sentence-openers`      | Several sentences beginning with the same word.                                                                                                                         | `+0.08`    |
| `formulaic-discourse-markers`    | Formal connectives such as "Furthermore", "Moreover", "In conclusion", "It is important to note", "Additionally". Each matched marker is quoted verbatim in the detail. | `+0.30`    |
| `hedging-boilerplate`            | Stock hedges and clichés such as "it should be noted", "needless to say", "plays a pivotal role".                                                                       | `+0.18`    |
| `long-sentences-low-punctuation` | Long average sentences (`> 24` words) with very little punctuation variety.                                                                                             | `+0.10`    |

### Negative signals (nudge the likelihood down)

| Evidence `id`            | What it observes                                                 | Min weight |
| ------------------------ | ---------------------------------------------------------------- | ---------- |
| `contractions`           | Conversational contractions such as "don't", "it's", "we're".    | `-0.18`    |
| `first-second-person`    | Direct "I" / "we" / "you" wording.                               | `-0.15`    |
| `short-punchy-sentences` | Two or more very short sentences, or a high length variation.    | `-0.10`    |
| `informal-typos-slang`   | Slang ("lol", "gonna", "tbh") and stretched spellings ("soooo"). | `-0.18`    |

Signal weights are capped individually so no single feature can dominate. The
`detail` field is a plain-English sentence describing exactly what was seen;
the matched words and phrases are included verbatim.

## Exported pure helpers

`detectAiWriting` is the only API consumers need, but the building blocks are
exported too for tests and reuse:

- `collectAiWritingEvidence(text)` — the fired signals, in a stable order.
- `computeLikelihood(evidence)` — the clamped `[0, 1]` score.
- `classifyLikelihood(likelihood)` — the three-band label.
- `tokenizeWords`, `splitSentences`, `findPhraseMatches` — deterministic text helpers.
- `clamp01`, `clampWeight` — numeric sanitising helpers.
- `AI_WRITING_DISCLAIMER` — the exact disclaimer string.

## What this can and cannot do

It can summarise a handful of easily explained surface habits — rhythm,
repetition, formal connectives, hedging and their casual opposites — and show
the user exactly which observations moved a score. That makes it useful as a
_writing-style mirror_: a high reading usually means the prose is unusually
even, formal and formulaic, and a low reading usually means it is conversational
and varied.

It cannot determine who or what wrote a passage. Skilled humans write
formulaic prose; models can be prompted to write messy, personal, slangy prose.
Short texts are ignored entirely, and non-English or unusual text supplies very
little evidence. The number is a heuristic nudge, not evidence of authorship —
hence the mandatory disclaimer returned with every result.

## Tests

`detect.test.ts` (vitest) covers the short-circuit case, informal vs. formulaic
samples, named markers, evidence integrity, clamping / finiteness for weird
inputs, determinism, input immutability, the exact disclaimer and the exported
helpers.
