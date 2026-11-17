# Local AI-writing signal

The engine exposes an **additive, local, heuristic** signal that estimates how
much a piece of text resembles stereotypical AI-generated prose on the surface.
It is computed entirely in-process from the text itself — no model, no network
call, no SDK, and no telemetry. It is deterministic and synchronous.

> **Heuristic only — not proof of AI authorship.**

## What it measures

The signal looks at *surface style*, not meaning or origin. It produces a
`AiWritingResult` with:

- `label`: `"low" | "medium" | "high"` (thresholds on `likelihood`: < 0.4,
  < 0.7, otherwise high).
- `likelihood`: a finite number in `[0, 1]`. This is a heuristic score, **not**
  a probability that a model wrote the text.
- `evidence`: an array of `{ id, label, detail, weight }` entries. Positive
  weights push the score up (more AI-like); negative weights push it down
  (more casually human).
- `summary`: a short, hedged description of the outcome.
- `disclaimer`: always exactly `"Heuristic only — not proof of AI authorship."`

Text with fewer than 20 words returns the neutral baseline: `label: "low"`,
`likelihood: 0`, and no evidence. All numeric outputs are finite (NaN/Infinity
inputs are clamped).

## Signals

Each signal is normalized to a bounded intensity and contributes a transparent
weight to a raw score. The raw score is mapped to a likelihood with
`clamp(0.3 + raw / 2.5, 0, 1)` and then labelled.

| `id` | Signal | Direction |
| --- | --- | --- |
| `sentence-uniformity` | Low coefficient of variation in words-per-sentence (only with ≥ 4 sentences, to avoid false positives on short text) | positive |
| `formulaic-transitions` | Density of formulaic discourse transitions (e.g. "furthermore", "in conclusion") relative to sentence count | positive |
| `hedging` | Density of hedging/qualifying terms (e.g. "may", "might", "generally") relative to sentence count | positive |
| `lexical-uniformity` | Low type-token ratio (limited vocabulary variety) | positive |
| `contractions` | Use of contractions ("don't", "it's", …) | negative |
| `slang-typos` | Informal markers and common typos ("gonna", "lol", "teh", …) | negative |

Weights and the exact phrase lists live in one place, in
`packages/engine/src/ai-detection/detector.ts`, so the behaviour is auditable.
The design intentionally avoids opaque features: every evidence entry says what
was measured and how much it moved the score.

## Limits

- **Not an authorship proof.** The score is a stylistic resemblance heuristic.
  Human writing can score high and AI-assisted writing can score low. The
  disclaimer is part of the result and must be surfaced wherever the signal is
  shown.
- **Easily fooled by short text.** Below 20 words the signal deliberately
  returns the neutral baseline. Very short snippets carry little information.
- **Easily fooled by edited text.** Light editing (adding a contraction, a typo,
  or varying sentence lengths) can move the score substantially. It is not a
  robust classifier and should not be used as a gate, detection verdict, or
  basis for any consequential decision about a writer.
- **Length and domain sensitivity.** Type-token ratio naturally falls for long
  texts, and formal human prose can look "formulaic". Treat the result as one
  weak hint among many, never as a conclusion.
- **No certainty language.** Results are phrased with hedging ("few/some/
  several signals") and never assert that a person or model authored text.

## Additive contract field

The signal is exposed as an **optional, additive** field on two existing
response types in `packages/engine/src/types.ts`:

- `CheckResponse.aiWriting?: AiWritingResult`
- `CheckFastResponse.aiWriting?: AiWritingResult`

No required field changed, no status code changed, and no endpoint was added.
`/check` and `/check/fast` now include `aiWriting: detectAiWriting(text)` in
their JSON bodies. Clients that ignore the extra field see the frozen contract
unchanged; JSON is inherently tolerant of additional properties.

The `AiWritingResult` type is defined locally in the AI-detection module and
re-exported from its `index.ts`. `types.ts` imports it with a type-only import
from that module; the detection module never imports `types.ts`, so no import
cycle is introduced.

## Computing it locally

There is no setup step and no external dependency. From engine code:

```ts
import { detectAiWriting } from "./ai-detection/index.js";

const result = detectAiWriting(text);
console.log(result.label, result.likelihood, result.evidence);
```

The same function is called by the HTTP engine when serving `/check` and
`/check/fast`, so the response field is identical to a direct local call. The
unit tests in `packages/engine/src/ai-detection/detect.test.ts` cover the
behavioural contract (informal vs. formulaic text, short/empty input, finite
bounded output, clamping, determinism, exact disclaimer, and absence of any
model references).
