/**
 * Local, deterministic heuristic for "AI-written"-looking surface signals.
 *
 * This is intentionally transparent and dependency-free: no model, no network,
 * no SDK, no telemetry. It only inspects surface properties of the supplied
 * text. See docs/engine/AI_DETECTION.md for the full rationale and limits.
 */

/** Exact, user-facing disclaimer. Kept in one place so it cannot drift. */
export const AI_WRITING_DISCLAIMER = "Heuristic only — not proof of AI authorship.";

export type AiWritingEvidence = {
  /** Stable machine-readable identifier for the signal. */
  id: string;
  /** Short human-readable name for the signal. */
  label: string;
  /** Transparent description of what was measured. */
  detail: string;
  /** Signed contribution to the raw suspicion score (positive = more AI-like). */
  weight: number;
};

export type AiWritingResult = {
  label: "low" | "medium" | "high";
  /** Heuristic likelihood in [0, 1]. Not a probability of authorship. */
  likelihood: number;
  evidence: AiWritingEvidence[];
  summary: string;
  disclaimer: string;
};

// Tuning constants. Kept explicit so behaviour is auditable and reproducible.
const MIN_WORDS = 20;
const BASELINE = 0.3;
const SCALE = 2.5;
const LOW_MAX = 0.4;
const MEDIUM_MAX = 0.7;

const TRANSITIONS = [
  "furthermore",
  "moreover",
  "additionally",
  "in addition",
  "however",
  "nevertheless",
  "nonetheless",
  "consequently",
  "therefore",
  "thus",
  "in conclusion",
  "in summary",
  "to summarize",
  "overall",
  "firstly",
  "secondly",
  "finally",
  "on the other hand",
  "in contrast",
  "similarly",
  "likewise",
  "as a result",
  "it is important to note",
  "it should be noted",
] as const;

const HEDGES = [
  "perhaps",
  "possibly",
  "arguably",
  "generally",
  "typically",
  "often",
  "usually",
  "may",
  "might",
  "could",
  "seems",
  "appears",
  "suggests",
  "tends to",
  "in some cases",
  "to some extent",
  "relatively",
  "somewhat",
  "likely",
  "unlikely",
] as const;

const CONTRACTIONS = [
  "don't", "doesn't", "didn't", "can't", "won't", "isn't", "aren't",
  "wasn't", "weren't", "haven't", "hasn't", "hadn't", "shouldn't",
  "wouldn't", "couldn't", "it's", "that's", "there's", "here's",
  "i'm", "you're", "we're", "they're", "i've", "we've", "you've",
  "they've", "i'd", "we'd", "you'd", "they'd", "i'll", "we'll",
  "you'll", "they'll", "let's", "ain't",
] as const;

const INFORMAL_MARKERS = [
  "gonna", "wanna", "gotta", "yeah", "yep", "nope", "lol", "lmao",
  "idk", "tbh", "imo", "thx", "btw", "smh", "teh", "recieve",
  "definately", "seperate", "occured", "alot",
] as const;

function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Normalize curly apostrophes so contraction matching is deterministic. */
function normalizeApostrophes(text: string): string {
  return text.replace(/[\u2018\u2019\u201B]/g, "'");
}

function wordsOf(text: string): string[] {
  const matches = text.match(/[\p{L}\p{N}]+(?:['][\p{L}\p{N}]+)?/gu);
  return matches ?? [];
}

function sentencesOf(text: string): string[] {
  return text
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function countPhrases(haystack: string, phrases: readonly string[]): number {
  let total = 0;
  for (const phrase of phrases) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Treat any non-letter/digit as a word boundary so phrases ending at
    // punctuation (e.g. "lol." or "Furthermore,") are still counted.
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
    total += (haystack.match(re) ?? []).length;
  }
  return total;
}

function wordCountPerSentence(sentence: string): number {
  return wordsOf(sentence).length;
}

/** Coefficient of variation of sentence lengths in words (0 = perfectly uniform). */
function sentenceLengthCv(lengths: number[]): number | null {
  if (lengths.length < 2) return null;
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  if (mean <= 0) return null;
  const variance =
    lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length;
  return Math.sqrt(variance) / mean;
}

function emptyResult(): AiWritingResult {
  return {
    label: "low",
    likelihood: 0,
    evidence: [],
    summary:
      "Too little text to assess surface signals (fewer than 20 words).",
    disclaimer: AI_WRITING_DISCLAIMER,
  };
}

/**
 * Compute a heuristic "AI-written"-looking signal for the given text.
 *
 * Deterministic, local, synchronous. Never claims certainty; the result is a
 * transparent score built from surface signals with explicit weights.
 */
export function detectAiWriting(text: string): AiWritingResult {
  if (typeof text !== "string") return emptyResult();
  const normalized = normalizeApostrophes(text);
  const words = wordsOf(normalized);
  const wordCount = words.length;
  if (wordCount < MIN_WORDS) return emptyResult();

  const lower = normalized.toLowerCase();
  const sentences = sentencesOf(lower);
  const sentenceCount = Math.max(1, sentences.length);
  const evidence: AiWritingEvidence[] = [];
  let raw = 0;

  const add = (
    id: string,
    label: string,
    detail: string,
    weight: number,
  ): void => {
    const w = round(weight);
    if (w === 0) return;
    evidence.push({ id, label, detail, weight: w });
    raw += w;
  };

  // 1. Sentence-length uniformity: low variation in word counts per sentence.
  const lengths = sentences.map(wordCountPerSentence).filter((n) => n > 0);
  const cv = sentenceLengthCv(lengths);
  // Require several sentences: short texts produce coincidentally uniform
  // lengths, which would otherwise create false positives.
  if (cv !== null && lengths.length >= 4) {
    const intensity = clamp(1 - cv / 0.8);
    if (intensity > 0.35) {
      add(
        "sentence-uniformity",
        "Uniform sentence length",
        `Sentence lengths are tightly clustered (coefficient of variation ${round(cv)} across ${lengths.length} sentences).`,
        0.9 * intensity,
      );
    }
  }

  // 2. Formulaic transitions: discourse markers relative to sentence count.
  const transitions = countPhrases(lower, TRANSITIONS);
  const transitionRatio = transitions / sentenceCount;
  const transitionIntensity = clamp(transitionRatio / 0.5);
  if (transitionIntensity > 0.1) {
    add(
      "formulaic-transitions",
      "Formulaic transitions",
      `${transitions} transition phrase(s) across ${sentences.length} sentence(s) (ratio ${round(transitionRatio)}).`,
      1.0 * transitionIntensity,
    );
  }

  // 3. Hedging: cautious/qualifying language relative to sentence count.
  const hedges = countPhrases(lower, HEDGES);
  const hedgeRatio = hedges / sentenceCount;
  const hedgeIntensity = clamp(hedgeRatio / 0.5);
  if (hedgeIntensity > 0.1) {
    add(
      "hedging",
      "Frequent hedging",
      `${hedges} hedge term(s) across ${sentences.length} sentence(s) (ratio ${round(hedgeRatio)}).`,
      0.7 * hedgeIntensity,
    );
  }

  // 4. Lexical uniformity: type-token ratio of word forms.
  const unique = new Set(words.map((w) => w.toLowerCase())).size;
  const ttr = unique / wordCount;
  const lexicalIntensity = clamp((0.55 - ttr) / 0.35);
  if (lexicalIntensity > 0.35) {
    add(
      "lexical-uniformity",
      "Limited vocabulary variety",
      `Type-token ratio ${round(ttr)} (${unique} unique / ${wordCount} words).`,
      0.6 * lexicalIntensity,
    );
  }

  // 5. Negative signals: contractions push toward human-like informal prose.
  const contractions = countPhrases(lower, CONTRACTIONS);
  const contractionRatio = contractions / sentenceCount;
  const contractionIntensity = clamp(contractionRatio);
  if (contractionIntensity > 0) {
    add(
      "contractions",
      "Contractions",
      `${contractions} contraction(s) across ${sentences.length} sentence(s).`,
      -0.8 * contractionIntensity,
    );
  }

  // 6. Negative signals: slang and common typos.
  const informal = countPhrases(lower, INFORMAL_MARKERS);
  const informalIntensity = clamp(informal / 3);
  if (informalIntensity > 0) {
    add(
      "slang-typos",
      "Slang or typos",
      `${informal} informal marker(s) detected.`,
      -0.9 * informalIntensity,
    );
  }

  // Map the signed raw score onto a bounded, finite likelihood.
  const likelihood = round(clamp(BASELINE + raw / SCALE), 4);
  const label: AiWritingResult["label"] =
    likelihood < LOW_MAX
      ? "low"
      : likelihood < MEDIUM_MAX
        ? "medium"
        : "high";

  const strength =
    label === "high"
      ? "Several"
      : label === "medium"
        ? "Some"
        : "Few";
  const summary = `${strength} surface signals associated with AI-like writing were detected (heuristic likelihood ${likelihood}).`;

  return {
    label,
    likelihood,
    evidence,
    summary,
    disclaimer: AI_WRITING_DISCLAIMER,
  };
}
