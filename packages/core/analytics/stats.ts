/**
 * Pure, deterministic text statistics and goal progress for Quill analytics.
 *
 * Everything here is local string processing. There are no models, no network
 * calls and no side effects.
 */
import type { TextStats, WritingGoals } from '@quill/core';

/** Average reading speed used for the reading-time estimate (words/minute). */
const WORDS_PER_MINUTE = 200;

/** Alphanumeric tokens; a single internal apostrophe keeps contractions whole. */
const WORD_PATTERN = /[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g;

/** Characters that may terminate a sentence (runs such as "?!" count as one). */
const TERMINATORS = '.!?';

/** Common abbreviations whose trailing dot must not end a sentence. */
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'eg',
  'ie',
  'inc',
  'ltd',
  'co',
  'no',
  'fig',
  'approx',
  'est',
  'min',
  'max',
  'hr',
  'hrs',
  'sec',
  'secs',
]);

/** Count the word tokens in `text`, treating contractions as a single word. */
function countWords(text: string): number {
  const matches = text.match(WORD_PATTERN);
  return matches === null ? 0 : matches.length;
}

/**
 * Count sentences. A dot is only a boundary when it is not part of an
 * abbreviation, a single-letter initial, a decimal number, or a dotted word
 * such as "e.g." that is followed by a lowercase continuation.
 */
function countSentences(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;

  const length = trimmed.length;
  let count = 0;
  let segmentHasWord = false;
  let index = 0;

  while (index < length) {
    const character = trimmed.charAt(index);
    if (TERMINATORS.includes(character)) {
      let after = index;
      while (after < length && TERMINATORS.includes(trimmed.charAt(after))) after++;

      let isBoundary = character !== '.';
      if (character === '.') {
        const before = trimmed.slice(Math.max(0, index - 40), index);
        const match = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(before);
        const token = (match?.[1] ?? '').toLowerCase();
        const compact = token.replace(/\./g, '');
        const previous = index > 0 ? trimmed.charAt(index - 1) : '';
        const next = after < length ? trimmed.charAt(after) : '';
        const isInitial = token.length === 1;
        const isAbbreviation = ABBREVIATIONS.has(token) || ABBREVIATIONS.has(compact);
        const isDecimal = /\d/.test(previous) && /\d/.test(next);
        const followedByLower = /[a-z]/.test(next);
        isBoundary = !isInitial && !isAbbreviation && !isDecimal && !followedByLower;
      }

      // A boundary must be followed by whitespace (or the end of the text).
      const nextCharacter = after < length ? trimmed.charAt(after) : '';
      if (nextCharacter !== '' && !/\s/.test(nextCharacter)) isBoundary = false;

      if (isBoundary && segmentHasWord) {
        count++;
        segmentHasWord = false;
      }

      index = after;
      while (index < length && /\s/.test(trimmed.charAt(index))) index++;
      continue;
    }

    if (/[A-Za-z0-9]/.test(character)) segmentHasWord = true;
    index++;
  }

  if (segmentHasWord) count++;
  return count;
}

/** Count non-empty blocks separated by one or more blank lines. */
function countParagraphs(text: string): number {
  if (text.trim() === '') return 0;
  const blocks = text.split(/(?:\r?\n[ \t]*){2,}/);
  return blocks.filter((block) => block.trim() !== '').length;
}

/**
 * Compute exact word, character, sentence and paragraph counts plus an
 * estimated reading time (at 200 words per minute) for `text`.
 *
 * Empty input yields an all-zero result.
 */
export function textStats(text: string): TextStats {
  if (text.length === 0) {
    return { words: 0, characters: 0, sentences: 0, paragraphs: 0, readingMinutes: 0 };
  }

  const words = countWords(text);
  return {
    words,
    characters: text.length,
    sentences: countSentences(text),
    paragraphs: countParagraphs(text),
    readingMinutes: words / WORDS_PER_MINUTE,
  };
}

/**
 * Percentage (0-100) of the daily word goal reached. Progress is clamped to
 * [0, 100] and is exactly 100 at or above the goal. A non-positive or invalid
 * goal yields 0.
 */
export function goalProgress(stats: TextStats, goals: WritingGoals): number {
  const goal = goals.dailyWordGoal;
  if (!Number.isFinite(goal) || goal <= 0) return 0;

  const words = Number.isFinite(stats.words) ? stats.words : 0;
  const progress = (words / goal) * 100;
  if (!Number.isFinite(progress)) return 0;

  return Math.min(100, Math.max(0, progress));
}
