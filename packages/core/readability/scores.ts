/**
 * The two Flesch readability formulas. Both are deterministic and operate on
 * the statistics produced by `sentenceStats`.
 */

import { sentenceStats, type SentenceStats } from './stats';

/** A friendly band for a Flesch Reading Ease score. */
export type ReadabilityLevel =
  | 'very-easy'
  | 'easy'
  | 'fairly-easy'
  | 'standard'
  | 'fairly-difficult'
  | 'difficult'
  | 'very-difficult';

/** Flesch Reading Ease for a piece of text (higher is easier). */
export function fleschReadingEase(text: string): number {
  return easeFromStats(sentenceStats(text));
}

/** Flesch–Kincaid grade level for a piece of text (clamped to >= 0). */
export function fleschKincaidGrade(text: string): number {
  return gradeFromStats(sentenceStats(text));
}

/** Flesch Reading Ease computed from pre-computed statistics. */
export function easeFromStats(stats: SentenceStats): number {
  if (stats.words === 0) return 0;
  const sentences = stats.sentences > 0 ? stats.sentences : 1;
  const score =
    206.835 - 1.015 * (stats.words / sentences) - 84.6 * (stats.syllables / stats.words);
  return Number.isFinite(score) ? score : 0;
}

/** Flesch–Kincaid grade level computed from pre-computed statistics. */
export function gradeFromStats(stats: SentenceStats): number {
  if (stats.words === 0) return 0;
  const sentences = stats.sentences > 0 ? stats.sentences : 1;
  const grade = 0.39 * (stats.words / sentences) + 11.8 * (stats.syllables / stats.words) - 15.59;
  return Number.isFinite(grade) ? Math.max(0, grade) : 0;
}

/** Map a Flesch Reading Ease score onto a human-readable band. */
export function readabilityLevel(score: number): ReadabilityLevel {
  if (!Number.isFinite(score)) return 'very-difficult';
  if (score >= 90) return 'very-easy';
  if (score >= 80) return 'easy';
  if (score >= 70) return 'fairly-easy';
  if (score >= 60) return 'standard';
  if (score >= 50) return 'fairly-difficult';
  if (score >= 30) return 'difficult';
  return 'very-difficult';
}
