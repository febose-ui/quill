/**
 * Local, explainable "AI-written" surface signal for Quill.
 *
 * This is deliberately NOT a classifier. It walks a handful of independent,
 * human-readable surface features (sentence rhythm, lexical variety,
 * formulaic connectives, register markers and their human-leaning opposites),
 * turns each observed feature into a small signed weight, and adds them to a
 * conservative baseline. The result is a finite likelihood in [0, 1] plus the
 * evidence that produced it, so a user can see exactly why a number moved.
 *
 * Constraints honoured here:
 *   - 100% local, synchronous and deterministic. No model, SDK, network or
 *     telemetry. The input string is only ever read.
 *   - No `any`, no `console`, no mutable module state.
 *   - Every number is clamped; NaN / Infinity can never escape.
 */

import type { AiWritingEvidence, AiWritingLabel, AiWritingResult } from '@quill/core';

/** Exact disclaimer required by the shared contract. */
export const AI_WRITING_DISCLAIMER = 'Heuristic only — not proof of AI authorship.';

/** Fewer real words than this is not enough text for a meaningful reading. */
const MIN_WORDS = 20;

/** Conservative starting point: no evidence at all reads as "low". */
const BASELINE = 0.3;

/** Label boundaries per the shared contract. */
const LOW_MAX = 0.35;
const MEDIUM_MAX = 0.65;

/** Hand-curated, static lexicons. No runtime lookups, no network. */
const FORMULAIC_MARKERS: readonly string[] = [
  'furthermore',
  'moreover',
  'in conclusion',
  'it is important to note',
  'additionally',
  'nevertheless',
  'consequently',
  'in summary',
  'in addition',
  'firstly',
  'secondly',
  'thirdly',
  'subsequently',
  'therefore',
  'thus',
  'overall',
];

const HEDGE_BOILERPLATE: readonly string[] = [
  'it should be noted',
  'it is worth noting',
  'it is important to understand',
  'it is essential to note',
  'needless to say',
  'one could argue',
  'it can be argued',
  'arguably',
  'generally speaking',
  'to some extent',
  'it is widely believed',
  'it goes without saying',
  'play a crucial role',
  'plays a crucial role',
  'play a pivotal role',
  'plays a pivotal role',
  'a wide range of',
  'a variety of factors',
];

const CONTRACTIONS: readonly string[] = [
  "don't",
  "can't",
  "won't",
  "it's",
  "i've",
  "we're",
  "they're",
  "i'm",
  "you're",
  "isn't",
  "aren't",
  "didn't",
  "doesn't",
  "haven't",
  "hasn't",
  "wouldn't",
  "couldn't",
  "shouldn't",
  "let's",
  "that's",
  "there's",
  "who's",
  "i'd",
  "you'll",
  "we'll",
  "they'll",
];

const PERSONAL_PRONOUNS: readonly string[] = ['i', 'me', 'my', 'we', 'us', 'our', 'you', 'your'];

const SLANG: readonly string[] = [
  'lol',
  'lmao',
  'omg',
  'gonna',
  'wanna',
  'kinda',
  'sorta',
  'yeah',
  'yep',
  'nope',
  'dunno',
  'btw',
  'imo',
  'tbh',
  'smh',
  'ugh',
  'meh',
  'haha',
  'hehe',
  'idk',
  'dude',
];

/** Punctuation types counted when judging whether prose is monotonous. */
const PUNCTUATION_TYPES: readonly string[] = [',', ';', ':', '?', '!', '—', '-', '(', ')'];

/** ------------------------------------------------------------------ */
/** Pure numeric helpers.                                               */
/** ------------------------------------------------------------------ */

/** Clamp a number to [0, 1]; NaN / Infinity become 0. */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Clamp a number to the evidence weight range [-1, 1]; bad values become 0. */
export function clampWeight(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

function round(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

/** ------------------------------------------------------------------ */
/** Pure text helpers.                                                  */
/** ------------------------------------------------------------------ */

/** Split into word-like tokens; contractions stay a single token. Pure. */
export function tokenizeWords(text: string): string[] {
  return text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? [];
}

/** Split into sentence-like clauses containing at least one letter. Pure. */
export function splitSentences(text: string): string[] {
  return text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter((part) => /[A-Za-z]/.test(part));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-token, case-insensitive matcher. Both apostrophe shapes are accepted. */
function buildPhraseRegex(phrase: string): RegExp {
  const body = phrase
    .trim()
    .split(/\s+/)
    .map(escapeRegExp)
    .map((part) => part.replace(/'/g, "['’]"))
    .join('\\s+');
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, 'gi');
}

/**
 * Return the distinct phrases from `phrases` that occur in `text`, as the
 * exact substrings found (first occurrence wins). Case differences collapse
 * so a marker is never counted twice. Pure and deterministic.
 */
export function findPhraseMatches(text: string, phrases: readonly string[]): string[] {
  const matches: string[] = [];
  const seen = new Set<string>();
  for (const phrase of phrases) {
    const regex = buildPhraseRegex(phrase);
    for (const match of text.matchAll(regex)) {
      const value = match[0];
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push(value);
    }
  }
  return matches;
}

function quotedList(items: readonly string[]): string {
  return items.map((item) => `"${item}"`).join(', ');
}

interface TextFeatures {
  /** The original input, read only. */
  readonly text: string;
  readonly words: readonly string[];
  readonly sentences: readonly string[];
}

function extractFeatures(text: string): TextFeatures {
  return { text, words: tokenizeWords(text), sentences: splitSentences(text) };
}

function makeEvidence(
  id: string,
  label: string,
  detail: string,
  rawWeight: number,
): AiWritingEvidence {
  return { id, label, detail, weight: round(clampWeight(rawWeight), 3) };
}

/** ------------------------------------------------------------------ */
/** The independent signals.                                            */
/** ------------------------------------------------------------------ */

function collectEvidence(features: TextFeatures): AiWritingEvidence[] {
  const { text, words, sentences } = features;
  const evidence: AiWritingEvidence[] = [];

  const sentenceLengths = sentences.map((sentence) => tokenizeWords(sentence).length);
  // Tiny fragments add noise to burstiness, so only consider real sentences.
  const stableLengths = sentenceLengths.filter((length) => length >= 3);
  const averageLength = mean(stableLengths);
  const variation = averageLength > 0 ? standardDeviation(stableLengths) / averageLength : 0;

  // (1) Low burstiness: unusually even sentence lengths.
  if (stableLengths.length >= 3 && variation < 0.25) {
    evidence.push(
      makeEvidence(
        'uniform-sentence-length',
        'Uniform sentence length',
        `Sentence lengths are unusually even (variation ${round(variation, 2)}), a low-burstiness pattern.`,
        0.12,
      ),
    );
  }

  // (2) Low lexical diversity.
  const lowerWords = words.map((word) => word.toLowerCase());
  const distinctWords = new Set(lowerWords).size;
  const typeTokenRatio = lowerWords.length > 0 ? distinctWords / lowerWords.length : 0;
  if (words.length >= 25 && typeTokenRatio < 0.45) {
    evidence.push(
      makeEvidence(
        'low-lexical-diversity',
        'Low lexical diversity',
        `Only ${distinctWords} distinct words appear across ${words.length} total words.`,
        0.1,
      ),
    );
  }

  // (3) Repeated sentence openers.
  if (sentences.length >= 3) {
    const openerCounts = new Map<string, number>();
    for (const sentence of sentences) {
      const opener = (tokenizeWords(sentence)[0] ?? '').toLowerCase();
      if (opener) openerCounts.set(opener, (openerCounts.get(opener) ?? 0) + 1);
    }
    let topOpener = '';
    let topCount = 0;
    for (const [opener, count] of openerCounts) {
      if (count > topCount) {
        topOpener = opener;
        topCount = count;
      }
    }
    if (topCount >= 2) {
      evidence.push(
        makeEvidence(
          'repeated-sentence-openers',
          'Repeated sentence openers',
          `${topCount} sentences begin with the same word ("${topOpener}").`,
          0.08,
        ),
      );
    }
  }

  // (4) Formulaic discourse markers (a named marker lands in the detail).
  const markers = findPhraseMatches(text, FORMULAIC_MARKERS);
  if (markers.length > 0) {
    evidence.push(
      makeEvidence(
        'formulaic-discourse-markers',
        'Formulaic discourse markers',
        `Uses formal connective phrases such as ${quotedList(markers)}.`,
        Math.min(0.3, markers.length * 0.08),
      ),
    );
  }

  // (5) Hedging and boilerplate phrasing.
  const hedges = findPhraseMatches(text, HEDGE_BOILERPLATE);
  if (hedges.length > 0) {
    evidence.push(
      makeEvidence(
        'hedging-boilerplate',
        'Hedging and boilerplate',
        `Contains stock phrasing such as ${quotedList(hedges)}.`,
        Math.min(0.18, hedges.length * 0.06),
      ),
    );
  }

  // (6) Long sentences paired with a narrow punctuation range.
  const meanSentenceLength = mean(sentenceLengths);
  const punctuationVariety = PUNCTUATION_TYPES.filter((mark) => text.includes(mark)).length;
  if (meanSentenceLength > 24 && punctuationVariety <= 2) {
    evidence.push(
      makeEvidence(
        'long-sentences-low-punctuation',
        'Long sentences, little punctuation variety',
        `Average sentence length is ${round(meanSentenceLength, 1)} words with only ${punctuationVariety} punctuation type(s).`,
        0.1,
      ),
    );
  }

  // (7) Contractions (human-leaning).
  const contractions = findPhraseMatches(text, CONTRACTIONS);
  if (contractions.length > 0) {
    evidence.push(
      makeEvidence(
        'contractions',
        'Contractions',
        `Uses conversational contractions such as ${quotedList(contractions)}.`,
        -Math.min(0.18, contractions.length * 0.06),
      ),
    );
  }

  // (8) First / second person (human-leaning).
  const personal = findPhraseMatches(text, PERSONAL_PRONOUNS);
  if (personal.length > 0) {
    evidence.push(
      makeEvidence(
        'first-second-person',
        'Direct personal wording',
        `Addresses the reader or speaker with words such as ${quotedList(personal)}.`,
        -Math.min(0.15, personal.length * 0.05),
      ),
    );
  }

  // (9) Short, punchy sentences (human-leaning).
  const shortSentences = sentenceLengths.filter((length) => length > 0 && length <= 5).length;
  if (shortSentences >= 2 || variation > 0.7) {
    evidence.push(
      makeEvidence(
        'short-punchy-sentences',
        'Short punchy sentences',
        `Contains ${shortSentences} very short sentence(s), a punchier human-style rhythm.`,
        -0.1,
      ),
    );
  }

  // (10) Slang, stretching and typos (human-leaning).
  const slang = findPhraseMatches(text, SLANG);
  const stretched = (text.match(/([A-Za-z])\1{2,}/g) ?? []).map((part) => part.toLowerCase());
  const informal = slang.concat(
    stretched.filter((part) => !slang.some((s) => s.toLowerCase() === part)),
  );
  if (informal.length > 0) {
    evidence.push(
      makeEvidence(
        'informal-typos-slang',
        'Informal slang or typos',
        `Includes relaxed, everyday writing such as ${quotedList(informal)}.`,
        -Math.min(0.18, informal.length * 0.06),
      ),
    );
  }

  return evidence;
}

/** ------------------------------------------------------------------ */
/** Scoring and public API.                                             */
/** ------------------------------------------------------------------ */

/** Add the signed evidence weights to the baseline and clamp to [0, 1]. Pure. */
export function computeLikelihood(evidence: readonly AiWritingEvidence[]): number {
  const total = evidence.reduce((sum, item) => sum + item.weight, 0);
  return round(clamp01(BASELINE + total), 3);
}

/** Map a likelihood to the shared three-band label. Pure. */
export function classifyLikelihood(likelihood: number): AiWritingLabel {
  const safe = clamp01(likelihood);
  if (safe < LOW_MAX) return 'low';
  if (safe < MEDIUM_MAX) return 'medium';
  return 'high';
}

function buildSummary(label: AiWritingLabel): string {
  switch (label) {
    case 'high':
      return 'Several surface-level patterns in this passage resemble polished, formulaic prose.';
    case 'medium':
      return 'The passage mixes some formal, repetitive patterns with more natural phrasing.';
    case 'low':
      return 'The passage reads largely like naturally written prose with little formulaic patterning.';
  }
}

const SHORT_SUMMARY = 'Too little text was provided to assess writing style.';

/**
 * Collect the explainable evidence for a passage. Pure; the input is read only.
 */
export function collectAiWritingEvidence(text: string): AiWritingEvidence[] {
  return collectEvidence(extractFeatures(text));
}

/**
 * Produce a local, deterministic, explainable signal about how "AI-written" a
 * passage reads. This is a surface-feature heuristic, never a claim of
 * authorship. Empty or very short text yields the finite zero case.
 */
export function detectAiWriting(text: string): AiWritingResult {
  const features = extractFeatures(text);
  if (features.words.length < MIN_WORDS) {
    return {
      label: 'low',
      likelihood: 0,
      evidence: [],
      summary: SHORT_SUMMARY,
      disclaimer: AI_WRITING_DISCLAIMER,
    };
  }

  const evidence = collectEvidence(features);
  const likelihood = computeLikelihood(evidence);
  const label = classifyLikelihood(likelihood);
  return {
    label,
    likelihood,
    evidence,
    summary: buildSummary(label),
    disclaimer: AI_WRITING_DISCLAIMER,
  };
}
