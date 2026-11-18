/**
 * Quill's local AI-writing detector, v2.
 *
 * GPTZero-class detectors lean on model perplexity plus burstiness. Quill's is
 * transparent and deterministic: 17 surface features (sentence/paragraph
 * uniformity, connector openers, model-favourite vocabulary, triad cadence,
 * em-dashes, hedges, flawless register, abstract phrasing, recycled
 * n-grams — against human noise: burstiness, contractions, typos, slang,
 * fragments) are fused by a tuned logistic scorer. The output is a calibrated
 * probability with signed, human-readable evidence and the most suspect
 * sentences with their spans. Optional deep scan (see deep.ts) blends a model
 * judge on top; this module alone stays synchronous and free.
 *
 * Calibration and thresholds are tuned on evals/ai-detect (tuning split) and
 * gated on its frozen split — see evals/ai-detect/README.md for the measured
 * quality numbers and the honest limits.
 */
import {
  AI_CLICHES,
  CONNECTOR_OPENERS,
  HEDGES,
  buildFeatureContext,
  type FeatureContext,
  type FeatureScore,
  AI_DIRECTION_FEATURES,
  HUMAN_DIRECTION_FEATURES,
} from "./features.js";

/** Exact, user-facing disclaimer. Kept in one place so it cannot drift. */
export const AI_WRITING_DISCLAIMER =
  "Heuristic signal — not proof of AI authorship. Deep scan fuses a local model judge.";

export type AiWritingEvidence = {
  /** Stable machine-readable identifier for the signal. */
  id: string;
  /** Short human-readable name for the signal. */
  label: string;
  /** Transparent description of what was measured. */
  detail: string;
  /** Signed contribution to the score (positive = more AI-like). */
  weight: number;
};

/** One sentence that contributes strongly to the overall signal. */
export type AiWritingSentence = {
  start: number;
  end: number;
  text: string;
  /** 0..1 — how much this sentence alone looks machine-written. */
  score: number;
  note: string;
};

export type AiWritingResult = {
  label: "low" | "medium" | "high";
  /** Calibrated heuristic probability in [0, 1]. Not proof of authorship. */
  likelihood: number;
  evidence: AiWritingEvidence[];
  summary: string;
  disclaimer: string;
  /** Additive (v2): the sentences contributing most to the signal. */
  sentences?: AiWritingSentence[];
  /** Additive (v2): how much text the verdict rests on. */
  confidence?: "low" | "medium" | "high";
};

// -------------------------------------------------------------- tuned weights

/**
 * Logistic fusion. Tuned by evals/ai-detect/tune.ts on the tuning split;
 * the frozen split gates regression (tests/ai-detect-quality.test.ts).
 * Positive ids push towards AI; human ids subtract.
 */
export const DETECTOR_WEIGHTS: Record<string, number> = {
  "uniform-sentences": 0,
  "uniform-paragraphs": 1.6,
  "connector-openers": 1.6,
  "ai-cliches": 1.2,
  "email-cliches": 1.6,
  "contrast-frames": 1.6,
  "punch-phrases": 1.05,
  "colon-density": 1.3,
  "triad-cadence": 0.45,
  "em-dashes": 1,
  "impersonal-immaculate": 1.6,
  hedging: 0.3,
  "abstract-generics": 0.45,
  "opener-repetition": 0.6,
  "clause-uniformity": 0.3,
  "phrase-repetition": 0.4,
  burstiness: 0.9,
  contractions: 0.4,
  typos: 0.8,
  slang: 0.9,
  fragments: 0,
};

/** Prior towards human: weak stray features must not flip a verdict. */
export const DETECTOR_BIAS = -0.55;
/** Logistic slope. Calibrated so 0.5 lands between clear human and clear AI corpora. */
export const DETECTOR_SLOPE = 3.2;

export const LOW_MAX = 0.4;
export const MEDIUM_MAX = 0.7;

/** Below this word count any verdict would be noise. */
export const MIN_WORDS = 30;

const clamp = (v: number, min = 0, max = 1) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

function round(v: number, places = 2): number {
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

// -------------------------------------------------------------- scoring core

export type ScoreParts = {
  ctx: FeatureContext;
  /** Positive (AI-direction) feature scores. */
  ai: FeatureScore[];
  /** Negative (human-direction) feature scores. */
  human: FeatureScore[];
  /** Signed weighted sum before the logistic. */
  net: number;
};

/** Extract every feature and produce the signed weighted sum. */
export function scoreParts(text: string): ScoreParts | null {
  const ctx = buildFeatureContext(text);
  if (ctx.wordCount < MIN_WORDS) return null;

  const ai: FeatureScore[] = [];
  for (const feature of AI_DIRECTION_FEATURES) {
    const s = feature(ctx);
    if (s) ai.push(s);
  }
  const human: FeatureScore[] = [];
  for (const feature of HUMAN_DIRECTION_FEATURES) {
    const s = feature(ctx);
    if (s) human.push(s);
  }

  let net = DETECTOR_BIAS;
  for (const s of ai) net += (DETECTOR_WEIGHTS[s.id] ?? 0.5) * s.value;
  for (const s of human) net -= (DETECTOR_WEIGHTS[s.id] ?? 0.5) * s.value;
  return { ctx, ai, human, net };
}

// -------------------------------------------------------------- sentences

/**
 * Per-sentence suspicion (0..1) with a note naming the reason. Only sentences
 * with a concrete trigger are returned.
 */
export function suspectSentences(ctx: FeatureContext): AiWritingSentence[] {
  if (ctx.wordCount < 60 || ctx.sentences.length < 4) return [];
  const meanLen =
    ctx.sentenceWordCounts.reduce((a, b) => a + b, 0) /
    Math.max(1, ctx.sentenceWordCounts.length);

  const out: AiWritingSentence[] = [];
  for (const s of ctx.sentences) {
    const lower = s.text.toLowerCase();
    const words = s.text.match(/[\p{L}\p{N}']+/gu) ?? [];
    if (words.length < 4) continue;
    let score = 0;
    const reasons: string[] = [];

    let clicheHits = 0;
    for (const c of AI_CLICHES) {
      if (lower.includes(c)) clicheHits++;
    }
    if (clicheHits > 0) {
      score += Math.min(0.5, 0.3 * clicheHits);
      reasons.push("model-favourite vocabulary");
    }

    const first = words[0]?.toLowerCase() ?? "";
    if (CONNECTOR_OPENERS.some((c) => first === c || first === `${c},`)) {
      score += 0.2;
      reasons.push("stock opener");
    }

    if (/\bnot only\b/i.test(s.text) || /, and /i.test(s.text)) {
      score += 0.12;
      reasons.push("tidy cadence");
    }

    const hedges = HEDGES.filter((h) => lower.includes(h)).length;
    if (hedges >= 2) {
      score += 0.12;
      reasons.push("stacked hedges");
    }

    if (/[—–]/.test(s.text)) {
      score += 0.15;
      reasons.push("em-dash");
    }

    if (
      Math.abs(words.length - meanLen) <= Math.max(2, meanLen * 0.12) &&
      meanLen >= 10
    ) {
      score += 0.1;
      reasons.push("textbook-length sentence");
    }

    if (/[\p{L}'’]+n't\b/iu.test(s.text)) score -= 0.25;
    if (/\bi\b/.test(s.text)) score -= 0.15;

    score = clamp(score);
    if (score >= 0.45 && reasons.length > 0) {
      out.push({ start: s.start, end: s.end, text: s.text, score: round(score), note: reasons.slice(0, 2).join(" + ") });
    }
  }

  return out.sort((a, b) => b.score - a.score).slice(0, 4);
}

// -------------------------------------------------------------- summary text

function buildSummary(
  label: AiWritingResult["label"],
  likelihood: number,
  top: { label: string; weight: number }[],
  human: FeatureScore[],
  words: number,
): string {
  const pct = Math.round(likelihood * 100);
  if (label === "low") {
    const lead = human.length > 0 ? "Reads like a person wrote it" : "No strong machine-like markers found";
    const why = human[0] ? ` — ${human[0].label.toLowerCase()} point that way` : "";
    return `${lead}${why}. AI likelihood ${pct}%.`;
  }
  const drivers = top
    .filter((t) => t.weight > 0)
    .slice(0, 2)
    .map((t) => t.label.toLowerCase());
  const driverText = drivers.length ? `: ${drivers.join(", ")}` : "";
  if (label === "medium") {
    return `Some machine-like patterns${driverText}. AI likelihood ${pct}% across ${words} words — worth a closer look.`;
  }
  return `Strong machine-written signal${driverText}. AI likelihood ${pct}% — treat as likely AI-generated unless you know otherwise.`;
}

function confidenceOf(words: number, likelihood: number): "low" | "medium" | "high" {
  if (words < 60) return "low";
  if (words < 120) return Math.abs(likelihood - 0.5) > 0.2 ? "medium" : "low";
  return Math.abs(likelihood - 0.5) > 0.15 ? "high" : "medium";
}

// -------------------------------------------------------------- entry point

function emptyResult(): AiWritingResult {
  return {
    label: "low",
    likelihood: 0,
    evidence: [],
    summary: `Too little text to judge (fewer than ${MIN_WORDS} words) — the AI check needs a few sentences to work with.`,
    disclaimer: AI_WRITING_DISCLAIMER,
  };
}

/**
 * Compute the calibrated AI-writing signal for the given text.
 * Deterministic, local, synchronous. Never claims certainty: the result is
 * a transparent probability with signed evidence.
 */
export function detectAiWriting(text: string): AiWritingResult {
  if (typeof text !== "string" || text.trim().length === 0) return emptyResult();
  const parts = scoreParts(text);
  if (!parts) return emptyResult();

  const { ctx, ai, human } = parts;
  const likelihood = round(clamp(sigmoid(DETECTOR_SLOPE * parts.net), 0.01, 0.97), 4);
  const label: AiWritingResult["label"] =
    likelihood < LOW_MAX ? "low" : likelihood < MEDIUM_MAX ? "medium" : "high";

  // Evidence: the strongest signed contributions, most influential first.
  const contributions = [
    ...ai.map((s) => ({ ...s, weight: round((DETECTOR_WEIGHTS[s.id] ?? 0.5) * s.value) })),
    ...human.map((s) => ({ ...s, weight: -round((DETECTOR_WEIGHTS[s.id] ?? 0.5) * s.value) })),
  ].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  const evidence: AiWritingEvidence[] = contributions.slice(0, 6).map((c) => ({
    id: c.id,
    label: c.label,
    detail: c.detail,
    weight: c.weight,
  }));

  const sentences = suspectSentences(ctx);
  const summary = buildSummary(label, likelihood, contributions, human, ctx.wordCount);

  return {
    label,
    likelihood,
    evidence,
    summary,
    disclaimer: AI_WRITING_DISCLAIMER,
    ...(sentences.length > 0 ? { sentences } : {}),
    confidence: confidenceOf(ctx.wordCount, likelihood),
  };
}
