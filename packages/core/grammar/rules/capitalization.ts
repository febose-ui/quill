/**
 * Capitalisation rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, makeIssue, scanAsIssues } from './util';

const CATEGORY = 'capitalization' as const;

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
      const start = (match.index ?? 0) + match[0].length - firstLetter.length;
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
      { pattern: /\bi\b/g, fix: 'I', note: 'The pronoun "I" is always capitalised.' },
    ]),
);

const ALLOWED_ACRONYMS = new Set([
  'API',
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
  'NATO',
  'NASA',
  'PDF',
  'RAM',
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
