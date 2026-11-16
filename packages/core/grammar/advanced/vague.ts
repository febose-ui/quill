/**
 * Vague / empty-word rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, flagPattern, type WordFix } from './util';

const CATEGORY = 'style' as const;

const VAGUE_NOUN_PATTERNS = [
  /\b(?:thing|things|something|anything|nothing|everything|somewhere|anywhere|nowhere|somebody|someone|anybody|anyone)\b/gi,
];

export const vagueNounRule: Rule = defineRule(
  'vague-noun',
  CATEGORY,
  'suggestion',
  'Vague noun',
  'Flags non-specific nouns such as "thing" or "something" that leave the reader guessing.',
  (context) =>
    flagPattern(
      context,
      'vague-noun',
      CATEGORY,
      'suggestion',
      'Vague noun',
      'Consider replacing this vague noun with a specific word.',
      VAGUE_NOUN_PATTERNS,
    ),
);

const REMOVE_NOTE = 'Remove this empty filler phrase; it adds no meaning.';

const EMPTY_FILLER_FIXES: WordFix[] = [
  { pattern: /\bneedless\s+to\s+say\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bit\s+goes\s+without\s+saying\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bin\s+my\s+opinion\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bto\s+be\s+honest\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bas\s+a\s+matter\s+of\s+fact\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bwithout\s+a\s+doubt\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bby\s+and\s+large\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bfor\s+the\s+most\s+part\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bin\s+a\s+sense\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bin\s+a\s+way\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bif\s+you\s+ask\s+me\b/gi, fix: '', note: REMOVE_NOTE },
  { pattern: /\bbelieve\s+me\b/gi, fix: '', note: REMOVE_NOTE },
];

export const emptyFillerRule: Rule = defineRule(
  'empty-filler',
  CATEGORY,
  'suggestion',
  'Empty filler',
  'Flags stock phrases that can be removed without losing meaning.',
  (context) =>
    fixWords(context, 'empty-filler', CATEGORY, 'suggestion', 'Empty filler', EMPTY_FILLER_FIXES),
);

export const vagueRules: Rule[] = [vagueNounRule, emptyFillerRule];
