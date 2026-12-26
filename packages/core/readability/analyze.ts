/**
 * High-level readability analysis: overall scores plus `readability` issues for
 * sentences that are especially hard to read.
 */

import type { Issue } from '@quill/core';
import { easeFromStats, gradeFromStats, readabilityLevel, type ReadabilityLevel } from './scores';
import {
  countSyllables,
  extractWords,
  sentenceStats,
  splitSentences,
  type SentenceStats,
} from './stats';

/** A sentence at or above this US grade level is flagged for the reader. */
const HARD_SENTENCE_GRADE = 14;

/** A shorter sentence only scores high because of a few long words. */
const HARD_SENTENCE_MIN_WORDS = 15;

/** Result of `analyzeReadability`. */
export interface ReadabilityResult extends SentenceStats {
  /** Flesch Reading Ease score (higher is easier). */
  fleschReadingEase: number;
  /** Flesch–Kincaid US grade level. */
  fleschKincaidGrade: number;
  /** Friendly band derived from the reading-ease score. */
  level: ReadabilityLevel;
  /** `readability` issues pointing at hard-to-read sentences. */
  issues: Issue[];
}

/** Grade level of a single sentence (0 when too short to judge), computed independently of the rest. */
function sentenceGrade(text: string): number {
  const words = extractWords(text);
  if (words.length < HARD_SENTENCE_MIN_WORDS) return 0;
  let syllables = 0;
  for (const word of words) syllables += countSyllables(word);
  return gradeFromStats({ sentences: 1, words: words.length, syllables });
}

/**
 * Analyse `text` and return both the overall Flesch scores and a list of
 * readability issues. Issue offsets are absolute into `text` and always
 * satisfy `issue.original === text.slice(issue.start, issue.end)`.
 */
export function analyzeReadability(text: string): ReadabilityResult {
  const stats = sentenceStats(text);
  const ease = easeFromStats(stats);
  const grade = gradeFromStats(stats);
  const issues: Issue[] = [];

  for (const sentence of splitSentences(text)) {
    if (sentence.start < 0 || sentence.end > text.length || sentence.start >= sentence.end) {
      continue;
    }
    const sentenceLevel = sentenceGrade(sentence.text);
    if (!Number.isFinite(sentenceLevel) || sentenceLevel < HARD_SENTENCE_GRADE) continue;

    const original = text.slice(sentence.start, sentence.end);
    const rounded = Math.round(sentenceLevel * 10) / 10;
    issues.push({
      ruleId: 'difficult-sentence',
      category: 'readability',
      severity: sentenceLevel >= 16 ? 'warning' : 'suggestion',
      title: 'Hard-to-read sentence',
      message: `This sentence is difficult to read (about grade ${rounded}). Consider shorter sentences and simpler words.`,
      start: sentence.start,
      end: sentence.end,
      original,
      replacements: [],
    });
  }

  return {
    ...stats,
    fleschReadingEase: ease,
    fleschKincaidGrade: grade,
    level: readabilityLevel(ease),
    issues,
  };
}
