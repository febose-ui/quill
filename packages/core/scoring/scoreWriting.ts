/**
 * Deterministic, local writing scores for Quill (SPEC §9.3).
 *
 * The three sub-scores are derived only from signals we can explain without a
 * model:
 *   - clarity    <- weighted issue density (spelling/grammar errors hurt most).
 *   - engagement <- sentence-length variety combined with word choice
 *                   (lexical diversity). Repetitive, short sentences score low.
 *   - delivery   <- weighted issue density across all issue kinds (polish).
 *   - overall    <- a fixed weighted mean of the three sub-scores.
 *
 * Everything is pure string/number processing. No network, no model, no side
 * effects. All returned values are finite and clamped to [0, 100].
 */

import type { Issue, ScoreSet, Severity, TextStats } from '@quill/core';

/** Input to {@link scoreWriting}. */
export interface ScoringInput {
  /** The text being scored. */
  text: string;
  /** Issues previously found in the text. Fewer issues yield higher scores. */
  issues: Issue[];
  /** Optional authoritative counts; invalid values fall back to parsing `text`. */
  stats?: Pick<TextStats, 'words' | 'sentences'>;
}

/**
 * Underlying 0-100 signals and the raw issue density that the sub-scores are
 * built from, exposed so callers can explain a score to the user.
 */
export interface ScoreSignals {
  clarity: number;
  engagement: number;
  delivery: number;
  /** Weighted issues per word (higher is worse); not a 0-100 score. */
  issueDensity: number;
  /** 0-100; higher means more varied sentence lengths. */
  sentenceVariety: number;
  /** 0-100; higher means more varied word choice. */
  wordChoice: number;
}

/**
 * Build a lookup table with no `Object.prototype`. Without this, malformed
 * severities such as `'toString'` or `'constructor'` resolve to an inherited
 * function instead of `undefined`, which silently corrupts numeric sums.
 */
function severityWeights(values: Record<Severity, number>): Readonly<Record<Severity, number>> {
  return Object.assign(Object.create(null), values);
}

/** Severity weights for clarity: errors that block understanding dominate. */
const CLARITY_WEIGHT: Readonly<Record<Severity, number>> = severityWeights({
  error: 1,
  warning: 0.8,
  suggestion: 0.3,
  info: 0.1,
});

/** Severity weights for delivery: style/polish issues count more than clarity. */
const DELIVERY_WEIGHT: Readonly<Record<Severity, number>> = severityWeights({
  error: 1,
  warning: 0.7,
  suggestion: 0.5,
  info: 0.3,
});

/** Alphabetical word tokens, allowing a single internal apostrophe. */
const WORD_PATTERN = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

/** Fallback weight used when a malformed issue carries an unknown severity. */
const FALLBACK_SEVERITY_WEIGHT = 0.5;
/** Minimum word base for density, so tiny texts do not swing wildly. */
const MIN_DENSITY_WORDS = 20;

/** Clamp a number to [0, 100], mapping NaN/Infinity to a finite 0. */
export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

/** Accept only finite, non-negative counts; otherwise use `fallback`. */
function sanitizeCount(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

/** Lower-case alphabetic word tokens from `text`. */
export function tokenizeWords(text: string): string[] {
  const result: string[] = [];
  if (typeof text !== 'string') return result;
  for (const match of text.matchAll(WORD_PATTERN)) {
    const token = match[0];
    if (token) result.push(token.toLowerCase());
  }
  return result;
}

/** Split text into non-empty sentence fragments on `.`, `!` and `?`. */
export function splitSentencesForStats(text: string): string[] {
  if (typeof text !== 'string') return [];
  return text
    .split(/[.!?]+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

/** Word count of each sentence that actually contains a word. */
function sentenceWordLengths(text: string): number[] {
  const lengths: number[] = [];
  for (const sentence of splitSentencesForStats(text)) {
    const count = tokenizeWords(sentence).length;
    if (count > 0) lengths.push(count);
  }
  return lengths;
}

/** Arithmetic mean of a list of numbers (0 for an empty list). */
function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/** Population standard deviation around a known mean. */
function standardDeviation(values: number[], average: number): number {
  if (values.length === 0) return 0;
  let sumOfSquares = 0;
  for (const value of values) {
    const difference = value - average;
    sumOfSquares += difference * difference;
  }
  return Math.sqrt(sumOfSquares / values.length);
}

/** Sum of severity weights over a list of issues, robust to malformed entries. */
function weightedIssueCount(issues: Issue[], weights: Readonly<Record<Severity, number>>): number {
  let total = 0;
  for (const issue of issues) {
    if (issue === null || issue === undefined) {
      total += FALLBACK_SEVERITY_WEIGHT;
      continue;
    }
    total += Object.hasOwn(weights, issue.severity)
      ? (weights[issue.severity] ?? FALLBACK_SEVERITY_WEIGHT)
      : FALLBACK_SEVERITY_WEIGHT;
  }
  return total;
}

/**
 * Engagement sub-signal from sentence-length variety and average length.
 * Needs at least two sentences; otherwise returns a neutral 50.
 */
function sentenceVarietyScore(lengths: number[], words: number, sentences: number): number {
  if (lengths.length < 2) return 50;

  const average = mean(lengths);
  const deviation = standardDeviation(lengths, average);
  const coefficientOfVariation = average > 0 ? deviation / average : 0;

  // A coefficient of variation of 0.4 (a healthy mix of short and long
  // sentences) maps to full marks for variety.
  const varietyPart = clampScore((coefficientOfVariation / 0.4) * 100);
  // Very short average sentences read as choppy; 6 words scores 0, 20 scores 100.
  const averageLength = sentences > 0 ? words / sentences : average;
  const lengthPart = clampScore(((averageLength - 6) / 14) * 100);

  return clampScore(0.6 * varietyPart + 0.4 * lengthPart);
}

/** Engagement sub-signal from lexical diversity (type-token ratio). */
export function wordChoiceScore(words: string[]): number {
  if (words.length === 0) return 50;
  const unique = new Set(words).size;
  const typeTokenRatio = unique / words.length;
  // TTR 0.20 scores 0; TTR 0.75 or higher scores 100.
  return clampScore(((typeTokenRatio - 0.2) / 0.55) * 100);
}

/** Compute all explainable signals (and the three sub-scores) for `input`. */
export function scoreSignals(input: ScoringInput): ScoreSignals {
  const text = typeof input?.text === 'string' ? input.text : '';
  const issues = Array.isArray(input?.issues) ? input.issues : [];

  const parsedWords = tokenizeWords(text);
  const parsedSentences = splitSentencesForStats(text);
  const words = sanitizeCount(input?.stats?.words, parsedWords.length);
  const sentences = sanitizeCount(input?.stats?.sentences, parsedSentences.length);
  const effectiveSentences = words > 0 ? Math.max(1, sentences) : sentences;

  const denominator = Math.max(words, MIN_DENSITY_WORDS);
  const clarityDensity = weightedIssueCount(issues, CLARITY_WEIGHT) / denominator;
  const deliveryDensity = weightedIssueCount(issues, DELIVERY_WEIGHT) / denominator;

  const clarityPenalty = clampScore(clarityDensity * 500);
  const deliveryPenalty = clampScore(deliveryDensity * 400);

  const variety = sentenceVarietyScore(sentenceWordLengths(text), words, effectiveSentences);
  const wordChoice = wordChoiceScore(parsedWords);

  const clarity = clampScore(100 - clarityPenalty);
  const delivery = clampScore(100 - deliveryPenalty);
  const engagement = clampScore(0.55 * variety + 0.45 * wordChoice);

  return {
    clarity,
    engagement,
    delivery,
    issueDensity: Math.max(clarityDensity, deliveryDensity),
    sentenceVariety: variety,
    wordChoice,
  };
}

/**
 * Score a piece of writing. Every value is finite and in [0, 100].
 *
 * `overall` is a fixed weighted mean (40% clarity, 30% engagement, 30%
 * delivery), so it always lies between the lowest and highest sub-score.
 */
export function scoreWriting(input: ScoringInput): ScoreSet {
  const signals = scoreSignals(input);
  const overall = 0.4 * signals.clarity + 0.3 * signals.engagement + 0.3 * signals.delivery;
  return {
    clarity: signals.clarity,
    engagement: signals.engagement,
    delivery: signals.delivery,
    overall: clampScore(overall),
  };
}
