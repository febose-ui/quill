/**
 * Capitalisation rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, isAbbreviationDot, makeIssue, scanAsIssues } from './util';

const CATEGORY = 'capitalization' as const;

/** "i.e." / "e.g." are conventionally lowercase, including at a sentence start. */
function startsWithDottedAbbreviation(text: string, start: number): boolean {
  return /^(?:i\.e|e\.g)\b/i.test(text.slice(start));
}

export const sentenceStartLowercaseRule: Rule = defineRule(
  'sentence-start-lowercase',
  CATEGORY,
  'warning',
  'Lowercase sentence start',
  'A sentence should begin with a capital letter.',
  (context) =>
    scanAsIssues(context.text, /(?:^|[.!?]\s+)([a-z])/g, (match, text) => {
      const firstLetter = match[1];
      if (firstLetter === undefined) {
        return null;
      }
      const matchStart = match.index ?? 0;
      const start = matchStart + match[0].length - firstLetter.length;

      // The dot after "e.g." / "i.e." / "Mr." etc. is not a sentence boundary,
      // and those abbreviations (plus a leading "i.e."/"e.g.") are lowercase
      // by convention. Suppress all of those (BUGS-core-algorithms 3).
      if (startsWithDottedAbbreviation(text, start)) return null;
      // "It works... mostly": an ellipsis can continue the same sentence.
      if (/(?:\.{2,}|…)\s+$/.test(text.slice(0, start))) return null;
      const prefix = match[0].slice(0, match[0].length - firstLetter.length);
      const dotOffset = prefix.lastIndexOf('.');
      if (dotOffset >= 0 && isAbbreviationDot(text, matchStart + dotOffset)) return null;

      const end = start + firstLetter.length;
      return makeIssue(
        'sentence-start-lowercase',
        CATEGORY,
        'warning',
        'Lowercase sentence start',
        'Capitalise the first letter of a sentence.',
        start,
        end,
        text,
        [{ value: firstLetter.toUpperCase(), label: firstLetter.toUpperCase() }],
      );
    }),
);

export const iPronounRule: Rule = defineRule(
  'i-pronoun',
  CATEGORY,
  'error',
  'Capitalise "I"',
  'The first-person pronoun "I" is always capitalised.',
  (context) =>
    fixWords(context, 'i-pronoun', CATEGORY, 'error', 'Capitalise "I"', [
      {
        // Skip the "i" in "i.e." — the following dot + letter is not the
        // first-person pronoun (BUGS-core-algorithms 3).
        pattern: /\bi\b(?!\.[A-Za-z])/g,
        fix: 'I',
        note: 'The pronoun "I" is always capitalised.',
      },
    ]),
);

const ALLOWED_ACRONYMS = new Set([
  'API',
  'ASAP',
  'ASCII',
  'CEO',
  'CPU',
  'CSS',
  'DNA',
  'EU',
  'GUI',
  'HTML',
  'HTTP',
  'HTTPS',
  'JSON',
  'MIDI',
  'NATO',
  'NASA',
  'PDF',
  'RAM',
  'RSVP',
  'SDK',
  'UK',
  'UNESCO',
  'URL',
  'USA',
  'UTF',
]);

export const allCapsWordRule: Rule = defineRule(
  'all-caps-word',
  CATEGORY,
  'suggestion',
  'Word in all capitals',
  'A word in all capitals can read as shouting; use sentence case unless it is an acronym.',
  (context) =>
    scanAsIssues(context.text, /\b[A-Z]{4,}\b/g, (match, text) => {
      const word = match[0];
      if (ALLOWED_ACRONYMS.has(word)) {
        return null;
      }
      const start = match.index ?? 0;
      return makeIssue(
        'all-caps-word',
        CATEGORY,
        'suggestion',
        'Word in all capitals',
        'Consider using sentence case instead of all capitals.',
        start,
        start + word.length,
        text,
      );
    }),
);

export const capitalizationRules: Rule[] = [
  sentenceStartLowercaseRule,
  iPronounRule,
  allCapsWordRule,
];
