# Local AI-writing detection (v2)

The engine exposes a **local, transparent, calibrated** signal that estimates
how much a piece of text resembles stereotypical AI-generated prose. It is
computed entirely in-process from the text itself — no model call, no network,
no SDK, no telemetry. It is deterministic and synchronous.

> **Heuristic signal — not proof of AI authorship. Deep scan fuses a local
> model judge.**

v2 (2026-11-18) replaces the original six-signal heuristic with 21 tuned
features and a calibrated logistic fusion. The v1 record lives in git history
and `docs/STATUS-engine.md`; the frozen contract did not change.

## Result shape

`detectAiWriting(text)` returns an `AiWritingResult`:

- `label`: `"low" | "medium" | "high"` (thresholds on `likelihood`: < 0.4,
  < 0.7, otherwise high).
- `likelihood`: a calibrated probability in `[0.01, 0.97]` — tuned so that the
  number behaves like a probability on the eval corpus, not a raw score.
- `evidence`: up to six `{ id, label, detail, weight }` entries, most
  influential first. Positive weights push the verdict towards AI; negative
  weights pull it towards human. Every entry names what was measured.
- `summary`: a short, hedged description of the outcome.
- `disclaimer`: always exactly
  `"Heuristic signal — not proof of AI authorship. Deep scan fuses a local model judge."`
- `sentences?`: **v2, additive** — the most suspect sentences (max 4) as
  `{ start, end, text, score, note }` with char spans into the original text
  and a concrete note ("model-favourite vocabulary + stock opener"). Only
  computed for texts with ≥ 60 words and ≥ 4 sentences; a sentence must reach
  0.45 suspicion on its own to be listed. Contractions and first person
  subtract from a sentence's score.
- `confidence?`: **v2, additive** — `"low" | "medium" | "high"`, driven by how
  much text the verdict rests on (fewer than 60 words is always `"low"`).

Text with fewer than **30 words** returns the neutral baseline: `label:
"low"`, `likelihood: 0`, no evidence, and a summary that says there is too
little text to judge. All numeric outputs are finite (NaN/Infinity inputs are
clamped).

## The 21 features

Each feature is normalized to a bounded 0..1 intensity, then fused with a
tuned weight (`DETECTOR_WEIGHTS` in `detector.ts`). Positive (AI-direction)
features add; human markers subtract. Two retained features
(`uniform-sentences`, `fragments`) carry weight 0 after tuning — they stayed
for evidence and continuity, not for scoring. The exact phrase lists and
thresholds live in one auditable place, `packages/engine/src/ai-detection/features.ts`.

| id | Feature | Direction |
| --- | --- | --- |
| `uniform-sentences` | Sentence lengths tightly clustered (extreme smoothness over ≥ 6 sentences, ≥ 90 words) | positive (weight 0) |
| `uniform-paragraphs` | All paragraphs the same shape | positive |
| `connector-openers` | Sentences opening with "Furthermore", "Moreover", "In conclusion", … | positive |
| `ai-cliches` | Overused model vocabulary ("delve", "pivotal", "in today's world", …) per 100 words | positive |
| `email-cliches` | Boilerplate professional phrases ("I hope this email finds you well", …) | positive |
| `contrast-frames` | Rhetorical pivots ("isn't just about…", "what sets it apart") | positive |
| `punch-phrases` | Listicle/copywriting punch ("Pro tip", "the bottom line", …) | positive |
| `colon-density` | Ceremonial colons **and** semicolons stacked in one text | positive |
| `triad-cadence` | Tidy "X, Y, and Z" / "not only … but also" rhythm over ≥ 6 sentences | positive |
| `em-dashes` | Typed em/en dashes per 1000 characters (supporting evidence only) | positive |
| `impersonal-immaculate` | No contractions, no typos, no slang, no first person, ≥ 80 words | positive |
| `hedging` | Dense qualifier rate (perhaps, might, generally) | positive |
| `abstract-generics` | Vague claims ("many people", "plays a role") instead of specifics | positive |
| `opener-repetition` | Three-plus sentences starting with the same word | positive |
| `clause-uniformity` | Near-identical comma/clause pattern in every sentence | positive |
| `phrase-repetition` | Content 4-grams reused across three or more sentences | positive |
| `burstiness` | Sentence lengths vary wildly (high CV) | negative (human) |
| `contractions` | don't, it's, we're | negative (human) |
| `typos` | Typos, stray lowercase starts, double spaces, doubled words | negative (human) |
| `slang` | gonna, tbh, emoji | negative (human) |
| `fragments` | Very short sentences mixed with long ones | negative (human, weight 0) |

## Calibration and the frozen gate

The logistic fusion (`bias −0.55`, `slope 3.2`) was tuned by coordinate
ascent on the **tuning split** of `evals/ai-detect/` with floors on the human
protectors (typos, slang, contractions, burstiness) and a false-positive cap
— precision of the human reading outranks recall. The **frozen split**
(documented in `evals/ai-detect/README.md`) gates regression in
`tests/ai-detect-quality.test.ts`:

- human FPR @ 0.7 = 0 (no human text is ever called "high")
- human FPR @ 0.5 ≤ 5%
- recall @ 0.4 ≥ 45%
- AUC ≥ 0.9

Measured on the frozen split: **84.1% accuracy, AUC 0.946, human FPR 0.0% at
every band**. The corpus is 90 local-model AI items (haiku/flash/opus, ordinary
asks including short answers), 50 hand-authored human texts stressing formal,
academic, em-dash-heavy and non-native writing, plus the 44 existing negative
controls — with a deterministic 60/40 tuning/frozen split. Tuning scripts live
in `evals/ai-detect/` (`tune.ts`, `run.ts`, `diagnose.ts`, `inspect.ts`).

## Deep scan: POST /ai-scan

`POST /ai-scan` with `{ "text": string }` fuses the heuristic with a **model
judge** — the recall engine. Clean, marker-free AI text defeats any surface
heuristic (including GPTZero's burstiness heuristics), while a local model
judging the actual writing catches it.

- Below 30 words the response is `{ verdict, local }` — the pure heuristic.
- Otherwise the judge (the engine's fast model, quality `fast`) reads the
  text plus the local evidence as one input, and answers a small JSON
  verdict (`aiLikely` 0–100 plus short reasons), with one strict retry.
- Fusion is length-adaptive: the judge weighs 0.35 under 60 words (models
  overflag short human writing — GPTZero's best-known failure mode), 0.55
  under 120, 0.65 beyond. The judge's reasons lead the verdict's evidence,
  shown verbatim.
- Model unreachable or non-JSON after the retry → `{ verdict: local, local,
  offline: true }`. The local reading always stands.

Measured on the frozen split with live models: **accuracy 87.8%, recall 63%,
human FPR 0.0% — zero false accusations; misses are polished casual AI that
genuinely reads human** (documented honestly in `evals/ai-detect/README.md`).

## Humanize: the fix-it companion

`/rewrite` gains an eleventh mode, `"humanize"` — the fix-it companion for a
high signal: vary the rhythm, restore contractions and concrete specifics,
strip model cadence. It is a normal rewrite mode (same streaming contract);
the side panel offers it as "Make it read human" whenever the local label is
not `low`.

## Additive contract

- `CheckResponse.aiWriting?` and `CheckFastResponse.aiWriting?` keep their
  v1 shape and gained two optional fields (`sentences?`, `confidence?`).
  JSON is tolerant of additional properties; clients that ignore them see the
  frozen contract unchanged.
- `/ai-scan` is a new endpoint; no existing endpoint changed status codes
  or required fields.

## Limits

- **Not an authorship proof.** The score is calibrated but not certainty.
  Human writing can score high and AI-assisted writing can score low. The
  disclaimer ships with the result and must be surfaced wherever the signal
  is shown.
- **Short text.** Below 30 words any verdict would be noise; the check says
  so instead of guessing.
- **Edited and humanized text.** Light editing moves the number
  substantially. Humanized AI and careful human writing genuinely overlap;
  the deep scan's mid-range answers are honest, not a bug.
- **Domain sensitivity.** Formal human prose can look "immaculate" and
  casual AI can look messy. Treat every output as one transparent hint,
  never as a gate, verdict, or basis for a consequential decision about a
  writer.

## Computing it locally

No setup, no external dependency:

```ts
import { detectAiWriting } from "./ai-detection/index.js";

const result = detectAiWriting(text);
console.log(result.label, result.likelihood, result.evidence, result.sentences);
```

The same function serves `/check`, `/check/fast` and the local half of
`/ai-scan`, so a direct local call is identical to the HTTP field. The unit
tests in `packages/engine/src/ai-detection/detect.test.ts` pin the behavioural
contract (informal vs. formulaic text, short/empty input, finite bounded
output, determinism, the exact disclaimer, no certainty language); the frozen
quality numbers are pinned by `tests/ai-detect-quality.test.ts` and the
`/ai-scan` HTTP shape by `tests/contract.test.ts`.
