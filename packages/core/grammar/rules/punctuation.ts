/**
 * Mechanical punctuation rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords } from './util';

const CATEGORY = 'punctuation' as const;

export const doubleSpaceRule: Rule = defineRule(
  'double-space',
  CATEGORY,
  'suggestion',
  'Extra space',
  'Use a single space between words.',
  (context) =>
    fixWords(context, 'double-space', CATEGORY, 'suggestion', 'Extra space', [
      { pattern: /[^\S\r\n]{2,}/g, fix: ' ', note: 'Replace the extra whitespace with one space.' },
    ]),
);

export const spaceBeforePunctuationRule: Rule = defineRule(
  'space-before-punctuation',
  CATEGORY,
  'warning',
  'Space before punctuation',
  'There should be no space before a comma, period, semicolon, colon or exclamation mark.',
  (context) =>
    fixWords(context, 'space-before-punctuation', CATEGORY, 'warning', 'Space before punctuation', [
      {
        // \"p = .24\" is a decimal, not a stray full stop.
        pattern: /\s+(?!\.\d)([,.;!?])/g,
        fix: (match) => match[1] ?? '',
        note: 'Remove the space before this mark.',
      },
    ]),
);

export const missingSpaceAfterPunctuationRule: Rule = defineRule(
  'missing-space-after-punctuation',
  CATEGORY,
  'warning',
  'Missing space after punctuation',
  'A comma, semicolon or colon should be followed by a space.',
  (context) =>
    fixWords(
      context,
      'missing-space-after-punctuation',
      CATEGORY,
      'warning',
      'Missing space after punctuation',
      [
        {
          pattern: /([,;:])(?=[A-Za-z])/g,
          fix: (match) => `${match[1] ?? ''} `,
          note: 'Add a space after this mark.',
        },
      ],
    ),
);

export const doublePunctuationRule: Rule = defineRule(
  'double-punctuation',
  CATEGORY,
  'suggestion',
  'Repeated punctuation',
  'Repeating !, ?, , or ; does not add emphasis.',
  (context) =>
    fixWords(context, 'double-punctuation', CATEGORY, 'suggestion', 'Repeated punctuation', [
      {
        pattern: /([!?,;])\1+/g,
        fix: (match) => match[1] ?? '',
        note: 'A single mark is enough.',
      },
    ]),
);

export const spacedDashRule: Rule = defineRule(
  'spaced-dash',
  CATEGORY,
  'suggestion',
  'Spaced hyphen used as a dash',
  'A dash used as punctuation should be an em dash, not a spaced hyphen.',
  (context) =>
    fixWords(context, 'spaced-dash', CATEGORY, 'suggestion', 'Spaced hyphen used as a dash', [
      {
        // Not the bullet of a list, nor a minus sign or a range between numbers.
        pattern: /(?<=\S)(?<!\d)[^\S\n]+-[^\S\n]+(?=\S)|(?<=\d)[^\S\n]+-[^\S\n]+(?=[^\s\d])/g,
        fix: ' — ',
        note: 'Use an em dash (—) instead of a spaced hyphen.',
      },
    ]),
);

export const punctuationRules: Rule[] = [
  doubleSpaceRule,
  spaceBeforePunctuationRule,
  missingSpaceAfterPunctuationRule,
  doublePunctuationRule,
  spacedDashRule,
];
